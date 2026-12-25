//! The backend as the screens see it: a status and calls.

mod client;
mod process;
mod supervisor;

use futures::StreamExt as _;
use futures::channel::{mpsc::unbounded, oneshot};
use gpui_kit::{App, AppContext as _, Context, Entity, Global, Task};

pub use client::{ApiError, Client, error_text, query};
pub use supervisor::{Supervisor, Update};

use crate::config::{BackendConfig, Mode};
use crate::shell::paths::Paths;

#[derive(Clone, Debug, PartialEq)]
pub enum Status {
    Starting,
    Ready,
    Failed(String),
}

/// Observe the entity for status changes.
pub struct Backend {
    config: BackendConfig,
    paths: Paths,
    status: Status,
    client: Option<Client>,
    supervisor: Option<Supervisor>,
    updates: Task<()>,
}

struct GlobalBackend(Entity<Backend>);

impl Global for GlobalBackend {}

pub fn init(config: BackendConfig, paths: Paths, cx: &mut App) {
    let backend = cx.new(|cx| {
        let mut backend = Backend {
            config,
            paths,
            status: Status::Starting,
            client: None,
            supervisor: None,
            updates: Task::ready(()),
        };
        backend.start(cx);
        backend
    });
    cx.set_global(GlobalBackend(backend));
}

impl Backend {
    pub fn global(cx: &App) -> Entity<Self> {
        cx.global::<GlobalBackend>().0.clone()
    }

    pub fn status(&self) -> &Status {
        &self.status
    }

    pub fn restart(&mut self, cx: &mut Context<Self>) {
        self.stop();
        self.start(cx);
    }

    /// Blocks until the process has ended.
    pub fn stop(&mut self) {
        self.updates = Task::ready(());
        self.supervisor = None;
        self.client = None;
        self.status = Status::Starting;
    }

    fn start(&mut self, cx: &mut Context<Self>) {
        cx.notify();
        if self.config.mode == Mode::None {
            return;
        }
        let (sender, mut receiver) = unbounded();
        self.supervisor = Some(Supervisor::start(
            self.config.clone(),
            self.paths.clone(),
            sender,
        ));
        self.updates = cx.spawn(async move |this, cx| {
            while let Some(update) = receiver.next().await {
                if this
                    .update(cx, |backend, cx| backend.apply(update, cx))
                    .is_err()
                {
                    break;
                }
            }
        });
    }

    fn apply(&mut self, update: Update, cx: &mut Context<Self>) {
        match update {
            Update::Ready(client) => {
                self.client = Some(client);
                self.status = Status::Ready;
            }
            Update::Failed(reason) => {
                self.client = None;
                self.status = Status::Failed(reason);
            }
        }
        cx.notify();
    }
}

/// Runs `work` off the UI thread. Dropping the task forgets the answer.
///
/// A sent request may wait for its server for ten minutes, so the work gets a
/// thread of its own instead of a place in the shared pool.
pub fn call<T: Send + 'static>(
    cx: &App,
    work: impl FnOnce(&Client) -> Result<T, ApiError> + Send + 'static,
) -> Task<Result<T, ApiError>> {
    let Some(client) = Backend::global(cx).read(cx).client.clone() else {
        return Task::ready(Err(ApiError::NotReady));
    };
    let (sender, receiver) = oneshot::channel();
    std::thread::spawn(move || {
        let _ = sender.send(work(&client));
    });
    cx.background_spawn(async move {
        receiver
            .await
            .unwrap_or_else(|_| Err(ApiError::Network("the call was interrupted".into())))
    })
}

pub(crate) fn random_token() -> std::io::Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| std::io::Error::other(error.to_string()))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}
