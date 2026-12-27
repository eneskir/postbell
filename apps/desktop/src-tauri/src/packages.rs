use crate::decision;
use crate::mcp_pages;
use crate::store::PortErr;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{self, ErrorKind, Read};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Bounded so that a whole drive picked by mistake stays cheap to scan.
/// How far below a brand's folder a package is found.
pub(crate) const FIND_DEPTH: usize = 3;
const LIST_DEPTH: usize = 3;
/// Far above any manifest the schema allows; a larger one is treated as unreadable.
pub(crate) const MAX_MANIFEST: u64 = 1024 * 1024;
/// Far above a real brand folder; more makes the folder an error instead of a long freeze.
pub(crate) const MAX_PACKAGES: usize = 5_000;
const MAX_FILES: usize = 10_000;
/// Manifest, pages and decision text and listed file paths of one folder together, as long as they are in the JSON reply: a
/// decision file may be 16 MiB, so without this a few thousand packages would make one reply of gigabytes. A manifest or
/// decision file that is not text counts by its bytes, as it is read too. Far above a real brand folder; more makes the
/// folder an error.
pub(crate) const MAX_TEXT: u64 = 64 * 1024 * 1024;
/// Files listed in one folder together: the per-package cap alone allows 50 million entries in one reply. Far above a
/// real brand folder; more makes the folder an error.
const MAX_FOLDER_FILES: usize = 100_000;
const HASH_BUFFER: usize = 1024 * 1024;
/// Links followed for one path at most, as many as Windows itself follows; links that lead to each other never end.
const MAX_LINKS: usize = 63;
/// Bytes hashed for one package at most: every brand waits for the hashes, and a package's author can list a file of
/// terabytes that takes no disk space. Far above what the platforms accept; more leaves the package unchecked.
const MAX_HASHED: u64 = 8 * 1024 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PackageDir {
    pub dir: String,
    pub manifest: Option<String>,
    pub files: Vec<PackageFile>,
    pub decision: decision::Scanned,
    /// The text of `postbell-pages.json`; `None` when there is none or it cannot be read.
    pub pages: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PackageFile {
    pub path: String,
    pub size: u64,
    #[serde(rename = "modifiedMs")]
    pub modified_ms: i64,
}

/// One requested file; mirrors `HashedFile` in `src/core/fingerprint.ts`. Size and time are read before the bytes,
/// so a file written during hashing never pairs new size and time with old content.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Hashed {
    File {
        path: String,
        sha256: String,
        size: u64,
        #[serde(rename = "modifiedMs")]
        modified_ms: i64,
    },
    Failed {
        path: String,
        failure: Failure,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Failure {
    Missing,
    NotFile,
    /// Only from `hash_up_to`.
    TooLarge,
}

/// An absolute path on a drive letter. Network (UNC, WebDAV) and device paths are never opened: a brand folder written in
/// an imported data file, or a file an AI app names, cannot make Postbell connect to another computer with the user's
/// Windows sign-in. Network-share brand folders are not supported.
#[cfg(windows)]
pub fn is_local(p: &Path) -> bool {
    use std::path::{Component, Prefix};
    p.is_absolute() && matches!(p.components().next(), Some(Component::Prefix(x)) if matches!(x.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
}

#[cfg(not(windows))]
pub fn is_local(p: &Path) -> bool {
    p.is_absolute()
}

/// Whether `path` and every link on the way to it lead to a drive of this computer (`is_local`), told by reading the
/// links, never by following one: opening a link to a network share would already connect to that computer. A name that
/// Windows rewrites (`rewritten`) hides the link it stands for, so a path with one is refused.
pub(crate) fn stays_local(path: &Path) -> bool {
    let mut path = without_parents(path);
    let mut moved = false;
    for _ in 0..MAX_LINKS {
        if !is_local(&path) && !on_volume(&path) {
            return false;
        }
        let mut at = PathBuf::new();
        let mut parts = path.components();
        path = loop {
            match parts.next() {
                None => return true,
                Some(part) => {
                    at.push(part);
                    if matches!(part, Component::Normal(name) if name.to_str().is_none_or(rewritten)) {
                        return false;
                    }
                    let link = fs::read_link(&at);
                    // A link whose permissions keep it from being read would still be followed.
                    if link.as_ref().is_err_and(|e| e.kind() == ErrorKind::PermissionDenied) && !fs::symlink_metadata(&at).is_ok_and(|m| !m.is_symlink()) {
                        return false;
                    }
                    if let (Component::Normal(_), Ok(target)) = (part, link) {
                        // Past a junction, Windows counts a link's `..` from the path as named, which this walk has replaced.
                        if moved && !target.is_absolute() && (target.has_root() || target.components().any(|c| c == Component::ParentDir)) {
                            return false;
                        }
                        moved |= target.is_absolute();
                        at.pop();
                        break without_parents(&at.join(target).join(parts.as_path()));
                    }
                }
            }
        };
    }
    false
}

/// `path` with each `..` taken out together with the name before it. Windows does so before it follows any link, in a path
/// it is given and in a link's own target, so `link\..\a` is `a` beside the link, not beside what the link leads to.
fn without_parents(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        if part == Component::ParentDir {
            out.pop();
        } else {
            out.push(part);
        }
    }
    out
}

/// A drive mounted in a folder: its link names the volume, not a drive letter.
#[cfg(windows)]
fn on_volume(p: &Path) -> bool {
    use std::path::Prefix;
    matches!(p.components().next(), Some(Component::Prefix(x)) if matches!(x.kind(), Prefix::Verbatim(v) if v.to_string_lossy().starts_with("Volume{")))
}

#[cfg(not(windows))]
fn on_volume(_: &Path) -> bool {
    false
}

/// Refuses a brand folder that is not on a drive of this computer (`stays_local`), before anything opens it. Asked on
/// every call: a folder may have become a link to a network share since it was registered.
pub(crate) fn local_folder(folder: &str) -> Result<(), PortErr> {
    if stays_local(Path::new(folder)) {
        Ok(())
    } else {
        Err(PortErr::new("FOLDER_READ", format!("not a folder on this computer: {folder}")))
    }
}

/// The real place of a registered folder; `None` for one that is missing or leads to another computer.
fn resolved(folder: &str) -> Option<PathBuf> {
    local_folder(folder).ok().and_then(|()| fs::canonicalize(folder).ok())
}

#[derive(Default, Clone)]
pub struct Registry {
    folders: Vec<(String, Option<PathBuf>)>,
}

impl Registry {
    pub fn set(&mut self, folders: Vec<String>) {
        self.folders = folders.into_iter().filter(|f| is_local(Path::new(f))).map(|f| (f.clone(), resolved(&f))).collect();
    }

    fn allows(&self, folder: &str, canonical: Option<&Path>) -> bool {
        self.folders.iter().any(|(raw, c)| raw == folder || (c.is_some() && c.as_deref() == canonical))
    }

    /// `canonical` must be canonicalized; the folders are resolved again on every call, so a drive attached after launch works.
    pub fn contains(&self, canonical: &Path) -> bool {
        self.folders.iter().filter_map(|(raw, _)| resolved(raw)).any(|f| canonical != f && canonical.starts_with(&f))
    }

    /// Whether `path`, named below a registered folder, goes through a link there (`through_link`) or has a name that
    /// cannot be checked for one (`plain_relative`).
    pub fn linked(&self, path: &Path) -> bool {
        self.folders.iter().any(|(raw, _)| path.strip_prefix(raw).is_ok_and(|rel| !rel.to_str().is_some_and(plain_relative) || through_link(Path::new(raw), rel)))
    }
}

pub fn read(registry: &Registry, folder: &str) -> Result<Vec<PackageDir>, PortErr> {
    local_folder(folder)?;
    let canonical = fs::canonicalize(folder).ok();
    if !registry.allows(folder, canonical.as_deref()) {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", folder));
    }
    let root = match canonical {
        Some(c) if c.is_dir() => c,
        Some(_) => return Err(PortErr::new("FOLDER_MISSING", format!("not a folder: {folder}"))),
        None => {
            return Err(match fs::metadata(folder) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => PortErr::new("FOLDER_MISSING", format!("folder missing: {folder}")),
                Err(e) => PortErr::new("FOLDER_READ", e),
                Ok(_) => PortErr::new("FOLDER_READ", format!("path did not resolve: {folder}")),
            })
        }
    };
    let mut out = Vec::new();
    let mut files_left = MAX_FOLDER_FILES;
    find(&root, &root, 0, &mut out, &mut 0, &mut files_left).map_err(|e| PortErr::new("FOLDER_READ", e))?;
    out.sort_by(|a, b| a.dir.cmp(&b.dir));
    Ok(out)
}

/// Where an open file or folder really is, after every link on the way, in the form `fs::canonicalize` gives. A check on
/// it holds for what is then read or written through the handle; a check on a path name holds only until the name changes.
#[cfg(windows)]
pub(crate) fn final_path(file: &fs::File) -> io::Result<PathBuf> {
    use std::os::windows::{ffi::OsStringExt, io::AsRawHandle};
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{GetFinalPathNameByHandleW, FILE_NAME_NORMALIZED};
    let mut buf = vec![0u16; 512];
    loop {
        // SAFETY: the handle stays open for the call, and the slice carries its own length.
        let n = unsafe { GetFinalPathNameByHandleW(HANDLE(file.as_raw_handle()), &mut buf, FILE_NAME_NORMALIZED) } as usize;
        match n {
            0 => return Err(io::Error::last_os_error()),
            n if n < buf.len() => return Ok(PathBuf::from(std::ffi::OsString::from_wide(&buf[..n]))),
            n => buf.resize(n, 0),
        }
    }
}

#[cfg(not(windows))]
pub(crate) fn final_path(_: &fs::File) -> io::Result<PathBuf> {
    Err(ErrorKind::Unsupported.into())
}

/// A file the scan reads: missing, its bytes, or why it has none.
pub(crate) enum Capped {
    Missing,
    Bytes(Vec<u8>),
    TooLarge,
    Unreadable,
}

/// Reads at most `max` bytes of the file at the canonical `path`, never through a link at its name, and only from the folder
/// the path names: a folder swapped for a link after the listing would otherwise send another folder's file to the UI.
pub(crate) fn read_capped(path: &Path, max: u64) -> Capped {
    let size = match fs::symlink_metadata(path) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Capped::Missing,
        Ok(m) if m.is_file() => m.len(),
        _ => return Capped::Unreadable,
    };
    if size > max {
        return Capped::TooLarge;
    }
    let Ok(file) = fs::File::open(path) else { return Capped::Unreadable };
    if final_path(&file).ok().as_deref().and_then(Path::parent) != path.parent() {
        return Capped::Unreadable;
    }
    // The file may have grown since; never read more than one byte past the limit.
    let mut bytes = Vec::with_capacity(size as usize + 1);
    if file.take(max + 1).read_to_end(&mut bytes).is_err() {
        return Capped::Unreadable;
    }
    if bytes.len() as u64 > max {
        return Capped::TooLarge;
    }
    Capped::Bytes(bytes)
}

/// Milliseconds since 1970-01-01 UTC, rounded down: a time before 1970 is negative.
pub(crate) fn ms_since_epoch(t: SystemTime) -> i64 {
    match t.duration_since(UNIX_EPOCH) {
        Ok(after) => i64::try_from(after.as_millis()).unwrap_or(i64::MAX),
        Err(e) => -i64::try_from(e.duration().as_nanos().div_ceil(1_000_000)).unwrap_or(i64::MAX),
    }
}

/// Whether Windows opens `name`, in a path without the `\\?\` prefix, as something else, so that one file would be checked
/// and another opened: it drops the periods and spaces at the end, and takes what follows a colon for a stream and a
/// reserved name for a device. Which names are reserved depends on its version (`nul` always, `aux.png` before Windows 11),
/// so Windows is asked; that reads no disk.
pub(crate) fn rewritten(name: &str) -> bool {
    let at = Path::new(r"C:\").join(name);
    name.ends_with(['.', ' ']) || name.contains(':') || (cfg!(windows) && !std::path::absolute(&at).is_ok_and(|p| p.as_os_str() == at.as_os_str()))
}

/// Only plain names between separators: no root, drive, empty part, `.` or `..`, and none that Windows rewrites.
pub(crate) fn plain_relative(p: &str) -> bool {
    p.split(['/', '\\']).all(|part| !part.is_empty() && !rewritten(part))
        && Path::new(p).components().all(|c| matches!(c, Component::Normal(_)))
}

/// Whether a symbolic link or junction stands at `rel` below `base` or on the way to it. Asked before a path is resolved:
/// resolving follows a link, and one to a network share would connect to that computer with the user's Windows sign-in.
pub(crate) fn through_link(base: &Path, rel: &Path) -> bool {
    let mut at = base.to_path_buf();
    rel.components().any(|part| {
        at.push(part);
        fs::symlink_metadata(&at).is_ok_and(|m| m.file_type().is_symlink())
    })
}

/// The bytes `s` takes between its quotes in the JSON reply: a control character becomes up to six.
fn json_len(s: &str) -> u64 {
    s.bytes().map(|b| if b < 0x20 { 6 } else if matches!(b, b'"' | b'\\') { 2 } else { 1 }).sum()
}

/// Hashes files of the package at `dir` (as `read` gives it; empty for a package at the folder itself). Every path is
/// checked before the disk is touched; one that leads outside the package, also through a link, refuses the whole call.
pub fn hash(registry: &Registry, folder: &str, dir: &str, paths: &[String]) -> Result<Vec<Hashed>, PortErr> {
    hash_in_all(registry, folder, dir, paths, MAX_HASHED)
}

/// As `hash`; more than `left` bytes in all fails the whole call, so the package shows as one that could not be checked.
fn hash_in_all(registry: &Registry, folder: &str, dir: &str, paths: &[String], mut left: u64) -> Result<Vec<Hashed>, PortErr> {
    let max = left;
    let root = hash_root(registry, folder, dir, paths)?;
    let mut buffer = vec![0; HASH_BUFFER];
    let mut out = Vec::with_capacity(paths.len());
    for p in paths {
        let hashed = hash_one(&root, p, &mut buffer, left)?;
        match &hashed {
            Hashed::File { size, .. } => left = left.saturating_sub(*size),
            Hashed::Failed { failure: Failure::TooLarge, .. } => return Err(PortErr::new("FOLDER_READ", format!("{p}: more than {max} bytes to check in the package"))),
            Hashed::Failed { .. } => {}
        }
        out.push(hashed);
    }
    Ok(out)
}

fn hash_root(registry: &Registry, folder: &str, dir: &str, paths: &[String]) -> Result<PathBuf, PortErr> {
    if let Some(p) = paths.iter().find(|p| !plain_relative(p)) {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", p));
    }
    package_root(registry, folder, dir)
}

/// As `hash`, but a file larger than `max` bytes fails as `TooLarge` and is never read past them.
pub(crate) fn hash_up_to(registry: &Registry, folder: &str, dir: &str, paths: &[String], max: u64) -> Result<Vec<Hashed>, PortErr> {
    let root = hash_root(registry, folder, dir, paths)?;
    let mut buffer = vec![0; HASH_BUFFER];
    paths.iter().map(|p| hash_one(&root, p, &mut buffer, max)).collect()
}

/// The canonical folder of the package at `dir` in the registered `folder`: strictly inside it, or the folder itself for an
/// empty `dir`, also after following links.
pub(crate) fn package_root(registry: &Registry, folder: &str, dir: &str) -> Result<PathBuf, PortErr> {
    let refused = |what: &str| PortErr::new("FOLDER_NOT_REGISTERED", what);
    if !(dir.is_empty() || plain_relative(dir)) {
        return Err(refused(dir));
    }
    local_folder(folder)?;
    let canonical = fs::canonicalize(folder).ok();
    if !registry.allows(folder, canonical.as_deref()) {
        return Err(refused(folder));
    }
    let base = canonical.ok_or_else(|| PortErr::new("FOLDER_MISSING", format!("folder missing: {folder}")))?;
    if through_link(&base, Path::new(dir)) {
        return Err(refused(dir));
    }
    let root = match fs::canonicalize(base.join(dir)) {
        Ok(r) => r,
        Err(e) if e.kind() == ErrorKind::NotFound => return Err(PortErr::new("FOLDER_MISSING", format!("package missing: {dir}"))),
        Err(e) => return Err(PortErr::new("FOLDER_READ", e)),
    };
    if !root.starts_with(&base) || (root == base) != dir.is_empty() {
        return Err(refused(dir));
    }
    if !root.is_dir() {
        return Err(PortErr::new("FOLDER_MISSING", format!("not a folder: {dir}")));
    }
    Ok(root)
}

fn hash_one(root: &Path, path: &str, buffer: &mut [u8], max: u64) -> Result<Hashed, PortErr> {
    if through_link(root, Path::new(path)) {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", path));
    }
    let real = match fs::canonicalize(root.join(path)) {
        Ok(r) => r,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Hashed::Failed { path: path.to_string(), failure: Failure::Missing }),
        Err(e) => return Err(PortErr::new("FOLDER_READ", format!("{path}: {e}"))),
    };
    if !real.starts_with(root) {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", path));
    }
    hash_at(&real, path, buffer, max)
}

/// Hashes the file at `real` as `hash_one` checked it; a folder on its path may have been swapped for a link since.
fn hash_at(real: &Path, path: &str, buffer: &mut [u8], max: u64) -> Result<Hashed, PortErr> {
    let failed = |failure| Ok(Hashed::Failed { path: path.to_string(), failure });
    let unreadable = |e: std::io::Error| PortErr::new("FOLDER_READ", format!("{path}: {e}"));
    // Opening a folder fails on Windows, so a folder at a file's path is told apart first.
    match fs::metadata(real) {
        Err(e) if e.kind() == ErrorKind::NotFound => return failed(Failure::Missing),
        Err(e) => return Err(unreadable(e)),
        Ok(m) if !m.is_file() => return failed(Failure::NotFile),
        Ok(_) => {}
    }
    let mut file = match fs::File::open(real) {
        Err(e) if e.kind() == ErrorKind::NotFound => return failed(Failure::Missing),
        other => other.map_err(unreadable)?,
    };
    // A folder on the path swapped for a link since the check leads the open elsewhere; the handle shows where it went.
    if final_path(&file).map_err(unreadable)? != real {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", path));
    }
    let meta = file.metadata().map_err(unreadable)?;
    let modified_ms = ms_since_epoch(meta.modified().map_err(unreadable)?);
    if meta.len() > max {
        return failed(Failure::TooLarge);
    }
    let mut hasher = Sha256::new();
    let mut left = max;
    loop {
        match file.read(buffer) {
            Ok(0) => break,
            Ok(n) if n as u64 > left => return failed(Failure::TooLarge),
            Ok(n) => {
                left -= n as u64;
                hasher.update(&buffer[..n]);
            }
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => return Err(unreadable(e)),
        }
    }
    Ok(Hashed::File { path: path.to_string(), sha256: format!("{:x}", hasher.finalize()), size: meta.len(), modified_ms })
}

fn rel(base: &Path, p: &Path) -> String {
    p.strip_prefix(base).unwrap_or(p).components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
}

// `DirEntry::file_type` does not follow links, so junctions and symlinks cannot lead outside the brand folder. A name that
// Windows rewrites is left out, here and in `list`: the window could show another folder's file for it.
fn subdirs(dir: &Path) -> std::io::Result<Vec<PathBuf>> {
    let mut v = Vec::new();
    for e in fs::read_dir(dir)? {
        let e = e?;
        if e.file_type()?.is_dir() && !rewritten(&e.file_name().to_string_lossy()) {
            v.push(e.path());
        }
    }
    Ok(v)
}

/// A package's text file and its length in the JSON reply; one that is not text gives none and counts by its bytes.
fn read_text(path: &Path) -> (Option<String>, u64) {
    let Capped::Bytes(b) = read_capped(path, MAX_MANIFEST) else { return (None, 0) };
    let read = b.len() as u64;
    let text = String::from_utf8(b).ok();
    let len = text.as_deref().map_or(read, json_len);
    (text, len)
}

/// `text` counts the manifest, pages and decision text read so far; `files_left` is how many more files the folder may list.
fn find(root: &Path, dir: &Path, depth: usize, out: &mut Vec<PackageDir>, text: &mut u64, files_left: &mut usize) -> std::io::Result<()> {
    let manifest = dir.join("manifest.json");
    if fs::symlink_metadata(&manifest).is_ok_and(|m| m.is_file()) {
        let mut files = Vec::new();
        list(dir, dir, 0, &mut files)?;
        files.sort_by(|a: &PackageFile, b: &PackageFile| a.path.cmp(&b.path));
        *files_left = files_left.checked_sub(files.len()).ok_or_else(|| std::io::Error::other("too many files in the folder"))?;
        if out.len() >= MAX_PACKAGES {
            return Err(std::io::Error::other(format!("more than {MAX_PACKAGES} packages")));
        }
        let (manifest, manifest_len) = read_text(&manifest);
        let (pages, pages_len) = read_text(&dir.join(mcp_pages::FILE));
        // Read after `list`: a decision file replaced in between pairs the old size and time with the new text, which
        // the write's compare-and-swap refuses; the other order would let a write replace a history it never read.
        let (decision, decision_read) = decision::scan(&dir.join(decision::FILE));
        let decided = if let decision::Scanned::Text { text: t } = &decision { json_len(t) } else { decision_read };
        let paths: u64 = files.iter().map(|f| json_len(&f.path)).sum();
        *text += manifest_len + pages_len + decided + paths;
        if *text > MAX_TEXT {
            return Err(std::io::Error::other(format!("more than {} MiB of manifest, pages, decision and path text", MAX_TEXT >> 20)));
        }
        out.push(PackageDir { dir: rel(root, dir), manifest, files, decision, pages });
        return Ok(());
    }
    if depth >= FIND_DEPTH {
        return Ok(());
    }
    for d in subdirs(dir)? {
        find(root, &d, depth + 1, out, text, files_left)?;
    }
    Ok(())
}

fn list(base: &Path, dir: &Path, depth: usize, out: &mut Vec<PackageFile>) -> std::io::Result<()> {
    for e in fs::read_dir(dir)? {
        let e = e?;
        if rewritten(&e.file_name().to_string_lossy()) {
            continue;
        }
        let t = e.file_type()?;
        if t.is_file() {
            if out.len() >= MAX_FILES {
                return Err(std::io::Error::other(format!("more than {MAX_FILES} files in a package")));
            }
            let m = e.metadata()?;
            out.push(PackageFile { path: rel(base, &e.path()), size: m.len(), modified_ms: ms_since_epoch(m.modified()?) });
        } else if t.is_dir() && depth + 1 < LIST_DEPTH {
            list(base, &e.path(), depth + 1, out)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;
    use std::time::Duration;

    const T: i64 = 1_765_000_000_123;
    const PKG: &str = "2026-11-12/package";

    fn at(ms: i64) -> SystemTime {
        let ms_abs = Duration::from_millis(ms.unsigned_abs());
        if ms >= 0 { UNIX_EPOCH + ms_abs } else { UNIX_EPOCH - ms_abs }
    }

    fn set_time(p: &Path, t: SystemTime) {
        fs::File::options().write(true).open(p).unwrap().set_modified(t).unwrap();
    }

    fn tree(name: &str) -> TestDir {
        let d = TestDir::new(&format!("pkg-{name}"));
        let p = package(&d);
        fs::create_dir_all(p.join("images")).unwrap();
        for (file, text, ms) in [("manifest.json", "{}", T), ("main.mp4", "0123", T + 1), ("images/card.png", "", T + 2)] {
            fs::write(p.join(file), text).unwrap();
            set_time(&p.join(file), at(ms));
        }
        fs::write(d.join("secret.txt"), "outside").unwrap();
        d
    }

    fn package(d: &Path) -> PathBuf {
        d.join("brand").join("2026-11-12").join("package")
    }

    /// A junction needs no admin rights, unlike a file symlink.
    #[cfg(windows)]
    fn junction(link: &Path, target: &Path) {
        let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(link).arg(target).output().unwrap();
        assert!(made.status.success(), "{made:?}");
    }

    /// `target` is read, never opened. Making a symbolic link needs Developer Mode or an administrator, so without that
    /// right only the Check workflow tests the network links.
    #[cfg(windows)]
    #[test]
    fn a_link_to_a_network_share_is_seen_without_following_it() {
        let d = TestDir::new("stays-local");
        let root = d.join("root");
        fs::create_dir(&root).unwrap();
        fs::create_dir(d.join("real")).unwrap();
        fs::write(d.join("real").join("a.png"), "x").unwrap();
        junction(&root.join("inside"), &d.join("real"));
        assert!(stays_local(&root.join("inside").join("a.png")), "a link to this computer is fine");
        assert!(stays_local(&root.join("not-there").join("a.png")));
        assert!(!stays_local(Path::new(r"\\server\share\a.png")));
        // Windows opens `inside` for the first and a folder of its own for the second, so neither can be checked.
        for p in [root.join("inside.").join("a.png"), root.join("inside ").join("a.png")] {
            assert!(!stays_local(&p), "{}", p.display());
        }
        // Two junctions that lead to each other: no answer, so no.
        let (one, two) = (root.join("one"), root.join("two"));
        fs::create_dir(&one).unwrap();
        junction(&two, &one);
        fs::remove_dir(&one).unwrap();
        junction(&one, &two);
        assert!(!stays_local(&one.join("a.png")));
        // `..` goes with the name before it, here a link, as Windows reads it: `one` beside the link, not beside its target.
        fs::write(root.join("name.txt"), "beside the link").unwrap();
        fs::write(d.join("name.txt"), "beside its target").unwrap();
        assert_eq!(fs::read(root.join(r"inside\..\name.txt")).unwrap(), b"beside the link");
        assert!(stays_local(&root.join(r"inside\..\name.txt")));
        assert!(!stays_local(&root.join(r"inside\..\one\a.png")));
        use std::os::windows::fs::{symlink_dir, symlink_file};
        // `.invalid` names no computer, should a mistake here ever open one.
        if let Err(e) = symlink_file(r"\\server.invalid\share\a.png", root.join("a.png")) {
            assert!(std::env::var_os("CI").is_none(), "no symbolic link could be made: {e}");
            return;
        }
        symlink_dir(r"\\server.invalid\share", root.join("share")).unwrap();
        symlink_dir(r"..\root\share", d.join("real").join("again")).unwrap();
        // The same in a link's own target.
        symlink_file(r"inside\..\name.txt", root.join("reads.txt")).unwrap();
        assert_eq!(fs::read(root.join("reads.txt")).unwrap(), b"beside the link");
        symlink_dir(r"inside\..\share", root.join("hop")).unwrap();
        // Through the junction, a link in its target counts `..` from `root`, not from the folder the junction leads to.
        symlink_file(r"..\name.txt", d.join("real").join("up.txt")).unwrap();
        assert_eq!(fs::read(root.join("inside").join("up.txt")).unwrap(), b"beside the link");
        assert!(!stays_local(&root.join("inside").join("up.txt")) && stays_local(&d.join("real").join("up.txt")));
        for p in [root.join("a.png"), root.join("share").join("a.png"), root.join("inside").join("again").join("a.png"), root.join("hop").join("a.png")] {
            assert!(!stays_local(&p), "{}", p.display());
        }
    }

    fn registered(d: &Path) -> (Registry, String) {
        let folder = d.join("brand").to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![folder.clone()]);
        (r, folder)
    }

    #[cfg(windows)]
    #[test]
    fn a_link_that_cannot_be_read_counts_as_leading_away() {
        let d = TestDir::new("pkg-hidden-link");
        let (link, plain) = (d.join("link"), d.join("plain"));
        fs::create_dir_all(d.join("target")).unwrap();
        fs::create_dir_all(&plain).unwrap();
        let run = |program: &str, args: &[&std::ffi::OsStr]| assert!(std::process::Command::new(program).args(args).output().unwrap().status.success(), "{program} {args:?}");
        run("cmd", &["/C".as_ref(), "mklink".as_ref(), "/J".as_ref(), link.as_os_str(), d.join("target").as_os_str()]);
        assert!(stays_local(&link) && stays_local(&plain));
        for at in [&link, &plain] {
            run("icacls", &[at.as_os_str(), "/deny".as_ref(), "*S-1-1-0:(S,RA)".as_ref(), "/L".as_ref()]);
        }
        let (read, hidden, open) = (fs::read_link(&link).map_err(|e| e.kind()), stays_local(&link), stays_local(&plain));
        for at in [&link, &plain] {
            run("icacls", &[at.as_os_str(), "/reset".as_ref(), "/L".as_ref()]);
        }
        // An administrator, as in the Check workflow, reads the link all the same, and it leads to a folder here.
        assert!(matches!(read, Ok(_) | Err(ErrorKind::PermissionDenied)), "{read:?}");
        assert_eq!(hidden, read.is_ok(), "a link that cannot be read");
        assert!(open, "a folder that is no link is told by its parent");
    }

    /// `within.` hides from `stays_local` what it stands for, so it takes the place of a link to a network share, which
    /// only the Check workflow can make.
    #[cfg(windows)]
    #[test]
    fn a_registered_folder_that_may_lead_to_another_computer_is_never_resolved() {
        let d = TestDir::new("pkg-away");
        let folder = d.join("within").join("brand");
        fs::create_dir_all(folder.join("package")).unwrap();
        fs::write(folder.join("package").join("manifest.json"), "{}").unwrap();
        fs::write(folder.join("package").join("card.png"), "x").unwrap();
        let card = fs::canonicalize(folder.join("package").join("card.png")).unwrap();
        let mut away = vec![d.join("within.").join("brand")];
        if std::os::windows::fs::symlink_dir(r"\\server.invalid\share", d.join("share")).is_ok() {
            away.push(d.join("share").join("brand"));
        }
        for folder in away.iter().map(|f| f.display().to_string()) {
            let mut r = Registry::default();
            r.set(vec![folder.clone()]);
            assert!(r.folders.iter().all(|(_, real)| real.is_none()), "{folder}");
            assert!(!r.contains(&card), "{folder}");
            assert_eq!(read(&r, &folder).unwrap_err().code, "FOLDER_READ", "{folder}");
            assert_eq!(package_root(&r, &folder, "package").unwrap_err().code, "FOLDER_READ", "{folder}");
            assert_eq!(crate::media::resolve(&r, &format!("/{folder}/package/card.png")), Err(tauri::http::StatusCode::BAD_REQUEST), "{folder}");
        }
    }

    fn paths(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    fn signature(path: &str, sha256: &str, size: u64, modified_ms: i64) -> Hashed {
        Hashed::File { path: path.into(), sha256: sha256.into(), size, modified_ms }
    }

    fn scanned(r: &Registry, folder: &str, path: &str) -> PackageFile {
        let list = read(r, folder).unwrap();
        list[0].files.iter().find(|f| f.path == path).unwrap().clone()
    }

    const ABC: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    #[test]
    fn hashes_files_and_agrees_with_the_scan_on_size_and_time() {
        let d = tree("hash");
        let (r, folder) = registered(&d);
        let pkg = package(&d);
        fs::write(pkg.join("images/abc.png"), "abc").unwrap();
        set_time(&pkg.join("images/abc.png"), at(T + 3));
        let got = hash(&r, &folder, PKG, &paths(&["images/abc.png", "main.mp4"])).unwrap();
        assert_eq!(got[0], signature("images/abc.png", ABC, 3, T + 3));
        let Hashed::File { size, modified_ms, .. } = &got[1] else { panic!("{got:?}") };
        let scan = scanned(&r, &folder, "main.mp4");
        assert_eq!((*size, *modified_ms), (scan.size, scan.modified_ms));
        assert_eq!((scan.size, scan.modified_ms), (4, T + 1));
    }

    #[test]
    fn a_package_at_the_folder_itself_has_an_empty_dir() {
        let d = tree("root");
        let folder = package(&d).to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![folder.clone()]);
        assert_eq!(read(&r, &folder).unwrap()[0].dir, "");
        assert!(matches!(&hash(&r, &folder, "", &paths(&["main.mp4"])).unwrap()[0], Hashed::File { size: 4, .. }));
        assert_eq!(hash(&r, &folder, "", &paths(&["../../../secret.txt"])).unwrap_err().code, "FOLDER_NOT_REGISTERED");
    }

    #[test]
    fn a_resaved_file_keeps_its_sha256_and_gets_a_new_time() {
        let d = tree("resave");
        let (r, folder) = registered(&d);
        let file = package(&d).join("main.mp4");
        fs::write(&file, "abc").unwrap();
        set_time(&file, at(T));
        let first = hash(&r, &folder, PKG, &paths(&["main.mp4"])).unwrap();
        fs::write(&file, "abc").unwrap();
        set_time(&file, at(T + 60_000));
        let second = hash(&r, &folder, PKG, &paths(&["main.mp4"])).unwrap();
        assert_eq!(first, vec![signature("main.mp4", ABC, 3, T)]);
        assert_eq!(second, vec![signature("main.mp4", ABC, 3, T + 60_000)]);
        assert_eq!(scanned(&r, &folder, "main.mp4").modified_ms, T + 60_000);
    }

    #[test]
    fn a_time_before_1970_is_negative_and_rounded_down() {
        assert_eq!(ms_since_epoch(UNIX_EPOCH + Duration::from_micros(1_234_900)), 1234);
        assert_eq!(ms_since_epoch(UNIX_EPOCH - Duration::from_millis(2)), -2);
        assert_eq!(ms_since_epoch(UNIX_EPOCH - Duration::from_micros(1_500_500)), -1501);
        let d = tree("1960");
        let (r, folder) = registered(&d);
        set_time(&package(&d).join("main.mp4"), UNIX_EPOCH - Duration::from_micros(1_500_500));
        assert_eq!(scanned(&r, &folder, "main.mp4").modified_ms, -1501);
        let got = hash(&r, &folder, PKG, &paths(&["main.mp4"])).unwrap();
        assert!(matches!(got[0], Hashed::File { modified_ms: -1501, .. }), "{got:?}");
    }

    #[test]
    fn a_missing_file_or_a_folder_is_a_failure_of_that_path_only() {
        let d = tree("missing");
        let (r, folder) = registered(&d);
        let got = hash(&r, &folder, PKG, &paths(&["nope.png", "images", "images/card.png"])).unwrap();
        assert_eq!(got[0], Hashed::Failed { path: "nope.png".into(), failure: Failure::Missing });
        assert_eq!(got[1], Hashed::Failed { path: "images".into(), failure: Failure::NotFile });
        assert!(matches!(&got[2], Hashed::File { path, size: 0, .. } if path == "images/card.png"), "{got:?}");
    }

    #[test]
    fn refuses_unregistered_folders_and_paths_that_leave_the_package() {
        let d = tree("refuse");
        let (r, folder) = registered(&d);
        let code = |r: &Registry, folder: &str, dir: &str, p: &[&str]| hash(r, folder, dir, &paths(p)).unwrap_err().code;
        assert_eq!(code(&Registry::default(), &folder, PKG, &["main.mp4"]), "FOLDER_NOT_REGISTERED");
        assert_eq!(code(&r, &d.to_string_lossy(), "brand/2026-11-12/package", &["main.mp4"]), "FOLDER_NOT_REGISTERED");
        let absolute = package(&d).join("main.mp4").to_string_lossy().to_string();
        for bad in [absolute.as_str(), "../../../secret.txt", "images/../../../../secret.txt", "./main.mp4", "images//card.png", "", "/main.mp4", "C:main.mp4", r"images\..\..\..\..\secret.txt"] {
            assert_eq!(code(&r, &folder, PKG, &["main.mp4", bad]), "FOLDER_NOT_REGISTERED", "{bad}");
        }
        for bad in ["..", "2026-11-12/..", "2026-11-12/../2026-11-12/package", "./2026-11-12/package", "/2026-11-12/package", "C:2026-11-12"] {
            assert_eq!(code(&r, &folder, bad, &["main.mp4"]), "FOLDER_NOT_REGISTERED", "{bad}");
        }
        assert_eq!(code(&r, &folder, "2026-11-12/withdrawn", &["main.mp4"]), "FOLDER_MISSING");
        let mut gone = Registry::default();
        gone.set(vec!["C:/no/such/folder".into()]);
        assert_eq!(code(&gone, "C:/no/such/folder", PKG, &["main.mp4"]), "FOLDER_MISSING");
    }

    /// A file symlink needs admin rights, so this test leaves it out.
    #[test]
    #[cfg(windows)]
    fn a_junction_leading_outside_the_package_is_refused() {
        let d = tree("junction");
        let (r, folder) = registered(&d);
        let pkg = package(&d);
        junction(&pkg.join("out"), &d);
        junction(&d.join("brand").join("2026-11-12").join("linked"), &d);
        junction(&d.join("brand").join("2026-11-12").join("brand"), &d.join("brand"));
        fs::create_dir_all(d.join("brand").join("2026-11-12").join("other")).unwrap();
        fs::write(d.join("brand").join("2026-11-12").join("other").join("x.png"), "x").unwrap();
        junction(&pkg.join("sibling"), &d.join("brand").join("2026-11-12").join("other"));
        let code = |dir: &str, p: &str| hash(&r, &folder, dir, &paths(&[p])).unwrap_err().code;
        assert_eq!(code(PKG, "out/secret.txt"), "FOLDER_NOT_REGISTERED");
        assert_eq!(code(PKG, "sibling/x.png"), "FOLDER_NOT_REGISTERED", "another package is outside this one");
        assert_eq!(code("2026-11-12/linked", "secret.txt"), "FOLDER_NOT_REGISTERED");
        assert_eq!(code("2026-11-12/brand", "2026-11-12/package/main.mp4"), "FOLDER_NOT_REGISTERED", "the brand folder is no package");
        assert_eq!(hash(&r, &folder, PKG, &paths(&["main.mp4"])).unwrap().len(), 1);
    }

    /// A folder on the hashed path was swapped for a junction to an outside folder that holds a file of the same name
    /// after the path was checked: that file is not hashed.
    #[test]
    #[cfg(windows)]
    fn a_folder_swapped_for_a_junction_after_the_check_is_not_hashed() {
        let d = tree("swapped-hash");
        let root = fs::canonicalize(package(&d)).unwrap();
        let checked = fs::canonicalize(root.join("images").join("card.png")).unwrap();
        fs::create_dir_all(d.join("outside")).unwrap();
        fs::write(d.join("outside").join("card.png"), "abc").unwrap();
        fs::rename(root.join("images"), root.join("images-real")).unwrap();
        junction(&root.join("images"), &d.join("outside"));
        let mut buffer = vec![0; 4096];
        assert_eq!(hash_at(&checked, "images/card.png", &mut buffer, u64::MAX).unwrap_err().code, "FOLDER_NOT_REGISTERED");
        let real = fs::canonicalize(root.join("images-real").join("card.png")).unwrap();
        assert!(matches!(hash_at(&real, "images-real/card.png", &mut buffer, u64::MAX), Ok(Hashed::File { .. })));
    }

    /// The scan listed a folder that was swapped for a junction before its files were read: nothing is read through it.
    #[test]
    #[cfg(windows)]
    fn a_read_through_a_folder_swapped_for_a_junction_is_unreadable() {
        let d = tree("swapped");
        fs::create_dir_all(d.join("outside")).unwrap();
        fs::write(d.join("outside").join("manifest.json"), "outside").unwrap();
        let listed = fs::canonicalize(package(&d)).unwrap();
        fs::rename(&listed, listed.with_file_name("package-real")).unwrap();
        junction(&listed, &d.join("outside"));
        assert!(matches!(read_capped(&listed.join("manifest.json"), MAX_MANIFEST), Capped::Unreadable));
        assert!(matches!(read_capped(&listed.with_file_name("package-real").join("manifest.json"), MAX_MANIFEST), Capped::Bytes(b) if b == b"{}"));
    }

    #[test]
    fn the_text_of_one_folder_is_bounded_in_total() {
        let d = TestDir::new("text");
        // Four packages of 16 MiB text each, listed paths included, make exactly the limit.
        let paths = ("manifest.json".len() + decision::FILE.len()) as u64;
        for i in 0..4 {
            let pkg = d.join(format!("package-{i}"));
            fs::create_dir_all(&pkg).unwrap();
            fs::write(pkg.join("manifest.json"), "{}").unwrap();
            fs::write(pkg.join(decision::FILE), "a".repeat((MAX_TEXT / 4 - 2 - paths) as usize)).unwrap();
        }
        let mut r = Registry::default();
        r.set(vec![d.display().to_string()]);
        assert_eq!(read(&r, &d.display().to_string()).unwrap().len(), 4);
        fs::write(d.join("package-0").join("manifest.json"), "{ }").unwrap();
        assert_eq!(read(&r, &d.display().to_string()).unwrap_err().code, "FOLDER_READ");
    }

    /// A name counts as rewritten exactly when a plain path with it does not open the file of that name.
    #[cfg(windows)]
    #[test]
    fn a_name_windows_reads_as_something_else_is_known() {
        let d = TestDir::new("rewritten-names");
        let verbatim = fs::canonicalize(&*d).unwrap();
        for name in ["a.", "a ", "a. .", "nul", "NUL", "nul.png", "con.mp4", "Con. flyer.png", "aux.png", "com1", "com10", ".hidden", "a.b c.png", "çizim.png"] {
            fs::write(verbatim.join(name), name).unwrap();
            let opened = fs::read(d.join(name)).is_ok_and(|b| b == name.as_bytes());
            assert_eq!(rewritten(name), !opened, "{name}");
            fs::remove_file(verbatim.join(name)).unwrap();
        }
        assert!(rewritten("nul") && rewritten("a:b") && rewritten("link::$INDEX_ALLOCATION"));
    }

    #[test]
    fn the_window_refuses_a_package_above_this_hash_limit() {
        assert_eq!(MAX_HASHED, 8 * 1024 * 1024 * 1024);
        assert!(include_str!("../../src/core/packages.ts").contains("export const MAX_PACKAGE_HASHED = 8 * 1024 ** 3;"));
    }

    /// A manifest or decision file that is not text is read as well, so its bytes count.
    #[test]
    fn files_that_are_not_text_count_in_the_folders_limit() {
        let d = TestDir::new("text-bytes");
        let mut r = Registry::default();
        r.set(vec![d.display().to_string()]);
        let add = |i: u64, manifest: &[u8], decision: u64| {
            let pkg = d.join(format!("package-{i}"));
            fs::create_dir_all(&pkg).unwrap();
            fs::write(pkg.join("manifest.json"), manifest).unwrap();
            fs::write(pkg.join(decision::FILE), [0xFF]).unwrap();
            fs::File::options().write(true).open(pkg.join(decision::FILE)).unwrap().set_len(decision).unwrap();
        };
        for i in 0..3 {
            add(i, b"{}", MAX_TEXT / 4);
        }
        let list = read(&r, &d.display().to_string()).unwrap();
        assert!(list.len() == 3 && list.iter().all(|p| p.decision == decision::Scanned::NotUtf8));
        add(3, b"{}", MAX_TEXT / 4);
        assert_eq!(read(&r, &d.display().to_string()).unwrap_err().code, "FOLDER_READ");
        // One byte of manifest more than what is left.
        let bytes = vec![0xFF; 1 << 20];
        let left = MAX_TEXT / 4 - 4 * ("manifest.json".len() + decision::FILE.len()) as u64 - 3 * 2 - bytes.len() as u64;
        add(3, &bytes, left);
        assert!(read(&r, &d.display().to_string()).unwrap().iter().any(|p| p.manifest.is_none()));
        add(3, &bytes, left + 1);
        assert_eq!(read(&r, &d.display().to_string()).unwrap_err().code, "FOLDER_READ");
    }

    /// Windows drops the period and the space from these names in a plain path, so the file checked is not the one opened.
    #[test]
    #[cfg(windows)]
    fn names_that_windows_rewrites_are_neither_listed_nor_opened() {
        let d = tree("rewritten");
        let (r, folder) = registered(&d);
        // A path with the `\\?\` prefix makes them as named.
        let day = fs::canonicalize(d.join("brand").join("2026-11-12")).unwrap();
        for name in ["package.", "package .", "last "] {
            fs::create_dir(day.join(name)).unwrap();
            for file in ["manifest.json", "main.mp4"] {
                fs::write(day.join(name).join(file), "other").unwrap();
            }
        }
        // `package .` ends as `package ` in the middle of a path: here a link beside it.
        fs::create_dir_all(d.join("brand").join("target")).unwrap();
        fs::write(d.join("brand").join("target").join("main.mp4"), "linked").unwrap();
        junction(&d.join("made"), &d.join("brand").join("target"));
        fs::rename(d.join("made"), day.join("package ")).unwrap();
        fs::write(day.join("package").join("dotted.png."), "x").unwrap();
        assert_eq!(fs::read(d.join("brand").join("2026-11-12").join("package .").join("main.mp4")).unwrap(), b"linked", "Windows goes through the link");
        let list = read(&r, &folder).unwrap();
        assert_eq!(list.iter().map(|p| p.dir.as_str()).collect::<Vec<_>>(), [PKG]);
        assert!(list[0].files.iter().all(|f| f.path != "dotted.png."));
        for dir in ["2026-11-12/package.", "2026-11-12/package .", "2026-11-12/package ", "2026-11-12/last "] {
            let path = format!("{dir}/main.mp4");
            assert_eq!(crate::open::reveal_target(&r, &folder, &path).unwrap_err().code, "FOLDER_NOT_REGISTERED", "{path}");
            assert_eq!(crate::restore::restore_target(&r, &folder, &path).unwrap_err().code, "FOLDER_NOT_REGISTERED", "{path}");
            assert_eq!(hash(&r, &folder, dir, &paths(&["main.mp4"])).unwrap_err().code, "FOLDER_NOT_REGISTERED", "{path}");
            assert!(r.linked(&Path::new(&folder).join(&path)), "the media protocol asks this: {path}");
        }
        assert!(!r.linked(&Path::new(&folder).join(PKG).join("main.mp4")));
    }

    /// Control characters take six bytes each in the reply, so they fill the limit six times as fast.
    #[test]
    fn the_text_limit_counts_what_the_reply_carries() {
        for s in ["plain", "a\"b\\c", "\u{0}\u{1f}", "\u{e9}\u{1F600}"] {
            assert!(json_len(s) >= serde_json::to_string(s).unwrap().len() as u64 - 2, "{s:?}");
        }
        let d = TestDir::new("text-escaped");
        let pkg = d.join("package");
        fs::create_dir_all(&pkg).unwrap();
        fs::write(pkg.join("manifest.json"), "{}").unwrap();
        fs::File::create(pkg.join(decision::FILE)).unwrap().set_len(MAX_TEXT / 6 + 1).unwrap();
        let mut r = Registry::default();
        r.set(vec![d.display().to_string()]);
        assert_eq!(read(&r, &d.display().to_string()).unwrap_err().code, "FOLDER_READ");
    }

    /// A file far past the limit is refused by its size, before a byte of it is read.
    #[test]
    fn a_package_with_too_much_to_hash_is_refused() {
        let d = tree("hash-limit");
        let (r, folder) = registered(&d);
        assert!(hash_in_all(&r, &folder, PKG, &paths(&["main.mp4", "manifest.json"]), 6).is_ok(), "4 and 2 bytes");
        assert_eq!(hash_in_all(&r, &folder, PKG, &paths(&["main.mp4", "manifest.json"]), 5).unwrap_err().code, "FOLDER_READ");
        #[cfg(windows)]
        {
            let huge = package(&d).join("huge.mp4");
            fs::write(&huge, "x").unwrap();
            // Sparse: it takes no disk space.
            assert!(std::process::Command::new("fsutil").args(["sparse", "setflag"]).arg(&huge).output().unwrap().status.success());
            fs::File::options().write(true).open(&huge).unwrap().set_len(MAX_HASHED + 1).unwrap();
            let start = std::time::Instant::now();
            assert_eq!(hash(&r, &folder, PKG, &paths(&["huge.mp4"])).unwrap_err().code, "FOLDER_READ");
            assert!(start.elapsed() < Duration::from_secs(5));
        }
    }

    #[test]
    fn hashed_and_scanned_files_serialize_to_the_contract() {
        // Must match `src/core/fingerprint.test.ts`.
        let file = serde_json::to_value(signature("images/a.png", ABC, 3, -1501)).unwrap();
        assert_eq!(file, serde_json::json!({ "path": "images/a.png", "sha256": ABC, "size": 3, "modifiedMs": -1501 }));
        let failed = serde_json::to_value(Hashed::Failed { path: "images".into(), failure: Failure::NotFile }).unwrap();
        assert_eq!(failed, serde_json::json!({ "path": "images", "failure": "not-file" }));
        let missing = serde_json::to_value(Hashed::Failed { path: "a.png".into(), failure: Failure::Missing }).unwrap();
        assert_eq!(missing, serde_json::json!({ "path": "a.png", "failure": "missing" }));
        let scanned = serde_json::to_value(PackageFile { path: "main.mp4".into(), size: 4, modified_ms: T }).unwrap();
        assert_eq!(scanned, serde_json::json!({ "path": "main.mp4", "size": 4, "modifiedMs": T }));
    }

    // The folder appears after registration (a drive attached later): inside is allowed, the folder itself and outside are not.
    #[test]
    fn contains_resolves_folder_that_appears_after_registration() {
        let d = TestDir::new("pkg-later");
        let mut r = Registry::default();
        r.set(vec![d.join("brand").to_string_lossy().to_string()]);
        fs::create_dir_all(d.join("brand").join("package")).unwrap();
        fs::write(d.join("brand").join("package").join("card.png"), "x").unwrap();
        fs::write(d.join("outside.png"), "x").unwrap();
        assert!(r.contains(&fs::canonicalize(d.join("brand").join("package").join("card.png")).unwrap()));
        assert!(!r.contains(&fs::canonicalize(d.join("brand")).unwrap()));
        assert!(!r.contains(&fs::canonicalize(d.join("outside.png")).unwrap()));
    }

    #[test]
    fn reads_registered_folder() {
        let d = tree("ok");
        let folder = d.join("brand").to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![folder.clone()]);
        let list = read(&r, &folder).unwrap();
        assert_eq!(
            list,
            vec![PackageDir {
                dir: "2026-11-12/package".into(),
                manifest: Some("{}".into()),
                files: vec![
                    PackageFile { path: "images/card.png".into(), size: 0, modified_ms: T + 2 },
                    PackageFile { path: "main.mp4".into(), size: 4, modified_ms: T + 1 },
                    PackageFile { path: "manifest.json".into(), size: 2, modified_ms: T },
                ],
                decision: decision::Scanned::None,
                pages: None,
            }]
        );
    }

    #[test]
    fn a_post_of_pages_comes_with_its_pages_file() {
        let d = tree("pages");
        let folder = d.join("brand").to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![folder.clone()]);
        let file = d.join("brand").join("2026-11-12").join("package").join(mcp_pages::FILE);
        let pages = || read(&r, &folder).unwrap()[0].pages.clone();
        fs::write(&file, "[1]").unwrap();
        assert_eq!(pages().as_deref(), Some("[1]"));
        fs::write(&file, "a".repeat(MAX_MANIFEST as usize + 1)).unwrap();
        assert_eq!(pages(), None, "too large");
        fs::write(&file, [0xff, 0xfe]).unwrap();
        assert_eq!(pages(), None, "not text");
        fs::remove_file(&file).unwrap();
        fs::create_dir(&file).unwrap();
        assert_eq!(pages(), None, "a folder at that name");
    }

    #[test]
    fn rejects_folder_outside_registry() {
        let d = tree("outside");
        let mut r = Registry::default();
        r.set(vec![d.join("brand").to_string_lossy().to_string()]);
        for f in [d.to_string_lossy().to_string(), d.join("brand").join("..").to_string_lossy().to_string(), "C:/Windows".into()] {
            assert_eq!(read(&r, &f).unwrap_err().code, "FOLDER_NOT_REGISTERED", "{f}");
        }
    }

    #[test]
    fn same_folder_spelled_differently_is_allowed() {
        let d = tree("spelling");
        let mut r = Registry::default();
        r.set(vec![d.join("brand").to_string_lossy().to_string()]);
        let other = format!("{}/./brand", d.to_string_lossy());
        assert_eq!(read(&r, &other).unwrap().len(), 1);
    }

    /// A network folder from a store or an imported data file is never opened, so no connection leaves the computer.
    #[test]
    #[cfg(windows)]
    fn a_network_folder_is_refused_before_it_is_opened() {
        let unc = r"\\postbell-test.invalid\share".to_string();
        let mut r = Registry::default();
        r.set(vec![unc.clone()]);
        assert!(r.folders.is_empty(), "set never resolves a network folder");
        assert_eq!(read(&r, &unc).unwrap_err().code, "FOLDER_READ");
        assert_eq!(hash(&r, &unc, "", &paths(&["a.png"])).unwrap_err().code, "FOLDER_READ");
        assert_eq!(crate::restore::restore_target(&r, &unc, "a.png").unwrap_err().code, "FOLDER_READ");
        assert_eq!(crate::open::reveal_target(&r, &unc, "a.png").unwrap_err().code, "FOLDER_READ");
        assert_eq!(crate::media::resolve(&r, "/%5C%5Cpostbell-test.invalid%5Cshare%5Ca.png"), Err(tauri::http::StatusCode::BAD_REQUEST));
    }

    #[test]
    fn the_files_of_one_folder_are_bounded_in_total() {
        let d = TestDir::new("folder-files");
        for i in 0..3 {
            let pkg = d.join(format!("package-{i}"));
            fs::create_dir_all(&pkg).unwrap();
            fs::write(pkg.join("manifest.json"), "{}").unwrap();
            fs::write(pkg.join("a.png"), "").unwrap();
        }
        let scan = |mut left: usize| find(&d, &d, 0, &mut Vec::new(), &mut 0, &mut left);
        assert!(scan(6).is_ok(), "exactly the limit is read");
        assert!(scan(5).is_err());
        assert!(MAX_FOLDER_FILES < MAX_PACKAGES * MAX_FILES);
    }

    #[test]
    fn registered_but_missing_folder_is_missing() {
        let mut r = Registry::default();
        r.set(vec!["C:/no/such/folder".into()]);
        assert_eq!(read(&r, "C:/no/such/folder").unwrap_err().code, "FOLDER_MISSING");
    }

    #[test]
    fn registered_file_is_missing_folder() {
        let d = tree("file");
        let file = d.join("secret.txt").to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![file.clone()]);
        assert_eq!(read(&r, &file).unwrap_err().code, "FOLDER_MISSING");
    }

    #[test]
    fn an_oversized_manifest_is_unreadable_and_too_many_files_is_an_error() {
        let d = TestDir::new("caps");
        let pkg = d.join("2026-11-12").join("package");
        fs::create_dir_all(&pkg).unwrap();
        fs::File::create(pkg.join("manifest.json")).unwrap().set_len(MAX_MANIFEST + 1).unwrap();
        let mut r = Registry::default();
        r.set(vec![d.display().to_string()]);
        let got = read(&r, &d.display().to_string()).unwrap();
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].manifest, None);
        for i in 0..MAX_FILES {
            fs::File::create(pkg.join(format!("{i}.txt"))).unwrap();
        }
        assert_eq!(read(&r, &d.display().to_string()).unwrap_err().code, "FOLDER_READ");
    }
}

