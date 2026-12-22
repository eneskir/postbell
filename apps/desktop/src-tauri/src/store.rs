use serde::Serialize;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

pub const SUPPORTED_VERSION: u64 = 12;
const FILE: &str = "store.json";
const TMP: &str = "store.json.tmp";
const LOCK: &str = "store.lock";

/// Error sent to the UI: `code` is one of `PortErrorCode` in `src/core/port.ts`, and `detail` is only for diagnosis.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PortErr {
    pub code: &'static str,
    pub detail: String,
}

impl PortErr {
    pub fn new(code: &'static str, detail: impl ToString) -> Self {
        PortErr { code, detail: detail.to_string() }
    }
}

pub fn path(dir: &Path) -> PathBuf {
    dir.join(FILE)
}

pub fn cleanup(dir: &Path) -> std::io::Result<bool> {
    // A temporary file another writer is filling right now is not a leftover.
    let _held = hold(dir)?;
    match fs::remove_file(dir.join(TMP)) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e),
    }
}

/// `None` when there is no file yet (first launch).
pub fn load(dir: &Path) -> Result<Option<String>, PortErr> {
    match fs::read_to_string(path(dir)) {
        Ok(t) => Ok(Some(t)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(PortErr::new("STORE_READ", e)),
    }
}

/// The file's size and last change, or None with no file: a cheap sign that it may have changed.
pub fn stamp(dir: &Path) -> Result<Option<String>, PortErr> {
    match fs::metadata(path(dir)) {
        Ok(m) => {
            let at = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
            Ok(Some(format!("{}-{at}", m.len())))
        }
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(PortErr::new("STORE_READ", e)),
    }
}

/// Names a store text for the next save, as `board::read` names a board's: the window and `postbell --mcp` compute the same.
pub fn rev(text: &str) -> String {
    crate::board::fnv(text.as_bytes())
}

fn version_of(text: &str) -> Option<u64> {
    serde_json::from_str::<serde_json::Value>(text).ok()?.get("version")?.as_u64()
}

/// Lets tests cut a write halfway.
#[derive(Clone, Copy, PartialEq)]
enum Cut {
    Never,
    HalfWritten,
}

/// One writer at a time: the mutex within this process, a lock on `store.lock` between the window and `postbell --mcp`.
static WRITING: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Held while the store's files change; released when dropped.
pub struct Held {
    _file: fs::File,
    _one: std::sync::MutexGuard<'static, ()>,
}

pub const LOCK_FILE: &str = LOCK;

pub fn hold(dir: &Path) -> std::io::Result<Held> {
    fs::create_dir_all(dir)?;
    let one = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let file = fs::OpenOptions::new().create(true).truncate(false).write(true).open(dir.join(LOCK))?;
    file.lock()?;
    Ok(Held { _file: file, _one: one })
}

/// Replaces the store when it is still the text named by `previous` (None: no file yet), and returns the new `rev`; a
/// store changed since gives `STORE_CHANGED`, so neither the window nor an AI app writes over the other's change.
pub fn save(dir: &Path, text: &str, previous: Option<&str>) -> Result<String, PortErr> {
    save_cut(dir, text, previous, Cut::Never)
}

fn save_cut(dir: &Path, text: &str, previous: Option<&str>, cut: Cut) -> Result<String, PortErr> {
    if version_of(text) != Some(SUPPORTED_VERSION) {
        return Err(PortErr::new("STORE_WRITE", format!("store to write is not version {SUPPORTED_VERSION}")));
    }
    let w = |e: std::io::Error| PortErr::new("STORE_WRITE", e);
    let _held = hold(dir).map_err(w)?;
    let current = load(dir)?;
    if current.as_deref().map(rev).as_deref() != previous {
        return Err(PortErr::new("STORE_CHANGED", "the store changed since it was read"));
    }
    // A store that cannot be read cannot be checked for a newer version, so it is not overwritten.
    if let Some(v) = current.as_deref().and_then(version_of) {
        if v > SUPPORTED_VERSION {
            return Err(PortErr::new("STORE_NEWER_VERSION", format!("store on disk is version {v}")));
        }
        // The first save after an update keeps the older file, so going back to the older app loses nothing.
        let old = dir.join(format!("store.v{v}.json"));
        if v < SUPPORTED_VERSION && !old.exists() {
            fs::copy(path(dir), &old).map_err(w)?;
        }
    }
    let tmp = dir.join(TMP);
    {
        let mut f = fs::File::create(&tmp).map_err(w)?;
        if cut == Cut::HalfWritten {
            f.write_all(&text.as_bytes()[..text.len() / 2]).map_err(w)?;
            return Err(PortErr::new("STORE_WRITE", "test: write cut halfway"));
        }
        f.write_all(text.as_bytes()).map_err(w)?;
        f.sync_all().map_err(w)?;
    }
    // On Windows `rename` replaces the existing file (MoveFileExW with MOVEFILE_REPLACE_EXISTING).
    fs::rename(&tmp, path(dir)).map_err(w)?;
    Ok(rev(text))
}

/// Reads, changes and saves the store for `postbell --mcp`, again from the top when the window saved in between. Only a
/// store of the version this build writes is changed: an older one is the window's to bring up to date first.
pub fn edit<T>(dir: &Path, mut change: impl FnMut(&mut serde_json::Value) -> Result<T, String>) -> Result<T, String> {
    for _ in 0..5 {
        let text = load(dir).map_err(|e| e.detail)?.ok_or("Postbell has no data yet: open Postbell once first.")?;
        if version_of(&text) != Some(SUPPORTED_VERSION) {
            return Err("Postbell's data file is from another version of Postbell: open Postbell once, then try again.".into());
        }
        let mut v: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("Postbell's data file cannot be read: {e}"))?;
        let out = change(&mut v)?;
        let next = serde_json::to_string_pretty(&v).map_err(|e| e.to_string())? + "\n";
        match save(dir, &next, Some(&rev(&text))) {
            Ok(_) => return Ok(out),
            Err(e) if e.code == "STORE_CHANGED" => continue,
            Err(e) => return Err(e.detail),
        }
    }
    Err("Postbell keeps saving its data: try again".into())
}

