//! One shell per window, shown by the page as a terminal panel.

use std::collections::HashMap;
use std::ffi::OsString;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use anyhow::{Context as _, anyhow};
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;
use tauri::{AppHandle, Emitter as _, Manager as _};

use crate::backend::Backend;

const EVENT: &str = "terminal-output";

#[derive(Clone, Serialize)]
struct Message {
    id: u32,
    #[serde(skip_serializing_if = "String::is_empty")]
    data: String,
    exit: bool,
}

struct Session {
    id: u32,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.killer.kill();
    }
}

/// The shells by the label of their window.
#[derive(Default)]
pub struct Terminals {
    sessions: Mutex<HashMap<String, Session>>,
    last: Mutex<u32>,
}

impl Terminals {
    fn with<T>(
        &self,
        window: &str,
        id: u32,
        action: impl FnOnce(&mut Session) -> anyhow::Result<T>,
    ) -> anyhow::Result<T> {
        let mut sessions = self.sessions.lock().map_err(|_| anyhow!("poisoned lock"))?;
        let session = sessions
            .get_mut(window)
            .filter(|session| session.id == id)
            .context("the terminal is closed")?;
        action(session)
    }

    fn remove(&self, window: &str, id: u32) {
        if let Ok(mut sessions) = self.sessions.lock()
            && sessions.get(window).is_some_and(|session| session.id == id)
        {
            sessions.remove(window);
        }
    }

    pub fn close(&self, window: &str) {
        if let Ok(mut sessions) = self.sessions.lock() {
            sessions.remove(window);
        }
    }

    pub fn close_all(&self) {
        if let Ok(mut sessions) = self.sessions.lock() {
            sessions.clear();
        }
    }
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows: rows.clamp(1, 500),
        cols: cols.clamp(1, 1000),
        pixel_width: 0,
        pixel_height: 0,
    }
}

/// `PowerShell` 7 when it is installed, the shell of the user elsewhere.
fn shell() -> CommandBuilder {
    if cfg!(windows) {
        let modern = std::env::var_os("PATH").is_some_and(|path| {
            std::env::split_paths(&path).any(|dir| dir.join("pwsh.exe").is_file())
        });
        CommandBuilder::new(if modern { "pwsh.exe" } else { "powershell.exe" })
    } else {
        let fallback = if cfg!(target_os = "macos") {
            "/bin/zsh"
        } else {
            "/bin/bash"
        };
        let shell = std::env::var("SHELL").unwrap_or_else(|_| fallback.into());
        let mut command = CommandBuilder::new(shell);
        // A program started from the dock has a short PATH, a login shell adds the rest.
        if cfg!(target_os = "macos") {
            command.arg("-l");
        }
        command.env("TERM", "xterm-256color");
        command
    }
}

/// Puts the `apiforge` command, written by the backend into its data folder, on
/// the path of the shell and tells the command where the backend listens.
fn offer_command(app: &AppHandle, command: &mut CommandBuilder) {
    let Some(connection) = app.state::<Backend>().connection() else {
        return;
    };
    let Ok(data) = app.path().app_data_dir() else {
        return;
    };
    if let Some(path) = with_first(&data.join("bin"), std::env::var_os("PATH")) {
        command.env("PATH", path);
    }
    command.env("APIFORGE_CLI_URL", &connection.url);
    command.env("APIFORGE_CLI_TOKEN", &connection.token);
}

fn with_first(folder: &Path, path: Option<OsString>) -> Option<OsString> {
    let rest = path.iter().flat_map(std::env::split_paths);
    std::env::join_paths(std::iter::once(folder.to_path_buf()).chain(rest)).ok()
}

