//! «Veriler»: the store as a JSON file the user saves or opens. The store holds no passwords, so neither does the file.
use crate::store::{self, PortErr};
use std::io::Read;
use std::path::Path;

/// Far above a real store; a bigger file is not a Postbell data file.
pub const MAX_BYTES: u64 = 8 * 1024 * 1024;

/// The dialog's suggestion must be a bare `.json` (data) or `.csv` (History) file name.
pub fn valid_name(name: &str) -> bool {
    (name.ends_with(".json") || name.ends_with(".csv")) && name.len() <= 100 && !name.contains(['/', '\\', ':'])
}

pub fn write(path: &Path, text: &str) -> Result<(), PortErr> {
    write_whole(path, text.as_bytes()).map_err(|e| PortErr::new("DATA_WRITE", e))
}

/// Writes a new file next to the target and renames it, so a failed save keeps the old file whole. `create_new` never
/// takes a file of the user's that has the temp name.
pub fn write_whole(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(format!(".{}.part", std::process::id()));
    let tmp = std::path::PathBuf::from(tmp);
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
    let written = file.write_all(bytes).and_then(|()| file.sync_all());
    drop(file);
    let done = written.and_then(|()| std::fs::rename(&tmp, path));
    if done.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    done
}

pub fn read(path: &Path) -> Result<String, PortErr> {
    let file = std::fs::File::open(path).map_err(|e| PortErr::new("DATA_READ", e))?;
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|e| PortErr::new("DATA_READ", e))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(PortErr::new("DATA_TOO_LARGE", format!("over {MAX_BYTES} bytes")));
    }
    String::from_utf8(bytes).map_err(|_| PortErr::new("DATA_READ", "not UTF-8 text"))
}

/// Copies the store before an import replaces it; a first launch has nothing to copy.
pub fn keep(dir: &Path, unix_secs: u64) -> Result<(), PortErr> {
    let from = store::path(dir);
    if !from.exists() {
        return Ok(());
    }
    std::fs::copy(&from, dir.join(format!("store.before-import-{unix_secs}.json"))).map(|_| ()).map_err(|e| PortErr::new("STORE_BACKUP", e))
}

/// Removes every file and folder in the data folder except `logs`, whose file stays open while the app runs; returns the count.
pub fn remove_all(dir: &Path) -> Result<usize, PortErr> {
    let fail = |e: std::io::Error| PortErr::new("DATA_WRITE", e);
    let mut n = 0;
    // Held so a save by an AI app cannot write the store back between the reads and the removals.
    let held = crate::store::hold(dir).map_err(fail)?;
    for entry in std::fs::read_dir(dir).map_err(fail)? {
        let entry = entry.map_err(fail)?;
        if entry.file_name() == "logs" || entry.file_name() == crate::store::LOCK_FILE {
            continue;
        }
        let path = entry.path();
        if entry.file_type().map_err(fail)?.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) }.map_err(fail)?;
        n += 1;
    }
    drop(held);
    // The empty lock file goes last; a writer that took it meanwhile finds no store and stops.
    let _ = std::fs::remove_file(dir.join(crate::store::LOCK_FILE));
    Ok(n)
}

#[cfg(test)]
mod tests {
    #[test]
    fn remove_all_keeps_only_the_log_folder() {
        let d = crate::test_dir::TestDir::new("data-remove-all");
        std::fs::create_dir_all(d.join("logs")).unwrap();
        std::fs::write(d.join("logs").join("postbell.log"), "x").unwrap();
        std::fs::write(d.join("store.json"), "{}").unwrap();
        std::fs::write(d.join("store.v8.json"), "{}").unwrap();
        std::fs::create_dir_all(d.join("other").join("deep")).unwrap();
        assert_eq!(super::remove_all(&d).unwrap(), 3);
        let left: Vec<_> = std::fs::read_dir(&*d).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(left, ["logs"]);
        assert!(d.join("logs").join("postbell.log").is_file());
    }
    use super::*;
    use crate::test_dir::TestDir;
    use std::fs;

    #[test]
    fn only_a_bare_json_or_csv_name_is_suggested() {
        assert!(valid_name("postbell-veriler-2026-11-23.json"));
        assert!(valid_name("postbell-history-2026-12-19.csv"));
        for bad in ["veriler.txt", "veriler.csv.exe", "../veriler.json", "../a.csv", r"C:\veriler.json", "a/b.json", &format!("{}.json", "a".repeat(100))] {
            assert!(!valid_name(bad), "{bad}");
        }
    }

    #[test]
    fn a_written_file_reads_back() {
        let d = TestDir::new("data-test-round");
        let f = d.join("v.json");
        write(&f, "{\"version\":4,\"note\":\"Geçmiş\"}").unwrap();
        assert_eq!(read(&f).unwrap(), "{\"version\":4,\"note\":\"Geçmiş\"}");
    }

    #[test]
    fn an_oversized_or_binary_file_is_refused() {
        let d = TestDir::new("data-test-refuse");
        let big = d.join("big.json");
        fs::File::create(&big).unwrap().set_len(MAX_BYTES + 1).unwrap();
        assert_eq!(read(&big).unwrap_err().code, "DATA_TOO_LARGE");
        let bin = d.join("bin.json");
        fs::write(&bin, [0xff, 0xfe, 0x00]).unwrap();
        assert_eq!(read(&bin).unwrap_err().code, "DATA_READ");
        assert_eq!(read(&d.join("none.json")).unwrap_err().code, "DATA_READ");
    }

    #[test]
    fn keep_copies_the_store_and_skips_a_first_launch() {
        let d = TestDir::new("data-test-keep");
        keep(&d, 7).unwrap();
        assert!(!d.join("store.before-import-7.json").exists());
        fs::write(store::path(&d), "{\"version\":4}").unwrap();
        keep(&d, 8).unwrap();
        assert_eq!(fs::read_to_string(d.join("store.before-import-8.json")).unwrap(), "{\"version\":4}");
    }

    #[test]
    fn an_unreadable_store_is_kept_before_an_import_replaces_it() {
        let d = TestDir::new("data-test-keep-unreadable");
        fs::write(store::path(&d), "{corrupt").unwrap();
        keep(&d, 9).unwrap();
        assert_eq!(fs::read_to_string(d.join("store.before-import-9.json")).unwrap(), "{corrupt");
        let current = format!(r#"{{"version":{}}}"#, store::SUPPORTED_VERSION);
        store::save(&d, &current, Some(&store::rev("{corrupt"))).unwrap();
        assert_eq!(store::load(&d).unwrap(), Some(current));
    }
}
