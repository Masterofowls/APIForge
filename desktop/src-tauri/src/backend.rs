//! Starts the Python backend, learns its port and stops it together with the window.

use std::fs::{self, File};
use std::io::{self, BufRead, BufReader};
use std::path::Path;
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

const READY_PREFIX: &str = "APIFORGE_READY ";
const START_TIMEOUT: Duration = Duration::from_secs(60);
const STOP_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendConfig {
    base_url: String,
    token: String,
}

#[derive(Deserialize)]
struct Ready {
    port: u16,
}

#[derive(Default)]
pub struct Backend {
    child: Mutex<Option<Child>>,
    config: Mutex<Option<Result<BackendConfig, String>>>,
    config_changed: Condvar,
}

impl Backend {
    pub fn start(self: &Arc<Self>, resources: &Path, data: &Path) {
        match spawn(resources, data) {
            Ok((child, stdout, token)) => {
                *self.child.lock().unwrap() = Some(child);
                let backend = Arc::clone(self);
                thread::spawn(move || backend.read_output(stdout, token));
            }
            Err(error) => self.publish(Err(format!("backend did not start: {error}"))),
        }
    }

    pub fn wait_for_config(&self) -> Result<BackendConfig, String> {
        let guard = self.config.lock().unwrap();
        let (guard, _) = self
            .config_changed
            .wait_timeout_while(guard, START_TIMEOUT, |config| config.is_none())
            .unwrap();
        guard
            .clone()
            .unwrap_or_else(|| Err("backend did not report its port in time".into()))
    }

    pub fn stop(&self) {
        let Some(mut child) = self.child.lock().unwrap().take() else {
            return;
        };
        // The backend shuts down by itself when its stdin closes.
        drop(child.stdin.take());
        let deadline = Instant::now() + STOP_TIMEOUT;
        while Instant::now() < deadline {
            if !matches!(child.try_wait(), Ok(None)) {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        let _ = child.kill();
        let _ = child.wait();
    }

    fn read_output(&self, stdout: ChildStdout, token: String) {
        // Reading goes on after the first match so that the pipe never fills up.
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(port) = parse_ready(&line) {
                self.publish(Ok(BackendConfig {
                    base_url: format!("http://127.0.0.1:{port}"),
                    token: token.clone(),
                }));
            }
        }
        self.publish(Err("backend stopped, see backend.log".into()));
    }

    fn publish(&self, config: Result<BackendConfig, String>) {
        *self.config.lock().unwrap() = Some(config);
        self.config_changed.notify_all();
    }
}

fn parse_ready(line: &str) -> Option<u16> {
    let payload = line.strip_prefix(READY_PREFIX)?;
    serde_json::from_str::<Ready>(payload)
        .ok()
        .map(|ready| ready.port)
}

fn spawn(resources: &Path, data: &Path) -> io::Result<(Child, ChildStdout, String)> {
    fs::create_dir_all(data)?;
    let token = random_token()?;
    let mut command = backend_command(resources);
    command
        .env("APIFORGE_TOKEN", &token)
        .env("APIFORGE_DATA_DIR", data)
        .env("APIFORGE_PORT", "0")
        .env("APIFORGE_WATCH_STDIN", "1")
        .env("PYTHONUTF8", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(File::create(data.join("backend.log"))?);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command.spawn()?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| io::Error::other("backend stdout is not available"))?;
    Ok((child, stdout, token))
}

#[cfg(debug_assertions)]
fn backend_command(_resources: &Path) -> Command {
    let source = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../backend");
    let python = if cfg!(windows) {
        ".venv/Scripts/python.exe"
    } else {
        ".venv/bin/python"
    };
    let mut command = Command::new(source.join(python));
    command
        .args(["-m", "app.server"])
        .current_dir(source)
        .env("APIFORGE_DEV", "1");
    command
}

#[cfg(not(debug_assertions))]
fn backend_command(resources: &Path) -> Command {
    let name = format!("apiforge-backend{}", std::env::consts::EXE_SUFFIX);
    Command::new(resources.join("backend").join(name))
}

fn random_token() -> io::Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| io::Error::other(error.to_string()))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_port_from_the_ready_line_only() {
        assert_eq!(
            parse_ready(r#"APIFORGE_READY {"port": 51234}"#),
            Some(51234)
        );
        assert_eq!(parse_ready("APIFORGE_READY oops"), None);
        assert_eq!(parse_ready("INFO started"), None);
    }

    #[test]
    fn tokens_are_long_and_different() {
        let token = random_token().unwrap();
        assert_eq!(token.len(), 64);
        assert_ne!(token, random_token().unwrap());
    }

    #[test]
    fn waiting_ends_with_the_start_error() {
        let backend = Backend::default();
        backend.publish(Err("no file".into()));
        assert_eq!(backend.wait_for_config().err().as_deref(), Some("no file"));
    }
}
