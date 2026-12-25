//! A thread that starts the backend, waits until it answers, and watches it.

use std::net::{Ipv4Addr, TcpListener};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use anyhow::{Context as _, Result, bail};
use futures::channel::mpsc::UnboundedSender;
use rust_i18n::t;

use super::client::Client;
use super::process::{HOST, Launch, Process};
use crate::config::{BackendConfig, Mode};
use crate::shell::paths::Paths;
use crate::shell::previous;

const POLL: Duration = Duration::from_millis(150);
const WATCH: Duration = Duration::from_millis(500);
const SHUTDOWN: Duration = Duration::from_secs(5);

pub enum Update {
    Ready(Client),
    Failed(String),
}

/// Stops the backend when dropped.
pub struct Supervisor {
    stop: Option<mpsc::Sender<()>>,
    thread: Option<JoinHandle<()>>,
}

impl Supervisor {
    pub fn start(config: BackendConfig, paths: Paths, updates: UnboundedSender<Update>) -> Self {
        let (stop, stopped) = mpsc::channel();
        let thread = thread::spawn(move || {
            let run = Run {
                config,
                paths,
                updates,
                stopped,
            };
            if let Err(error) = run.supervise() {
                log::error!("backend: {error:#}");
                let _ = run
                    .updates
                    .unbounded_send(Update::Failed(format!("{error:#}")));
            }
        });
        Self {
            stop: Some(stop),
            thread: Some(thread),
        }
    }
}

impl Drop for Supervisor {
    fn drop(&mut self) {
        drop(self.stop.take());
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

struct Run {
    config: BackendConfig,
    paths: Paths,
    updates: UnboundedSender<Update>,
    stopped: mpsc::Receiver<()>,
}

impl Run {
    fn supervise(&self) -> Result<()> {
        match self.config.mode {
            Mode::None => Ok(()),
            Mode::Remote => {
                let token = std::env::var("APIFORGE_TOKEN").unwrap_or_default();
                let client = Client::new(&self.config.url, &token);
                if self.wait_until_healthy(&client, None)? {
                    self.ready(&client);
                    while !self.stop_requested(WATCH) {}
                }
                Ok(())
            }
            Mode::Process => self.run_process(),
        }
    }

    fn run_process(&self) -> Result<()> {
        previous::copy(&self.paths)?;
        let (launch, base) = self.config.launch()?;
        let port = free_port()?;
        let token = super::random_token()?;
        let mut process = Process::start(&Launch {
            config: launch,
            base: &base,
            port,
            token: &token,
            data: &self.paths.data,
            log: &self.paths.backend_log(),
        })
        .context(t!("backend.not_started"))?;
        let client = Client::new(&format!("http://{HOST}:{port}"), &token);
        if !self.wait_until_healthy(&client, Some(&mut process))? {
            return Ok(());
        }
        self.ready(&client);
        while !self.stop_requested(WATCH) {
            if let Some(status) = process.exited() {
                bail!(t!("backend.exited", status = status.to_string()));
            }
        }
        process.finish(SHUTDOWN);
        Ok(())
    }

    /// `false` means that the app asked to stop first.
    fn wait_until_healthy(
        &self,
        client: &Client,
        mut process: Option<&mut Process>,
    ) -> Result<bool> {
        let limit = Duration::from_secs(self.config.start_timeout_seconds);
        let deadline = Instant::now() + limit;
        while !client.healthy(&self.config.health) {
            if let Some(status) = process.as_mut().and_then(|process| process.exited()) {
                bail!(t!("backend.exited", status = status.to_string()));
            }
            if Instant::now() > deadline {
                bail!(t!("backend.timeout", seconds = limit.as_secs()));
            }
            if self.stop_requested(POLL) {
                return Ok(false);
            }
        }
        Ok(true)
    }

    fn ready(&self, client: &Client) {
        log::info!("backend answers at {}", client.base());
        let _ = self.updates.unbounded_send(Update::Ready(client.clone()));
    }

    fn stop_requested(&self, wait: Duration) -> bool {
        !matches!(
            self.stopped.recv_timeout(wait),
            Err(RecvTimeoutError::Timeout)
        )
    }
}

fn free_port() -> Result<u16> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    Ok(listener.local_addr()?.port())
}

#[cfg(test)]
mod tests {
    use futures::StreamExt as _;
    use futures::channel::mpsc::{UnboundedReceiver, unbounded};
    use futures::executor::block_on;

