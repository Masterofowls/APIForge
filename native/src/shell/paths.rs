use std::fs;
use std::path::PathBuf;

use anyhow::{Context as _, Result};
use directories::BaseDirs;

/// The folder of the old web version (0.2.0 and earlier) in %APPDATA%.
const PREVIOUS: &str = "app.apiforge.desktop";

#[derive(Clone, Debug)]
pub struct Paths {
    /// Settings, logs, and the marker of the running copy.
    pub root: PathBuf,
    /// Belongs to the backend: databases and files.
    pub data: PathBuf,
    /// Data of the version with the web interface, `None` in tests and second copies.
    pub previous: Option<PathBuf>,
}

impl Paths {
    /// `APP_DATA_ROOT` moves everything elsewhere, for tests and a second copy.
    pub fn new(app_id: &str) -> Result<Self> {
        if let Some(root) = std::env::var_os("APP_DATA_ROOT") {
            return Self::at(root.into());
        }
        let folders = BaseDirs::new().context("the user folder is not available")?;
        // Not the local folder: Velopack installs the program to
        // %LOCALAPPDATA%\<id> and deletes it on uninstall.
        let mut paths = Self::at(folders.data_dir().join(app_id))?;
        paths.previous = Some(folders.data_dir().join(PREVIOUS));
        Ok(paths)
    }

    pub fn at(root: PathBuf) -> Result<Self> {
        let data = root.join("data");
        fs::create_dir_all(&data).with_context(|| format!("cannot create {}", data.display()))?;
        Ok(Self {
            root,
            data,
            previous: None,
        })
    }

    pub fn settings(&self) -> PathBuf {
        self.root.join("settings.json")
    }

    /// Open tabs with unsaved requests and the selected project.
    pub fn session(&self) -> PathBuf {
        self.root.join("session.json")
    }

    pub fn app_log(&self) -> PathBuf {
        self.root.join("app.log")
    }

    pub fn backend_log(&self) -> PathBuf {
        self.root.join("backend.log")
    }
}
