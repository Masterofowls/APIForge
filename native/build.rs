fn main() {
    println!("cargo:rerun-if-changed=assets/icon.ico");
    println!("cargo:rerun-if-changed=app.toml");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        // GPUI takes the window icon from the resource with number 1.
        let out = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("app.rc");
        let icon = std::env::current_dir().unwrap().join("assets/icon.ico");
        let icon = icon.display().to_string().replace('\\', "/");
        std::fs::write(&out, format!("1 ICON \"{icon}\"\n")).unwrap();
        embed_resource::compile(&out, embed_resource::NONE)
            .manifest_optional()
            .unwrap();
    }
}
