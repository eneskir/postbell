//! `postbell-decision.json` in a package folder (`contracts/README.md`, «Decision file»): the scan reads it without
//! following a link, and `write` replaces it by a temp file and one rename, only while it is the file the scan saw.
use crate::packages::{self, Capped, Registry};
use crate::store::PortErr;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{self, ErrorKind, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub const FILE: &str = "postbell-decision.json";
const MAX_BYTES: u64 = 16 * 1024 * 1024;
/// The contract has a writer retry a failed rename for a few seconds: the pipeline may be reading the file.
const RENAME_RETRY: Duration = Duration::from_secs(3);

/// The decision file as the scan found it; mirrors `ScannedDecision` in `src/core/packages.ts`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "kebab-case")]
pub enum Scanned {
    None,
    Text { text: String },
    TooLarge,
    NotUtf8,
    Unreadable,
}

/// A file's size and modification time as the scan lists them; mirrors `FileStamp` in `src/core/packages.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Stamp {
    pub size: u64,
    #[serde(rename = "modifiedMs")]
    pub modified_ms: i64,
}

/// Mirrors `DecisionWrite` in `src/core/port.ts`. It names no file: only `FILE` is ever written.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Change {
    pub text: String,
    pub previous: Option<Stamp>,
    pub set_aside: bool,
}

/// A folder, symlink or junction at the name is unreadable: following a link would send the text of a file outside the
/// brand folder to the UI. `path` must be canonical (`packages::read_capped`).
/// Also returns the bytes read, which a folder's text limit counts whether they are text or not.
pub fn scan(path: &Path) -> (Scanned, u64) {
    match packages::read_capped(path, MAX_BYTES) {
        Capped::Missing => (Scanned::None, 0),
        Capped::Bytes(bytes) => {
            let read = bytes.len() as u64;
            (String::from_utf8(bytes).map_or(Scanned::NotUtf8, |text| Scanned::Text { text }), read)
        }
        Capped::TooLarge => (Scanned::TooLarge, 0),
        Capped::Unreadable => (Scanned::Unreadable, 0),
    }
}

/// Writes the decision file of the package at `dir` (as `packages::read` gives it) and returns its stamp, which the
/// next write passes as `previous`.
pub fn write(registry: &Registry, folder: &str, dir: &str, change: &Change) -> Result<Stamp, PortErr> {
    write_cut(registry, folder, dir, change, SystemTime::now(), Cut::Never)
}

/// Lets tests fail the rename after the temp file is written.
#[derive(Clone, Copy, PartialEq)]
enum Cut {
    Never,
    BeforeRename,
}

fn write_cut(registry: &Registry, folder: &str, dir: &str, change: &Change, now: SystemTime, cut: Cut) -> Result<Stamp, PortErr> {
    if change.text.len() as u64 > MAX_BYTES {
        return Err(PortErr::new("DECISION_WRITE", format!("text over {MAX_BYTES} bytes")));
    }
    let root = packages::package_root(registry, folder, dir)?;
    write_at(&root, dir, change, now, cut)
}

/// Writes into `root` as `package_root` checked it; a folder on its path may have been swapped for a link since.
fn write_at(root: &Path, dir: &str, change: &Change, now: SystemTime, cut: Cut) -> Result<Stamp, PortErr> {
    // Held until the write ends: from here on no folder on the path can be swapped for a link.
    let _pinned = pin(root)?;
    if !fs::symlink_metadata(root.join("manifest.json")).is_ok_and(|m| m.is_file()) {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", format!("no manifest.json: {dir}")));
    }
    let temp = root.join(temp_name());
    // `create_new` never opens what is already at the name, such as a link planted there.
    let file = fs::OpenOptions::new().write(true).create_new(true).open(&temp).map_err(failed)?;
    let done = made_in(&file, root).and_then(|()| fill(file, &temp, &change.text).map_err(failed)).and_then(|stamp| replace(root, &temp, change, now, cut).map(|()| stamp));
    if done.is_err() {
        let _ = fs::remove_file(&temp);
    }
    done
}

