use anyhow::{Context as _, Result};
use auto_launch::{AutoLaunch, AutoLaunchBuilder};

use crate::config::AppConfig;

fn entry(app: &AppConfig) -> Result<AutoLaunch> {
    let exe = std::env::current_exe()?;
    let exe = exe.to_str().context("the program path is not Unicode")?;
    Ok(AutoLaunchBuilder::new()
        .set_app_name(&app.id)
        .set_app_path(exe)
        .set_args(&[super::HIDDEN])
        .build()?)
}

pub fn is_enabled(app: &AppConfig) -> bool {
    entry(app).is_ok_and(|entry| entry.is_enabled().unwrap_or(false))
}

pub fn set(app: &AppConfig, enabled: bool) -> Result<()> {
    let entry = entry(app)?;
    if enabled {
        entry.enable()?;
    } else {
        entry.disable()?;
    }
    Ok(())
}
