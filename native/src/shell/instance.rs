//! One running copy. A second start passes its files to the first one and exits.

use std::fs::{self, File, TryLockError};
use std::io::{BufRead as _, BufReader, Read as _, Write as _};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::Duration;

use anyhow::{Context as _, Result, ensure};
use serde::{Deserialize, Serialize};

const TIMEOUT: Duration = Duration::from_secs(3);
const MAX_MESSAGE: u64 = 1024 * 1024;

#[derive(Deserialize, Serialize)]
struct Address {
    port: u16,
    key: String,
    pid: u32,
}

#[derive(Deserialize, Serialize)]
struct Message {
    key: String,
    files: Vec<PathBuf>,
}

pub struct Instance {
    listener: TcpListener,
    key: String,
    /// The system releases the lock even after a crash.
    _lock: File,
}

impl Instance {
    /// `None` means that another copy runs and has received the files.
    pub fn acquire(root: &Path, files: &[PathBuf]) -> Result<Option<Self>> {
        let lock = File::create(root.join("instance.lock"))?;
        let address = root.join("instance.json");
        match lock.try_lock() {
            Ok(()) => {}
            Err(TryLockError::WouldBlock) => {
                send(&address, files).context("the running copy does not answer")?;
                return Ok(None);
            }
            Err(TryLockError::Error(error)) => return Err(error.into()),
        }
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        let key = crate::backend::random_token()?;
        let own = Address {
            port: listener.local_addr()?.port(),
            key: key.clone(),
            pid: std::process::id(),
        };
        fs::write(&address, serde_json::to_vec(&own)?)?;
        Ok(Some(Self {
            listener,
            key,
            _lock: lock,
        }))
    }

    /// Calls `opened` for every later start of the program.
    pub fn listen(self, opened: impl Fn(Vec<PathBuf>) + Send + 'static) {
        thread::spawn(move || {
            for stream in self.listener.incoming().flatten() {
                match self.receive(stream) {
                    Ok(files) => opened(files),
                    Err(error) => log::warn!("a message to the running copy was refused: {error}"),
                }
            }
        });
    }

    fn receive(&self, mut stream: TcpStream) -> Result<Vec<PathBuf>> {
        stream.set_read_timeout(Some(TIMEOUT))?;
        let mut line = String::new();
        BufReader::new(stream.try_clone()?.take(MAX_MESSAGE)).read_line(&mut line)?;
        let message: Message = serde_json::from_str(&line)?;
        ensure!(message.key == self.key, "wrong key");
        stream.write_all(b"ok\n")?;
        Ok(message.files)
    }
}

fn send(address: &Path, files: &[PathBuf]) -> Result<()> {
    let address: Address = serde_json::from_slice(&fs::read(address)?)?;
    allow_foreground(address.pid);
    let mut stream =
        TcpStream::connect_timeout(&(Ipv4Addr::LOCALHOST, address.port).into(), TIMEOUT)?;
    stream.set_read_timeout(Some(TIMEOUT))?;
    let message = Message {
        key: address.key,
        files: files.to_vec(),
    };
    writeln!(stream, "{}", serde_json::to_string(&message)?)?;
    let mut answer = String::new();
    BufReader::new(stream).read_line(&mut answer)?;
    ensure!(answer == "ok\n", "unexpected answer");
    Ok(())
}

/// Windows lets only the program the user has just started bring a window forward.
fn allow_foreground(_pid: u32) {
    #[cfg(windows)]
    // SAFETY: the call takes a plain number and has no memory requirements.
    unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow(_pid);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;

    use super::*;
    use crate::testing::TempDir;

    #[test]
    fn the_second_start_hands_its_files_over() {
        let folder = TempDir::new();
        let first = Instance::acquire(folder.path(), &[]).unwrap().unwrap();
        let (sender, receiver) = mpsc::channel();
        first.listen(move |files| sender.send(files).unwrap());

        let files = vec![PathBuf::from("отчёт.txt")];
        assert!(Instance::acquire(folder.path(), &files).unwrap().is_none());
        assert_eq!(receiver.recv_timeout(TIMEOUT).unwrap(), files);
    }

    #[test]
    fn a_message_with_a_wrong_key_is_refused() {
        let folder = TempDir::new();
        let first = Instance::acquire(folder.path(), &[]).unwrap().unwrap();
        let (sender, receiver) = mpsc::channel();
        first.listen(move |files| sender.send(files).unwrap());

        let path = folder.path().join("instance.json");
        let mut address: Address = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        address.key = "guess".into();
        fs::write(&path, serde_json::to_vec(&address).unwrap()).unwrap();
        assert!(send(&path, &[]).is_err());
        assert!(receiver.try_recv().is_err());
    }
}