pub fn backup(dir: &Path, unix_secs: u64) -> Result<PathBuf, PortErr> {
    let to = dir.join(format!("store.unreadable-{unix_secs}.json"));
    fs::copy(path(dir), &to).map_err(|e| PortErr::new("STORE_BACKUP", e))?;
    Ok(to)
}

pub fn brand_folders(text: &str) -> Vec<String> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(text) else { return vec![] };
    v.get("brands")
        .and_then(|b| b.as_array())
        .map(|list| list.iter().filter_map(|b| b.get("folder")?.as_str().map(String::from)).collect())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    const CURRENT_A: &str = r#"{"version":12,"brands":[{"folder":"C:/a"}]}"#;
    const CURRENT_B: &str = r#"{"version":12,"brands":[]}"#;

    /// A save over whatever is on disk now, as a window that has just read the store.
    fn save(d: &Path, text: &str) -> Result<String, PortErr> {
        super::save(d, text, now(d).as_deref())
    }

    fn now(d: &Path) -> Option<String> {
        load(d).ok().flatten().as_deref().map(rev)
    }

    #[test]
    fn the_stamp_changes_with_the_file() {
        let d = TestDir::new("test-stamp");
        assert_eq!(stamp(&d).unwrap(), None);
        save(&d, CURRENT_A).unwrap();
        let a = stamp(&d).unwrap().unwrap();
        assert_eq!(stamp(&d).unwrap().as_deref(), Some(a.as_str()));
        save(&d, CURRENT_B).unwrap();
        assert_ne!(stamp(&d).unwrap().unwrap(), a);
    }

    #[test]
    fn a_save_from_a_stale_read_is_refused_and_changes_nothing() {
        let d = TestDir::new("test-stale");
        assert_eq!(super::save(&d, CURRENT_A, Some("0")).unwrap_err().code, "STORE_CHANGED", "no file yet, but the writer expected one");
        let r1 = super::save(&d, CURRENT_A, None).unwrap();
        assert_eq!(r1, rev(CURRENT_A));
        assert_eq!(super::save(&d, CURRENT_B, None).unwrap_err().code, "STORE_CHANGED", "a file appeared since");
        let r2 = super::save(&d, CURRENT_B, Some(&r1)).unwrap();
        assert_eq!(super::save(&d, CURRENT_A, Some(&r1)).unwrap_err().code, "STORE_CHANGED");
        assert_eq!(load(&d).unwrap().as_deref(), Some(CURRENT_B));
        super::save(&d, CURRENT_A, Some(&r2)).unwrap();
    }

    #[test]
    fn an_edit_starts_again_from_the_window_s_save() {
        let d = TestDir::new("test-edit");
        assert!(edit(&d, |_| Ok(())).unwrap_err().contains("open Postbell once"));
        save(&d, CURRENT_B).unwrap();
        let mut runs = 0;
        edit(&d, |v| {
            runs += 1;
            if runs == 1 {
                // The window saves while the edit runs: the edit's write is refused and it reads again.
                save(&d, r#"{"version":12,"brands":[{"folder":"C:/w"}]}"#).unwrap();
            }
            v["brands"].as_array_mut().unwrap().push(serde_json::json!({"folder": "C:/ai"}));
            Ok(())
        })
        .unwrap();
        assert_eq!(runs, 2);
        assert_eq!(brand_folders(&load(&d).unwrap().unwrap()), ["C:/w", "C:/ai"]);
        fs::write(path(&d), r#"{"version":11,"brands":[]}"#).unwrap();
        assert!(edit(&d, |_| Ok(())).unwrap_err().contains("another version"));
    }

    #[test]
    fn missing_file_is_first_launch() {
        let d = TestDir::new("test-missing");
        assert_eq!(load(&d), Ok(None));
    }

    #[test]
    fn save_then_load_round_trips() {
        let d = TestDir::new("test-roundtrip");
        save(&d, CURRENT_A).unwrap();
        save(&d, CURRENT_B).unwrap();
        assert_eq!(load(&d).unwrap().as_deref(), Some(CURRENT_B));
        assert!(!d.join(TMP).exists());
    }

    #[test]
    fn cut_mid_write_keeps_old_file_and_cleanup_removes_tmp() {
        let d = TestDir::new("test-cut");
        save(&d, CURRENT_A).unwrap();
        let r = save_cut(&d, CURRENT_B, now(&d).as_deref(), Cut::HalfWritten);
        assert_eq!(r.unwrap_err().code, "STORE_WRITE");
        assert!(d.join(TMP).exists(), "the partial temp file stays");
        assert_eq!(load(&d).unwrap().as_deref(), Some(CURRENT_A), "the old store is intact");
        assert_eq!(cleanup(&d).unwrap(), true);
        assert!(!d.join(TMP).exists());
        assert_eq!(cleanup(&d).unwrap(), false);
        assert_eq!(load(&d).unwrap().as_deref(), Some(CURRENT_A));
    }

    #[test]
    fn newer_version_on_disk_is_never_overwritten() {
        let d = TestDir::new("test-newer");
        let newer = r#"{"version":13,"future":true}"#;
        fs::write(path(&d), newer).unwrap();
        assert_eq!(save(&d, CURRENT_B).unwrap_err().code, "STORE_NEWER_VERSION");
        assert_eq!(load(&d).unwrap().as_deref(), Some(newer));
    }

    #[test]
    fn unreadable_file_on_disk_is_never_overwritten() {
        let d = TestDir::new("test-unreadable");
        let bytes = [b'{', 0xFF, 0xFE, b'}'];
        fs::write(path(&d), bytes).unwrap();
        assert_eq!(save(&d, CURRENT_B).unwrap_err().code, "STORE_READ");
        assert_eq!(fs::read(path(&d)).unwrap(), bytes);
    }

    #[test]
    fn only_current_version_is_written() {
        let d = TestDir::new("test-version");
        assert_eq!(save(&d, r#"{"version":13}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":11}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":10}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":9}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":8}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":7}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":6}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":5}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":4}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":3}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":2}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, r#"{"version":1}"#).unwrap_err().code, "STORE_WRITE");
        assert_eq!(save(&d, "corrupt").unwrap_err().code, "STORE_WRITE");
        assert_eq!(load(&d), Ok(None));
    }

    #[test]
    fn first_save_over_an_older_version_keeps_a_copy_once() {
        let d = TestDir::new("test-older");
        let v1 = r#"{"version":1,"brands":[]}"#;
        fs::write(path(&d), v1).unwrap();
        save(&d, CURRENT_A).unwrap();
        assert_eq!(fs::read_to_string(d.join("store.v1.json")).unwrap(), v1);
        assert_eq!(load(&d).unwrap().as_deref(), Some(CURRENT_A));
        save(&d, CURRENT_B).unwrap();
        assert_eq!(fs::read_to_string(d.join("store.v1.json")).unwrap(), v1, "a later save leaves the copy alone");
        fs::write(path(&d), r#"{"version":1,"brands":[{"folder":"C:/later"}]}"#).unwrap();
        save(&d, CURRENT_A).unwrap();
        assert_eq!(fs::read_to_string(d.join("store.v1.json")).unwrap(), v1, "an existing copy is never overwritten");
        let d = TestDir::new("test-older-5");
        let v5 = r#"{"version":5,"brands":[]}"#;
        fs::write(path(&d), v5).unwrap();
        save(&d, CURRENT_A).unwrap();
        assert_eq!(fs::read_to_string(d.join("store.v5.json")).unwrap(), v5, "the version just before is kept too");
    }

    #[test]
    fn backup_copies_unreadable_file() {
        let d = TestDir::new("test-backup");
        fs::write(path(&d), "{corrupt").unwrap();
        let b = backup(&d, 42).unwrap();
        assert_eq!(fs::read_to_string(b).unwrap(), "{corrupt");
        assert_eq!(fs::read_to_string(path(&d)).unwrap(), "{corrupt");
    }

    #[test]
    fn brand_folders_come_from_store() {
        assert_eq!(brand_folders(CURRENT_A), vec!["C:/a".to_string()]);
        assert!(brand_folders("corrupt").is_empty());
    }
}