/// Starts a shell for the window and ends the one that it had before, so that a
/// reloaded page leaves nothing behind.
pub fn open(app: &AppHandle, window: &str, cols: u16, rows: u16) -> anyhow::Result<u32> {
    let terminals = app.state::<Terminals>();
    terminals.close(window);

    let pair = native_pty_system().openpty(size(cols, rows))?;
    let mut command = shell();
    offer_command(app, &mut command);
    if let Ok(home) = app.path().home_dir() {
        command.cwd(home);
    }
    let mut child = pair.slave.spawn_command(command)?;
    drop(pair.slave);
    let reader = pair.master.try_clone_reader()?;
    let id = {
        let mut last = terminals
            .last
            .lock()
            .map_err(|_| anyhow!("poisoned lock"))?;
        *last += 1;
        *last
    };
    let session = Session {
        id,
        writer: pair.master.take_writer()?,
        killer: child.clone_killer(),
        master: pair.master,
    };
    terminals
        .sessions
        .lock()
        .map_err(|_| anyhow!("poisoned lock"))?
        .insert(window.into(), session);

    let (handle, label) = (app.clone(), window.to_string());
    thread::spawn(move || forward(&handle, &label, id, reader));
    // The console of Windows does not end its output by itself.
    let (handle, label) = (app.clone(), window.to_string());
    thread::spawn(move || {
        let _ = child.wait();
        thread::sleep(Duration::from_millis(100));
        handle.state::<Terminals>().remove(&label, id);
        let message = Message {
            id,
            data: String::new(),
            exit: true,
        };
        let _ = handle.emit_to(&label, EVENT, message);
    });
    Ok(id)
}

fn forward(app: &AppHandle, window: &str, id: u32, mut reader: Box<dyn Read + Send>) {
    let mut buffer = [0; 8192];
    let mut pending = Vec::new();
    while let Ok(count @ 1..) = reader.read(&mut buffer) {
        pending.extend_from_slice(&buffer[..count]);
        let data = take_text(&mut pending);
        if !data.is_empty() {
            let message = Message {
                id,
                data,
                exit: false,
            };
            let _ = app.emit_to(window, EVENT, message);
        }
    }
}

/// Takes the whole characters and keeps the beginning of a cut one for later.
fn take_text(pending: &mut Vec<u8>) -> String {
    let whole = match std::str::from_utf8(pending) {
        Ok(_) => pending.len(),
        // `None` means the bytes end in the middle of a character.
        Err(error) if error.error_len().is_none() => error.valid_up_to(),
        Err(_) => pending.len(),
    };
    let text = String::from_utf8_lossy(&pending[..whole]).into_owned();
    pending.drain(..whole);
    text
}

pub fn write(app: &AppHandle, window: &str, id: u32, data: &str) -> anyhow::Result<()> {
    app.state::<Terminals>().with(window, id, |session| {
        session.writer.write_all(data.as_bytes())?;
        Ok(session.writer.flush()?)
    })
}

pub fn resize(app: &AppHandle, window: &str, id: u32, cols: u16, rows: u16) -> anyhow::Result<()> {
    app.state::<Terminals>().with(window, id, |session| {
        session.master.resize(size(cols, rows))
    })
}

pub fn close(app: &AppHandle, window: &str, id: u32) {
    app.state::<Terminals>().remove(window, id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_a_cut_character_for_the_next_chunk() {
        let bytes = "ок".as_bytes();
        let mut pending = bytes[..3].to_vec();
        assert_eq!(take_text(&mut pending), "о");
        pending.push(bytes[3]);
        assert_eq!(take_text(&mut pending), "к");
        assert!(pending.is_empty());
    }

    #[test]
    fn replaces_bytes_that_are_not_text() {
        let mut pending = vec![b'a', 0xff, b'b'];
        assert_eq!(take_text(&mut pending), "a\u{fffd}b");
        assert!(pending.is_empty());
    }

    #[test]
    fn puts_the_command_folder_first() {
        let old = std::env::join_paths(["a", "b"]).unwrap();
        let path = with_first(Path::new("bin"), Some(old)).unwrap();
        let folders: Vec<_> = std::env::split_paths(&path).collect();
        assert_eq!(folders, ["bin", "a", "b"].map(std::path::PathBuf::from));
    }

    #[test]
    fn limits_the_size() {
        let limited = size(0, 9000);
        assert_eq!((limited.cols, limited.rows), (1, 500));
    }
}
