pub mod api;
pub mod backend;
pub mod config;
pub mod graphql;
pub mod shell;
pub mod spec;
pub mod store;
#[cfg(test)]
mod testing;
pub mod text;
pub mod ui;

rust_i18n::i18n!("locales", fallback = "en");

pub use shell::run;