/// Opens the package folder without delete sharing, after `package_root` checked it by name. While the handle is open,
/// Windows refuses to rename or remove the folder and every folder above it, so a name checked here leads to the same
/// folder until the write ends.
#[cfg(windows)]
pub(crate) fn pin(root: &Path) -> Result<fs::File, PortErr> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows::Win32::Storage::FileSystem::{FILE_FLAG_BACKUP_SEMANTICS, FILE_LIST_DIRECTORY, FILE_SHARE_READ, FILE_SHARE_WRITE};
    let open = || fs::OpenOptions::new().access_mode(FILE_LIST_DIRECTORY.0).share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0).custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0).open(root);
    let folder = retried(open).map_err(failed)?;
    // The name may have been swapped between the check and the open.
    if packages::final_path(&folder).map_err(failed)? != root {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", format!("the package moved: {}", root.display())));
    }
    Ok(folder)
}

#[cfg(not(windows))]
pub(crate) fn pin(_: &Path) -> Result<fs::File, PortErr> {
    Err(PortErr::new("DECISION_WRITE", "unsupported"))
}

/// Refuses a file just made in the pinned folder `root` that is not there: the pin stops renames, but an empty folder can
/// still be turned into a junction. With the file in it the folder is no longer empty, so it stays what it is from here on.
pub(crate) fn made_in(file: &fs::File, root: &Path) -> Result<(), PortErr> {
    if packages::final_path(file).map_err(failed)?.parent() == Some(root) {
        Ok(())
    } else {
        Err(PortErr::new("FOLDER_NOT_REGISTERED", format!("the package moved: {}", root.display())))
    }
}

/// Opens the file `name` in the pinned folder `root` without delete sharing. While it is held the folder is never empty,
/// so it cannot be turned into a junction, and files listed and removed by name in it are the package's own.
#[cfg(windows)]
pub(crate) fn hold(root: &Path, name: &str) -> Result<fs::File, PortErr> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows::Win32::Storage::FileSystem::{FILE_SHARE_READ, FILE_SHARE_WRITE};
    let file = retried(|| fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0).open(root.join(name))).map_err(failed)?;
    made_in(&file, root)?;
    Ok(file)
}

#[cfg(not(windows))]
pub(crate) fn hold(_: &Path, _: &str) -> Result<fs::File, PortErr> {
    Err(PortErr::new("DECISION_WRITE", "unsupported"))
}

/// The stamp is read after the file is closed, when its time is the one a later scan lists.
fn fill(mut file: fs::File, temp: &Path, text: &str) -> io::Result<Stamp> {
    file.write_all(text.as_bytes())?;
    file.sync_all()?;
    drop(file);
    stamp_of(&fs::symlink_metadata(temp)?)
}

pub(crate) fn stamp_of(m: &fs::Metadata) -> io::Result<Stamp> {
    Ok(Stamp { size: m.len(), modified_ms: packages::ms_since_epoch(m.modified()?) })
}

/// One writer at a time in this process, so two writes from the same scan cannot both pass the check before either renames.
static WRITING: Mutex<()> = Mutex::new(());

/// Checks the file on disk after the slow temp write, right before the renames, so it has the least time to change unseen.
fn replace(root: &Path, temp: &Path, change: &Change, now: SystemTime, cut: Cut) -> Result<(), PortErr> {
    let _one = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let target = root.join(FILE);
    let on_disk = match fs::symlink_metadata(&target) {
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        Err(e) => return Err(failed(e)),
        Ok(m) if !m.is_file() => return Err(PortErr::new("DECISION_WRITE", format!("{FILE} is not a file"))),
        Ok(m) if m.permissions().readonly() => return Err(PortErr::new("DECISION_READ_ONLY", format!("{FILE} is read-only"))),
        Ok(m) => Some(stamp_of(&m).map_err(failed)?),
    };
    if on_disk != change.previous {
        return Err(PortErr::new("DECISION_CHANGED", format!("on disk {on_disk:?}, scanned {:?}", change.previous)));
    }
    let aside = match on_disk {
        Some(_) if change.set_aside => {
            let broken = root.join(broken_name(now));
            retried(|| rename_new(&target, &broken)).map_err(failed)?;
            Some(broken)
        }
        _ => None,
    };
    let renamed = if cut == Cut::BeforeRename { Err(io::Error::other("test: cut before the rename")) } else { retried(|| fs::rename(temp, &target)) };
    if let (Err(_), Some(broken)) = (&renamed, &aside) {
        let _ = rename_new(broken, &target);
    }
    renamed.map_err(failed)
}

pub(crate) fn retried<T>(mut attempt: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    let until = Instant::now() + RENAME_RETRY;
    let mut wait = Duration::from_millis(20);
    loop {
        match attempt() {
            Err(e) if busy(&e) && Instant::now() + wait < until => {
                std::thread::sleep(wait);
                wait = (wait * 2).min(Duration::from_millis(500));
            }
            other => return other,
        }
    }
}

