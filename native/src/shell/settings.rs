//! What the user chose in the settings, kept in `settings.json`.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeChoice {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    En,
    Ru,
}

impl Language {
    pub fn code(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::Ru => "ru",
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct Placement {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub maximized: bool,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default)]
pub struct Settings {
    pub theme: ThemeChoice,
    pub language: Language,
    pub close_to_tray: bool,
    pub check_updates: bool,
    pub window: Option<Placement>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: ThemeChoice::default(),
            language: Language::default(),
            close_to_tray: true,
            check_updates: true,
            window: None,
        }
    }
}

pub struct SettingsFile {
    path: PathBuf,
    current: Settings,
}

impl SettingsFile {
    /// A missing or damaged file means the default settings.
    pub fn load(path: &Path) -> Self {
        let current = match fs::read(path) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|error| {
                log::warn!("settings are damaged, using the defaults: {error}");
                Settings::default()
            }),
            Err(_) => Settings::default(),
        };
        Self {
            path: path.into(),
            current,
        }
    }

    pub fn get(&self) -> &Settings {
        &self.current
    }

    pub fn set(&mut self, settings: Settings) -> io::Result<()> {
        if self.current == settings {
            return Ok(());
        }
        // The rename keeps the old file whole if writing is interrupted.
        let temporary = self.path.with_extension("json.tmp");
        fs::write(&temporary, serde_json::to_vec_pretty(&settings)?)?;
        fs::rename(&temporary, &self.path)?;
        self.current = settings;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempDir;

    #[test]
    fn settings_survive_a_restart() {
        let folder = TempDir::new();
        let path = folder.path().join("settings.json");
        let changed = Settings {
            theme: ThemeChoice::Dark,
            language: Language::Ru,
            close_to_tray: false,
            check_updates: false,
            window: Some(Placement {
                x: 10.0,
                y: 20.0,
                width: 800.0,
                height: 600.0,
                maximized: true,
            }),
        };
        SettingsFile::load(&path).set(changed.clone()).unwrap();
        assert_eq!(SettingsFile::load(&path).get(), &changed);
    }

    #[test]
    fn a_partial_or_damaged_file_does_not_stop_the_app() {
        let folder = TempDir::new();
        let path = folder.path().join("settings.json");
        fs::write(&path, r#"{"theme": "light"}"#).unwrap();
        let partial = SettingsFile::load(&path);
        assert_eq!(partial.get().theme, ThemeChoice::Light);
        assert!(partial.get().close_to_tray);

        fs::write(&path, "{broken").unwrap();
        assert_eq!(SettingsFile::load(&path).get(), &Settings::default());
    }
}
