//! Files that open with this program. Written for the current user when the
//! program is installed and removed together with it.

use std::path::Path;

use windows_registry::{CURRENT_USER, Key, Result};

const CLASSES: &str = r"Software\Classes";
/// The names differ from those of the old web version, which may still be installed.
const BACKUP: &str = "APIForge.Native.Backup";
const COLLECTION: &str = "APIForge.Native.Collection";

/// The program is offered for these types; what opens them now stays.
const SHARED_TYPES: [&str; 3] = ["json", "yaml", "yml"];
const BACKUP_TYPE: &str = "apiforge";

pub fn add() {
    let result = std::env::current_exe()
        .map_err(Into::into)
        .and_then(|program| {
            CURRENT_USER
                .create(CLASSES)
                .and_then(|key| write(&key, &program))
        });
    if let Err(error) = result {
        log::warn!("file types are not registered: {error}");
    }
    tell_explorer();
}

pub fn remove() {
    if let Ok(classes) = CURRENT_USER.options().read().write().open(CLASSES) {
        erase(&classes);
    }
    tell_explorer();
}

fn write(classes: &Key, program: &Path) -> Result<()> {
    let program = program.display();
    for (id, name) in [(BACKUP, "APIForge backup"), (COLLECTION, "API collection")] {
        let class = classes.create(id)?;
        class.set_string("", name)?;
        class
            .create("DefaultIcon")?
            .set_string("", format!("\"{program}\",0"))?;
        class
            .create(r"shell\open\command")?
            .set_string("", format!("\"{program}\" \"%1\""))?;
    }
    offer(classes, BACKUP_TYPE, BACKUP)?;
    for extension in SHARED_TYPES {
        offer(classes, extension, COLLECTION)?;
    }
    let backup = classes.create(format!(".{BACKUP_TYPE}"))?;
    if backup.get_string("").is_ok_and(|owner| !owner.is_empty()) {
        return Ok(());
    }
    backup.set_string("", BACKUP)
}

fn offer(classes: &Key, extension: &str, id: &str) -> Result<()> {
    classes
        .create(format!(r".{extension}\OpenWithProgids"))?
        .set_string(id, "")
}

/// Keys that are missing already are fine.
fn erase(classes: &Key) {
    for id in [BACKUP, COLLECTION] {
        let _ = classes.remove_tree(id);
    }
    let open = |path: String| classes.options().read().write().open(path);
    for extension in SHARED_TYPES.into_iter().chain([BACKUP_TYPE]) {
        if let Ok(key) = open(format!(r".{extension}\OpenWithProgids")) {
            let _ = key.remove_value(BACKUP);
            let _ = key.remove_value(COLLECTION);
        }
    }
    if let Ok(key) = open(format!(".{BACKUP_TYPE}"))
        && key.get_string("").is_ok_and(|owner| owner == BACKUP)
    {
        let _ = key.remove_value("");
    }
}

fn tell_explorer() {
    use windows::Win32::UI::Shell::{SHCNE_ASSOCCHANGED, SHCNF_IDLIST, SHChangeNotify};
    // SAFETY: this event takes no items.
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn other_programs_keep_their_files() {
        let path = format!(r"Software\APIForge-test-{}", std::process::id());
        let classes = CURRENT_USER.create(&path).unwrap();
        let shared = classes.create(r".json\OpenWithProgids").unwrap();
        shared.set_string("Editor", "").unwrap();
        classes
            .create(".json")
            .unwrap()
            .set_string("", "Editor")
            .unwrap();

        write(&classes, Path::new(r"C:\Program Files\a\apiforge.exe")).unwrap();
        let command = classes
            .open(format!(r"{COLLECTION}\shell\open\command"))
            .unwrap();
        assert_eq!(
            command.get_string("").unwrap(),
            r#""C:\Program Files\a\apiforge.exe" "%1""#
        );
        let default = |name: &str| classes.open(name).unwrap().get_string("");
        assert_eq!(default(".json").unwrap(), "Editor");
        assert_eq!(default(".apiforge").unwrap(), BACKUP);
        assert!(shared.get_string(COLLECTION).is_ok());

        erase(&classes);
        assert!(classes.open(COLLECTION).is_err());
        assert!(default(".apiforge").is_err());
        assert!(shared.get_string(COLLECTION).is_err());
        assert!(shared.get_string("Editor").is_ok());

        CURRENT_USER.remove_tree(&path).unwrap();
    }
}
