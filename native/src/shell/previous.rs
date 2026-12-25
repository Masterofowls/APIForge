//! Takes over the data of the version with the web interface. The old files
//! are only read, so that version keeps working with its own copy.

use std::fs::{self, File, OpenOptions};
use std::io;
use std::path::Path;

use anyhow::{Context as _, Result, bail};
use rust_i18n::t;

use super::paths::Paths;

const DATABASE: &str = "apiforge.db";
/// SQLite keeps the latest changes here until it moves them to the database.
const JOURNAL: &str = "apiforge.db-wal";
const FILES: &str = "files";

/// Copies the data once: when there is no database yet.
pub fn copy(paths: &Paths) -> Result<()> {
    let Some(previous) = &paths.previous else {
        return Ok(());
    };
    let target = paths.data.join(DATABASE);
    if target.exists() {
        return Ok(());
    }
    let mut database = match open_alone(&previous.join(DATABASE)) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) if is_busy(&error) => bail!(t!("backend.previous_busy")),
        Err(error) => return Err(error).context(t!("backend.previous_failed")),
    };
    let copied = (|| -> io::Result<()> {
        let temporary = paths.data.join("apiforge.db.tmp");
        io::copy(&mut database, &mut File::create(&temporary)?)?;
        let journal = previous.join(JOURNAL);
        if journal.exists() {
            fs::copy(journal, paths.data.join(JOURNAL))?;
        }
        let files = previous.join(FILES);
        if files.is_dir() {
            copy_files(&files, &paths.data.join(FILES))?;
        }
        // The last step: only a complete copy gets the real name.
        fs::rename(temporary, &target)
    })();
    copied.context(t!("backend.previous_failed"))?;
    log::info!("copied the data from {}", previous.display());
    Ok(())
}

/// Fails while another program has the database open, so that a half-written
/// one is never copied.
fn open_alone(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt as _;
        options.share_mode(0);
    }
    options.open(path)
}

fn is_busy(error: &io::Error) -> bool {
    const ERROR_SHARING_VIOLATION: i32 = 32;
    cfg!(windows) && error.raw_os_error() == Some(ERROR_SHARING_VIOLATION)
}

fn copy_files(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        if entry.file_type()?.is_file() {
            fs::copy(entry.path(), to.join(entry.file_name()))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempDir;

    fn folders() -> (TempDir, TempDir, Paths) {
        let (old, new) = (TempDir::new(), TempDir::new());
        let mut paths = Paths::at(new.path().into()).unwrap();
        paths.previous = Some(old.path().into());
        (old, new, paths)
    }

    #[test]
    fn the_data_is_copied_once_and_the_old_files_stay() {
        let (old, _new, paths) = folders();
        fs::write(old.path().join(DATABASE), "one").unwrap();
        fs::write(old.path().join(JOURNAL), "journal").unwrap();
        fs::create_dir(old.path().join(FILES)).unwrap();
        fs::write(old.path().join(FILES).join("a"), "file").unwrap();
        copy(&paths).unwrap();
        let read = |path: &str| fs::read_to_string(paths.data.join(path)).unwrap();
        assert_eq!(read(DATABASE), "one");
        assert_eq!(read(JOURNAL), "journal");
        assert_eq!(read("files/a"), "file");

        fs::write(old.path().join(DATABASE), "two").unwrap();
        copy(&paths).unwrap();
        assert_eq!(read(DATABASE), "one", "own data must not be replaced");
        assert!(old.path().join(DATABASE).exists());
    }

    #[test]
    fn nothing_to_copy_is_fine() {
        let (_old, _new, paths) = folders();
        copy(&paths).unwrap();
        assert!(!paths.data.join(DATABASE).exists());
    }

    #[cfg(windows)]
    #[test]
    fn a_database_in_use_is_not_copied() {
        let (old, _new, paths) = folders();
        fs::write(old.path().join(DATABASE), "one").unwrap();
        let running = File::open(old.path().join(DATABASE)).unwrap();
        assert!(copy(&paths).is_err());
        assert!(!paths.data.join(DATABASE).exists());
        drop(running);
        copy(&paths).unwrap();
        assert!(paths.data.join(DATABASE).exists());
    }
}