    use super::*;
    use crate::config::LaunchConfig;
    use crate::testing::{Server, TempDir};

    const FAKE: &str = "backend::supervisor::tests::fake_backend";

    fn config(mode: Mode) -> BackendConfig {
        let launch = LaunchConfig {
            dir: ".".into(),
            program: std::env::current_exe().unwrap().display().to_string(),
            args: ["--exact", FAKE, "--ignored", "--nocapture"]
                .map(String::from)
                .into(),
        };
        BackendConfig {
            mode,
            url: String::new(),
            health: "/health".into(),
            start_timeout_seconds: 20,
            dev: launch.clone(),
            release: launch,
        }
    }

    fn start(config: BackendConfig, folder: &TempDir) -> (Supervisor, UnboundedReceiver<Update>) {
        let (sender, receiver) = unbounded();
        let paths = Paths::at(folder.path().into()).unwrap();
        (Supervisor::start(config, paths, sender), receiver)
    }

    /// Not a test: the tests start this same binary again as their backend.
    #[test]
    #[ignore = "runs as the backend of the other tests"]
    fn fake_backend() {
        let Ok(port) = std::env::var("APIFORGE_PORT") else {
            return;
        };
        let token = std::env::var("APIFORGE_TOKEN").unwrap();
        crate::testing::serve(port.parse().unwrap(), move |request| {
            if !request
                .to_lowercase()
                .contains(&format!("x-apiforge-token: {token}"))
            {
                return ("401 Unauthorized", String::new());
            }
            if request.starts_with("POST /exit") {
                std::process::exit(3);
            }
            ("200 OK", "{}".into())
        });
    }

    #[test]
    fn starts_the_process_and_stops_it() {
        let folder = TempDir::new();
        let (supervisor, mut updates) = start(config(Mode::Process), &folder);
        let Some(Update::Ready(client)) = block_on(updates.next()) else {
            panic!("the backend is not ready");
        };
        assert!(client.healthy("/health"));
        drop(supervisor);
        assert!(!client.healthy("/health"), "the process outlived the app");
    }

    #[test]
    fn a_crash_is_reported() {
        let folder = TempDir::new();
        let config = config(Mode::Process);
        let (_supervisor, mut updates) = start(config, &folder);
        let Some(Update::Ready(client)) = block_on(updates.next()) else {
            panic!("the backend is not ready");
        };
        let _ = client.post::<()>("/exit", &());
        assert!(matches!(
            block_on(updates.next()),
            Some(Update::Failed(reason)) if reason.contains('3')
        ));
    }

    #[test]
    fn a_missing_program_is_reported() {
        let folder = TempDir::new();
        let mut config = config(Mode::Process);
        config.dev.program = "no-such-program".into();
        config.release.program = "no-such-program".into();
        let (_supervisor, mut updates) = start(config, &folder);
        assert!(matches!(
            block_on(updates.next()),
            Some(Update::Failed(reason)) if reason.contains("no-such-program")
        ));
    }

    #[test]
    fn a_server_that_refuses_the_health_check_times_out() {
        let folder = TempDir::new();
        let server = Server::repeat("503 Service Unavailable", "");
        let mut config = config(Mode::Remote);
        config.url = server.url();
        config.start_timeout_seconds = 0;
        let (_supervisor, mut updates) = start(config, &folder);
        assert!(matches!(block_on(updates.next()), Some(Update::Failed(_))));
    }

    #[test]
    fn stopping_does_not_wait_for_the_start_timeout() {
        let folder = TempDir::new();
        let mut config = config(Mode::Remote);
        config.url = "http://127.0.0.1:1".into();
        config.start_timeout_seconds = 600;
        let (supervisor, _updates) = start(config, &folder);
        let started = Instant::now();
        drop(supervisor);
        assert!(started.elapsed() < Duration::from_secs(10));
    }
}
