//! `app.toml`: the name, the window, and the way to reach the backend.

use std::path::{Path, PathBuf};

use anyhow::{Context as _, Result, ensure};
use serde::Deserialize;

const SOURCE: &str = include_str!("../app.toml");

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub app: AppConfig,
    pub updates: UpdatesConfig,
    pub backend: BackendConfig,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdatesConfig {
    pub source: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AppConfig {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub hotkey: String,
    pub window: [u16; 2],
    pub min_window: [u16; 2],
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Process,
    Remote,
    None,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BackendConfig {
    pub mode: Mode,
    #[serde(default)]
    pub url: String,
    pub health: String,
    pub start_timeout_seconds: u64,
    pub dev: LaunchConfig,
    pub release: LaunchConfig,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LaunchConfig {
    pub dir: PathBuf,
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
}

impl Config {
    /// `APP_BACKEND_URL` replaces the configured backend, for example with one
    /// that already runs under a debugger. `APP_UPDATE_SOURCE` replaces
    /// `updates.source`, for example with the folder `releases/`.
    pub fn load() -> Result<Self> {
        let mut config = Self::parse(SOURCE)?;
        if let Ok(url) = std::env::var("APP_BACKEND_URL") {
            config.backend.mode = Mode::Remote;
            config.backend.url = url;
            config.check()?;
        }
        if let Ok(source) = std::env::var("APP_UPDATE_SOURCE") {
            config.updates.source = source;
        }
        Ok(config)
    }

    pub fn parse(source: &str) -> Result<Self> {
        let config: Self = toml::from_str(source).context("app.toml is not valid")?;
        config.check()?;
        Ok(config)
    }

    fn check(&self) -> Result<()> {
        let id = &self.app.id;
        ensure!(
            !id.is_empty()
                && id
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || ".-_".contains(c)),
            "app.id may contain only Latin letters, digits, dots, hyphens, and underscores"
        );
        let source = &self.updates.source;
        ensure!(
            source.is_empty() || source.starts_with("https://"),
            "updates.source must start with https://"
        );
        let backend = &self.backend;
        if backend.mode == Mode::Remote {
            ensure!(
                backend.url.starts_with("https://") || is_local(&backend.url),
                "backend.url must start with https:// (http:// is allowed only for this computer)"
            );
        }
        ensure!(
            backend.health.starts_with('/'),
            "backend.health must start with /"
        );
        Ok(())
    }
}

/// Tokens go over plain HTTP only inside this computer.
fn is_local(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("http://") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let host = match authority.rsplit_once(':') {
        Some((host, port)) if port.parse::<u16>().is_ok() => host,
        _ => authority,
    };
    matches!(host, "127.0.0.1" | "localhost" | "[::1]")
}

impl BackendConfig {
    /// The launch settings of this build and the folder their paths start from.
    pub fn launch(&self) -> Result<(&LaunchConfig, PathBuf)> {
        if cfg!(debug_assertions) {
            Ok((&self.dev, Path::new(env!("CARGO_MANIFEST_DIR")).into()))
        } else {
            let exe = std::env::current_exe().context("the program path is unknown")?;
            let folder = exe.parent().context("the program has no folder")?;
            Ok((&self.release, folder.into()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(from: &str, to: &str) -> Result<Config> {
        assert!(SOURCE.contains(from), "app.toml no longer contains {from}");
        Config::parse(&SOURCE.replacen(from, to, 1))
    }

    #[test]
    fn the_shipped_file_is_valid() {
        Config::parse(SOURCE).unwrap();
    }

    #[test]
    fn mistakes_are_reported() {
        assert!(with("[backend]\n", "[backend]\nhaelth = \"/\"\n").is_err());
        assert!(with("health = \"/api/health\"", "health = \"health\"").is_err());
        assert!(with("health = \"/api/health\"", "health = \"\"").is_err());
        assert!(with("source = \"https://", "source = \"http://").is_err());
        let source = SOURCE.lines().map(|line| {
            if line.starts_with("id = ") {
                "id = \"../escape\""
            } else {
                line
            }
        });
        assert!(Config::parse(&source.collect::<Vec<_>>().join("\n")).is_err());
    }

    #[test]
    fn plain_http_is_only_for_this_computer() {
        for url in [
            "http://127.0.0.1:8000",
            "http://localhost",
            "http://[::1]:80/x",
        ] {
            assert!(is_local(url), "{url}");
        }
        for url in [
            "http://example.com",
            "http://localhost.example.com",
            "http://localhost@example.com",
            "http://127.0.0.1:80@example.com",
        ] {
            assert!(!is_local(url), "{url}");
        }
    }
}