/// Windows answers a rename over a file another program has open with access denied or a sharing violation; a read-only
/// file is refused before any rename.
fn busy(e: &io::Error) -> bool {
    e.kind() == ErrorKind::PermissionDenied || matches!(e.raw_os_error(), Some(32 | 33))
}

fn failed(e: io::Error) -> PortErr {
    let code = match e.kind() {
        ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => "DECISION_READ_ONLY",
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => "DECISION_DISK_FULL",
        _ => "DECISION_WRITE",
    };
    PortErr::new(code, e)
}

fn temp_name() -> String {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
    format!("postbell-decision-{}-{nanos:x}-{}.tmp", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed))
}

/// `postbell-decision-broken-<YYYYMMDDTHHMMSSZ>.json`, in UTC.
fn broken_name(now: SystemTime) -> String {
    let secs = packages::ms_since_epoch(now).div_euclid(1000);
    let (year, month, day) = civil(secs.div_euclid(86_400));
    let s = secs.rem_euclid(86_400);
    format!("postbell-decision-broken-{year:04}{month:02}{day:02}T{:02}{:02}{:02}Z.json", s / 3600, s / 60 % 60, s % 60)
}

/// Days since 1970-01-01 to a Gregorian date: Howard Hinnant's `civil_from_days`.
fn civil(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(month <= 2), month, day)
}

/// Unlike `fs::rename`, fails when anything is at `to`, also a link.
#[cfg(windows)]
pub(crate) fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};
    // SAFETY: both strings outlive the call.
    unsafe { MoveFileExW(&HSTRING::from(from.as_os_str()), &HSTRING::from(to.as_os_str()), MOVE_FILE_FLAGS::default()) }.map_err(|e| {
        // A Win32 error arrives as the HRESULT 0x8007xxxx; its low word is the code that gives the error kind.
        let hr = e.code().0 as u32;
        if hr >> 16 == 0x8007 {
            io::Error::from_raw_os_error((hr & 0xFFFF) as i32)
        } else {
            io::Error::other(e)
        }
    })
}

