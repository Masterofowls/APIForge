use std::fs::File;

use super::paths::Paths;

/// Debug builds write to the terminal, release builds to `app.log`.
/// `RUST_LOG=debug` shows more.
pub fn init(paths: &Paths) {
    let mut builder = env_logger::Builder::from_env(
        env_logger::Env::default().default_filter_or("warn,app=info"),
    );
    if !cfg!(debug_assertions)
        && let Ok(file) = File::create(paths.app_log())
    {
        builder.target(env_logger::Target::Pipe(Box::new(file)));
    }
    let _ = builder.try_init();
}