#[cfg(not(windows))]
pub(crate) fn rename_new(_: &Path, _: &Path) -> io::Result<()> {
    Err(ErrorKind::Unsupported.into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;
    use std::collections::BTreeMap;
    use std::path::PathBuf;
    use std::sync::{Arc, Barrier};

    const PKG: &str = "2026-12-06/package";

    /// A registered brand folder with one package, and an outside folder that also holds a manifest.
    fn brand(name: &str) -> (TestDir, Registry, String) {
        let d = TestDir::new(&format!("decision-{name}"));
        fs::create_dir_all(package(&d)).unwrap();
        fs::create_dir_all(d.join("outside")).unwrap();
        fs::write(package(&d).join("manifest.json"), "{}").unwrap();
        fs::write(d.join("outside").join("manifest.json"), "{}").unwrap();
        let folder = d.join("brand").to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![folder.clone()]);
        (d, r, folder)
    }

    fn package(d: &Path) -> PathBuf {
        d.join("brand").join("2026-12-06").join("package")
    }

    fn change(text: &str, previous: Option<Stamp>, set_aside: bool) -> Change {
        Change { text: text.into(), previous, set_aside }
    }

    /// The decision file's stamp in the scan's file list, and what the scan read.
    fn scanned(r: &Registry, folder: &str) -> (Option<Stamp>, Scanned) {
        let p = packages::read(r, folder).unwrap().into_iter().find(|p| p.dir == PKG).unwrap();
        let listed = p.files.iter().find(|f| f.path == FILE).map(|f| Stamp { size: f.size, modified_ms: f.modified_ms });
        (listed, p.decision)
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut v: Vec<String> = fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        v.sort();
        v
    }

    fn set_time(p: &Path, ms: i64) {
        fs::File::options().write(true).open(p).unwrap().set_modified(UNIX_EPOCH + Duration::from_millis(ms as u64)).unwrap();
    }

    /// A junction needs no admin rights, unlike a file symlink; both are name-surrogate links to `symlink_metadata`.
    #[cfg(windows)]
    fn junction(link: &Path, target: &Path) {
        let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(link).arg(target).output().unwrap();
        assert!(made.status.success(), "{made:?}");
    }

    #[test]
    fn a_write_creates_the_file_and_a_second_write_replaces_it() {
        let (d, r, folder) = brand("write");
        let first = write(&r, &folder, PKG, &change("first", None, false)).unwrap();
        assert_eq!(fs::read_to_string(package(&d).join(FILE)).unwrap(), "first");
        assert_eq!(scanned(&r, &folder), (Some(first), Scanned::Text { text: "first".into() }), "the scan lists the stamp the write returned");
        let second = write(&r, &folder, PKG, &change("second, ünlü", Some(first), false)).unwrap();
        assert_eq!(fs::read_to_string(package(&d).join(FILE)).unwrap(), "second, ünlü");
        assert_eq!(second.size, "second, ünlü".len() as u64);
        assert_eq!(scanned(&r, &folder).0, Some(second));
        assert_eq!(names(&package(&d)), ["manifest.json", FILE], "no temp file is left");
    }

    #[test]
    fn a_text_over_16_mib_is_refused() {
        let (d, r, folder) = brand("too-large");
        let text = "a".repeat(MAX_BYTES as usize + 1);
        assert_eq!(write(&r, &folder, PKG, &change(&text, None, false)).unwrap_err().code, "DECISION_WRITE");
        assert_eq!(names(&package(&d)), ["manifest.json"]);
        write(&r, &folder, PKG, &change(&text[1..], None, false)).unwrap();
        assert_eq!(fs::metadata(package(&d).join(FILE)).unwrap().len(), MAX_BYTES);
    }

    #[test]
    fn a_package_at_the_folder_itself_is_written_with_an_empty_dir() {
        let (d, _, _) = brand("root");
        let folder = package(&d).to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![folder.clone()]);
        write(&r, &folder, "", &change("x", None, false)).unwrap();
        assert_eq!(fs::read_to_string(package(&d).join(FILE)).unwrap(), "x");
    }

    #[test]
    fn refuses_a_write_outside_a_registered_package() {
        let (d, r, folder) = brand("refuse");
        fs::create_dir_all(d.join("brand").join("2026-12-06").join("hollow").join("manifest.json")).unwrap();
        let code = |r: &Registry, folder: &str, dir: &str| write(r, folder, dir, &change("x", None, false)).unwrap_err().code;
        assert_eq!(code(&Registry::default(), &folder, PKG), "FOLDER_NOT_REGISTERED");
        assert_eq!(code(&r, &d.to_string_lossy(), "brand/2026-12-06/package"), "FOLDER_NOT_REGISTERED");
        let absolute = package(&d).to_string_lossy().to_string();
        for bad in [absolute.as_str(), "..", "../outside", "2026-12-06/..", "2026-12-06/../2026-12-06/package", "./2026-12-06/package", "/2026-12-06/package", "C:2026-12-06", "2026-12-06//package", r"2026-12-06\..\..\outside"] {
            assert_eq!(code(&r, &folder, bad), "FOLDER_NOT_REGISTERED", "{bad}");
        }
        // A folder without a regular `manifest.json` is no package: the brand folder itself, a day folder, a manifest that is a folder.
        for bad in ["", "2026-12-06", "2026-12-06/hollow"] {
            assert_eq!(code(&r, &folder, bad), "FOLDER_NOT_REGISTERED", "{bad}");
        }
        // `dir` naming a file cannot aim the write at another name.
        for bad in ["2026-12-06/package/manifest.json", "2026-12-06/package/postbell-decision.json"] {
            assert_eq!(code(&r, &folder, bad), "FOLDER_MISSING", "{bad}");
        }
        assert_eq!(names(&package(&d)), ["manifest.json"]);
        assert_eq!(names(&d.join("outside")), ["manifest.json"]);
        assert_eq!(names(&d.join("brand")), ["2026-12-06"]);
    }

    #[test]
    #[cfg(windows)]
    fn a_junction_at_the_package_path_leading_outside_is_refused() {
        let (d, r, folder) = brand("junction");
        // A manifest in the brand folder too: a `dir` other than "" must not reach it through a link.
        fs::write(d.join("brand").join("manifest.json"), "{}").unwrap();
        let day = d.join("brand").join("2026-12-06");
        junction(&day.join("linked"), &d.join("outside"));
        junction(&day.join("brand"), &d.join("brand"));
        for dir in ["2026-12-06/linked", "2026-12-06/brand"] {
            assert_eq!(write(&r, &folder, dir, &change("x", None, false)).unwrap_err().code, "FOLDER_NOT_REGISTERED", "{dir}");
        }
        assert_eq!(names(&d.join("outside")), ["manifest.json"]);
        assert_eq!(names(&d.join("brand")), ["2026-12-06", "manifest.json"]);
    }

    /// An empty folder can become a junction while it is pinned, so the file made in it is looked at before it is filled.
    #[test]
    #[cfg(windows)]
    fn a_file_made_through_a_redirected_folder_is_refused() {
        let (d, _, _) = brand("made-in");
        let root = fs::canonicalize(&*d).unwrap();
        let (a, b) = (root.join("a"), root.join("b"));
        fs::create_dir_all(&b).unwrap();
        junction(&a, &b);
        let through = fs::File::create(a.join("x")).unwrap();
        assert_eq!(made_in(&through, &a).unwrap_err().code, "FOLDER_NOT_REGISTERED");
        assert!(made_in(&through, &b).is_ok());
        drop(through);
        assert_eq!(hold(&a, "x").unwrap_err().code, "FOLDER_NOT_REGISTERED");
        let held = hold(&b, "x").unwrap();
        assert!(fs::remove_file(b.join("x")).is_err(), "a held file keeps its folder from being emptied");
        drop(held);
        fs::remove_file(b.join("x")).unwrap();
        fs::remove_dir(&a).unwrap();
    }

    /// The package folder was swapped for a junction to an outside folder after `package_root` checked it.
    #[test]
    #[cfg(windows)]
    fn a_package_swapped_for_a_junction_after_the_check_gets_no_file() {
        let (d, r, folder) = brand("swapped");
        let root = packages::package_root(&r, &folder, PKG).unwrap();
        let real = root.with_file_name("package-real");
        fs::rename(&root, &real).unwrap();
        junction(&root, &d.join("outside"));
        let got = write_at(&root, PKG, &change("x", None, false), SystemTime::now(), Cut::Never);
        assert_eq!(got.unwrap_err().code, "FOLDER_NOT_REGISTERED");
        assert_eq!(names(&d.join("outside")), ["manifest.json"]);
        assert_eq!(names(&real), ["manifest.json"]);
    }

    /// While a write holds the package folder, neither it nor a folder above it can be renamed, so no name on its path
    /// can be swapped for a link.
    #[test]
    #[cfg(windows)]
    fn a_pinned_package_and_the_folders_above_it_cannot_be_renamed() {
        let (d, r, folder) = brand("pinned");
        let root = packages::package_root(&r, &folder, PKG).unwrap();
        let held = pin(&root).unwrap();
        for p in [root.clone(), d.join("brand").join("2026-12-06"), d.join("brand")] {
            assert!(fs::rename(&p, p.with_file_name("moved")).is_err(), "{}", p.display());
        }
        drop(held);
        fs::rename(&root, root.with_file_name("moved")).unwrap();
    }

    #[test]
    fn a_folder_or_a_junction_at_the_decision_name_is_refused_and_not_read() {
        let (d, r, folder) = brand("name");
        let at_name = package(&d).join(FILE);
        fs::create_dir(&at_name).unwrap();
        assert_eq!(write(&r, &folder, PKG, &change("x", None, false)).unwrap_err().code, "DECISION_WRITE");
        assert!(at_name.is_dir());
        assert_eq!(names(&package(&d)), ["manifest.json", FILE]);
        assert_eq!(scanned(&r, &folder), (None, Scanned::Unreadable));
        #[cfg(windows)]
        {
            fs::remove_dir(&at_name).unwrap();
            fs::write(d.join("outside").join(FILE), "outside").unwrap();
            junction(&at_name, &d.join("outside"));
            assert_eq!(write(&r, &folder, PKG, &change("x", None, true)).unwrap_err().code, "DECISION_WRITE");
            assert_eq!(scanned(&r, &folder), (None, Scanned::Unreadable));
            assert_eq!(names(&package(&d)), ["manifest.json", FILE]);
            assert_eq!(names(&d.join("outside")), ["manifest.json", FILE]);
            assert_eq!(fs::read_to_string(d.join("outside").join(FILE)).unwrap(), "outside");
        }
    }

    #[test]
    fn a_read_only_decision_file_is_refused() {
        let (d, r, folder) = brand("read-only");
        let file = package(&d).join(FILE);
        fs::write(&file, "old").unwrap();
        let writable = fs::metadata(&file).unwrap().permissions();
        let mut read_only = writable.clone();
        read_only.set_readonly(true);
        fs::set_permissions(&file, read_only).unwrap();
        let listed = scanned(&r, &folder).0;
        let got = [false, true].map(|set_aside| write(&r, &folder, PKG, &change("new", listed, set_aside)).map_err(|e| e.code));
        fs::set_permissions(&file, writable).unwrap();
        assert_eq!(got, [Err("DECISION_READ_ONLY"), Err("DECISION_READ_ONLY")]);
        assert_eq!(fs::read_to_string(&file).unwrap(), "old");
        assert_eq!(names(&package(&d)), ["manifest.json", FILE]);
    }

    /// Windows allows this deny entry on one's own folder without admin rights; a read-only volume needs admin rights to make.
    #[test]
    #[cfg(windows)]
    fn a_folder_that_refuses_new_files_is_read_only() {
        let (d, r, folder) = brand("acl");
        let icacls = |args: &[&str]| {
            let out = std::process::Command::new("icacls").arg(package(&d)).args(args).output().unwrap();
            assert!(out.status.success(), "{out:?}");
        };
        icacls(&["/deny", "*S-1-1-0:(WD,AD)"]);
        let got = write(&r, &folder, PKG, &change("x", None, false));
        icacls(&["/remove:d", "*S-1-1-0"]);
        assert_eq!(got.unwrap_err().code, "DECISION_READ_ONLY");
        assert_eq!(names(&package(&d)), ["manifest.json"]);
    }

    #[test]
    #[cfg(windows)]
    fn io_errors_map_to_port_codes() {
        let code = |raw: i32| failed(io::Error::from_raw_os_error(raw)).code;
        // ERROR_ACCESS_DENIED, ERROR_WRITE_PROTECT (a read-only volume), ERROR_DISK_FULL, ERROR_HANDLE_DISK_FULL,
        // ERROR_DISK_QUOTA_EXCEEDED, ERROR_ALREADY_EXISTS, ERROR_SHARING_VIOLATION.
        assert_eq!([5, 19, 112, 39, 1295, 183, 32].map(code), ["DECISION_READ_ONLY", "DECISION_READ_ONLY", "DECISION_DISK_FULL", "DECISION_DISK_FULL", "DECISION_DISK_FULL", "DECISION_WRITE", "DECISION_WRITE"]);
    }

    #[test]
    fn a_decision_file_changed_since_the_scan_is_never_replaced() {
        let (d, r, folder) = brand("changed");
        let file = package(&d).join(FILE);
        let refused = |previous: Option<Stamp>, what: &str| {
            let got = write(&r, &folder, PKG, &change("mine", previous, false));
            assert_eq!(got.map_err(|e| e.code), Err("DECISION_CHANGED"), "{what}");
            assert!(!names(&package(&d)).iter().any(|n| n.ends_with(".tmp")), "{what}: no temp file is left");
        };
        fs::write(&file, "theirs").unwrap();
        refused(None, "appeared");
        assert_eq!(fs::read_to_string(&file).unwrap(), "theirs");
        let seen = scanned(&r, &folder).0.unwrap();
        fs::write(&file, "theirs, longer").unwrap();
        set_time(&file, seen.modified_ms);
        refused(Some(seen), "other size, same time");
        fs::write(&file, "theirs").unwrap();
        set_time(&file, seen.modified_ms + 1);
        refused(Some(seen), "same size, other time");
        assert_eq!(fs::read_to_string(&file).unwrap(), "theirs");
        fs::remove_file(&file).unwrap();
        refused(Some(seen), "vanished");
        assert!(!file.exists());
        fs::write(&file, "theirs").unwrap();
        set_time(&file, seen.modified_ms);
        write(&r, &folder, PKG, &change("mine", Some(seen), false)).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "mine");
    }

    #[test]
    fn concurrent_writes_from_one_scan_let_exactly_one_through() {
        let (d, r, folder) = brand("race");
        let n = 8;
        let start = Arc::new(Barrier::new(n));
        let writers: Vec<_> = (0..n)
            .map(|i| {
                let (r, folder, start) = (r.clone(), folder.clone(), start.clone());
                std::thread::spawn(move || {
                    start.wait();
                    write(&r, &folder, PKG, &change(&format!("writer {i}"), None, false)).map_err(|e| e.code)
                })
            })
            .collect();
        let results: Vec<_> = writers.into_iter().map(|w| w.join().unwrap()).collect();
        assert_eq!(results.iter().filter(|r| r.is_ok()).count(), 1, "{results:?}");
        assert!(results.iter().all(|r| matches!(r, Ok(_) | Err("DECISION_CHANGED"))), "{results:?}");
        assert_eq!(names(&package(&d)), ["manifest.json", FILE]);
    }

    #[test]
    fn set_aside_keeps_the_old_bytes_under_the_broken_name_and_never_replaces_one() {
        let (d, r, folder) = brand("aside");
        let file = package(&d).join(FILE);
        let kept = package(&d).join("postbell-decision-broken-20261206T101500Z.json");
        let now = UNIX_EPOCH + Duration::from_millis(1_796_552_100_999);
        let first: &[u8] = &[b'{', 0xFF, b'}'];
        fs::write(&file, first).unwrap();
        let (seen, read) = scanned(&r, &folder);
        assert_eq!(read, Scanned::NotUtf8);
        write_cut(&r, &folder, PKG, &change("fresh", seen, true), now, Cut::Never).unwrap();
        assert_eq!(fs::read(&kept).unwrap(), first);
        assert_eq!(fs::read_to_string(&file).unwrap(), "fresh");

        let second: &[u8] = &[0xFE];
        fs::write(&file, second).unwrap();
        let seen = scanned(&r, &folder).0;
        let got = write_cut(&r, &folder, PKG, &change("again", seen, true), now, Cut::Never);
        assert_eq!(got.map_err(|e| e.code), Err("DECISION_WRITE"), "the broken name is taken");
        assert_eq!(fs::read(&kept).unwrap(), first);
        assert_eq!(fs::read(&file).unwrap(), second);
        assert_eq!(names(&package(&d)), ["manifest.json", "postbell-decision-broken-20261206T101500Z.json", FILE]);
    }

    #[test]
    fn set_aside_with_no_file_on_disk_only_writes() {
        let (d, r, folder) = brand("aside-none");
        write(&r, &folder, PKG, &change("fresh", None, true)).unwrap();
        assert_eq!(names(&package(&d)), ["manifest.json", FILE]);
    }

    #[test]
    fn a_write_cut_before_the_rename_leaves_the_old_file_and_no_temp_file() {
        let (d, r, folder) = brand("cut");
        let file = package(&d).join(FILE);
        let old: &[u8] = &[b'{', 0xFF];
        fs::write(&file, old).unwrap();
        let seen = scanned(&r, &folder).0;
        for set_aside in [false, true] {
            let got = write_cut(&r, &folder, PKG, &change("new", seen, set_aside), SystemTime::now(), Cut::BeforeRename);
            assert_eq!(got.map_err(|e| e.code), Err("DECISION_WRITE"));
            assert_eq!(fs::read(&file).unwrap(), old, "set aside: {set_aside}");
            assert_eq!(names(&package(&d)), ["manifest.json", FILE], "set aside: {set_aside}");
        }
        assert_eq!(scanned(&r, &folder).0, seen, "the old file keeps its size and time, so the next write can still pass");
    }

    #[test]
    #[cfg(windows)]
    fn a_rename_blocked_by_a_reader_is_retried() {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ: u32 = 1;
        let (d, r, folder) = brand("busy");
        let file = package(&d).join(FILE);
        fs::write(&file, "old").unwrap();
        let seen = scanned(&r, &folder).0;
        let reader = fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ).open(&file).unwrap();
        let probe = package(&d).join("probe");
        fs::write(&probe, "probe").unwrap();
        assert!(fs::rename(&probe, &file).is_err(), "a reader without delete sharing blocks the rename");
        fs::remove_file(&probe).unwrap();
        let release = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(300));
            drop(reader);
        });
        let got = write(&r, &folder, PKG, &change("new", seen, false));
        release.join().unwrap();
        got.unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "new");
    }

    #[test]
    fn the_broken_name_is_the_utc_second() {
        // Expected values from Python's `datetime.fromtimestamp(ms // 1000, tz=timezone.utc)`.
        let name = |ms: i64| broken_name(UNIX_EPOCH + Duration::from_millis(ms as u64));
        assert_eq!(name(0), "postbell-decision-broken-19700101T000000Z.json");
        assert_eq!(name(951_825_600_000), "postbell-decision-broken-20000229T120000Z.json");
        assert_eq!(name(1_709_251_199_999), "postbell-decision-broken-20240229T235959Z.json");
        assert_eq!(name(1_709_251_200_000), "postbell-decision-broken-20240301T000000Z.json");
        assert_eq!(name(4_107_542_400_000), "postbell-decision-broken-21000301T000000Z.json");
        assert_eq!(name(1_798_761_599_000), "postbell-decision-broken-20261231T235959Z.json");
        assert_eq!(broken_name(UNIX_EPOCH - Duration::from_millis(1)), "postbell-decision-broken-19691231T235959Z.json");
    }

    #[test]
    fn the_scan_reads_each_kind_of_decision_file() {
        let d = TestDir::new("decision-scan");
        let at = |dir: &str| d.join("brand").join(dir);
        for dir in ["none", "text", "not-utf8", "too-large", "at-limit", "folder", "locked", "junction"] {
            fs::create_dir_all(at(dir)).unwrap();
            fs::write(at(dir).join("manifest.json"), "{}").unwrap();
        }
        fs::create_dir_all(d.join("outside")).unwrap();
        fs::write(d.join("outside").join(FILE), "outside").unwrap();
        fs::write(at("text").join(FILE), "{\"ünlü\": 1}").unwrap();
        fs::write(at("not-utf8").join(FILE), [b'{', 0xC3, b'}']).unwrap();
        fs::File::create(at("too-large").join(FILE)).unwrap().set_len(MAX_BYTES + 1).unwrap();
        fs::write(at("at-limit").join(FILE), " ".repeat(MAX_BYTES as usize)).unwrap();
        fs::create_dir(at("folder").join(FILE)).unwrap();
        fs::write(at("locked").join(FILE), "{}").unwrap();
        #[cfg(windows)]
        let lock = {
            use std::os::windows::fs::OpenOptionsExt;
            junction(&at("junction").join(FILE), &d.join("outside"));
            fs::OpenOptions::new().read(true).share_mode(0).open(at("locked").join(FILE)).unwrap()
        };
        let folder = d.join("brand").to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![folder.clone()]);
        let got: BTreeMap<String, (bool, Scanned)> =
            packages::read(&r, &folder).unwrap().into_iter().map(|p| (p.dir, (p.files.iter().any(|f| f.path == FILE), p.decision))).collect();
        #[cfg(windows)]
        drop(lock);
        let text = |s: &str| Scanned::Text { text: s.into() };
        assert_eq!(got["none"], (false, Scanned::None));
        assert_eq!(got["text"], (true, text("{\"ünlü\": 1}")));
        assert_eq!(got["not-utf8"], (true, Scanned::NotUtf8));
        assert_eq!(got["too-large"], (true, Scanned::TooLarge));
        assert!(matches!(&got["at-limit"], (true, Scanned::Text { text }) if text.len() as u64 == MAX_BYTES));
        assert_eq!(got["folder"], (false, Scanned::Unreadable));
        #[cfg(windows)]
        {
            assert_eq!(got["locked"], (true, Scanned::Unreadable));
            assert_eq!(got["junction"], (false, Scanned::Unreadable));
        }
    }

    #[test]
    fn decisions_stamps_and_changes_match_the_contract() {
        // Must match `src/core/packages.test.ts`.
        let json = |s: Scanned| serde_json::to_value(s).unwrap();
        assert_eq!(json(Scanned::None), serde_json::json!({ "kind": "none" }));
        assert_eq!(json(Scanned::Text { text: "{}".into() }), serde_json::json!({ "kind": "text", "text": "{}" }));
        assert_eq!(json(Scanned::TooLarge), serde_json::json!({ "kind": "too-large" }));
        assert_eq!(json(Scanned::NotUtf8), serde_json::json!({ "kind": "not-utf8" }));
        assert_eq!(json(Scanned::Unreadable), serde_json::json!({ "kind": "unreadable" }));
        assert_eq!(serde_json::to_value(Stamp { size: 3, modified_ms: -1501 }).unwrap(), serde_json::json!({ "size": 3, "modifiedMs": -1501 }));
        let parsed = |v: serde_json::Value| serde_json::from_value::<Change>(v).map(|c| (c.text, c.previous, c.set_aside));
        let stamp = Stamp { size: 3, modified_ms: 5 };
        let with = serde_json::json!({ "text": "t", "previous": { "size": 3, "modifiedMs": 5 }, "setAside": true });
        assert_eq!(parsed(with).unwrap(), ("t".into(), Some(stamp), true));
        assert_eq!(parsed(serde_json::json!({ "text": "t", "previous": null, "setAside": false })).unwrap(), ("t".into(), None, false));
        assert!(parsed(serde_json::json!({ "text": "t", "previous": null, "setAside": false, "name": "other.json" })).is_err(), "no file name is taken");
    }
}
