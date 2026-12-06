use crate::decision;
use crate::store::PortErr;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{ErrorKind, Read};
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Bounded so that a whole drive picked by mistake stays cheap to scan.
const FIND_DEPTH: usize = 3;
const LIST_DEPTH: usize = 3;
/// Far above any manifest the schema allows; a larger one is treated as unreadable.
const MAX_MANIFEST: u64 = 1024 * 1024;
/// Far above a real brand folder; more makes the folder an error instead of a long freeze.
const MAX_PACKAGES: usize = 5_000;
const MAX_FILES: usize = 10_000;
const HASH_BUFFER: usize = 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PackageDir {
    pub dir: String,
    pub manifest: Option<String>,
    pub files: Vec<PackageFile>,
    pub decision: decision::Scanned,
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
}

#[derive(Default, Clone)]
pub struct Registry {
    folders: Vec<(String, Option<PathBuf>)>,
}

impl Registry {
    pub fn set(&mut self, folders: Vec<String>) {
        self.folders = folders.into_iter().map(|f| (f.clone(), fs::canonicalize(&f).ok())).collect();
    }

    fn allows(&self, folder: &str, canonical: Option<&Path>) -> bool {
        self.folders.iter().any(|(raw, c)| raw == folder || (c.is_some() && c.as_deref() == canonical))
    }

    /// `canonical` must be canonicalized; the folders are resolved again on every call, so a drive attached after launch works.
    pub fn contains(&self, canonical: &Path) -> bool {
        self.folders.iter().filter_map(|(raw, _)| fs::canonicalize(raw).ok()).any(|f| canonical != f && canonical.starts_with(&f))
    }
}

pub fn read(registry: &Registry, folder: &str) -> Result<Vec<PackageDir>, PortErr> {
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
    find(&root, &root, 0, &mut out).map_err(|e| PortErr::new("FOLDER_READ", e))?;
    out.sort_by(|a, b| a.dir.cmp(&b.dir));
    Ok(out)
}

/// Milliseconds since 1970-01-01 UTC, rounded down: a time before 1970 is negative.
pub(crate) fn ms_since_epoch(t: SystemTime) -> i64 {
    match t.duration_since(UNIX_EPOCH) {
        Ok(after) => i64::try_from(after.as_millis()).unwrap_or(i64::MAX),
        Err(e) => -i64::try_from(e.duration().as_nanos().div_ceil(1_000_000)).unwrap_or(i64::MAX),
    }
}

/// Only plain names between separators: no root, drive, empty part, `.` or `..`.
fn plain_relative(p: &str) -> bool {
    p.split(['/', '\\']).all(|part| !part.is_empty() && part != "." && part != "..")
        && Path::new(p).components().all(|c| matches!(c, Component::Normal(_)))
}

/// Hashes files of the package at `dir` (as `read` gives it; empty for a package at the folder itself). Every path is
/// checked before the disk is touched; one that leads outside the package, also through a link, refuses the whole call.
pub fn hash(registry: &Registry, folder: &str, dir: &str, paths: &[String]) -> Result<Vec<Hashed>, PortErr> {
    if let Some(p) = paths.iter().find(|p| !plain_relative(p)) {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", p));
    }
    let root = package_root(registry, folder, dir)?;
    let mut buffer = vec![0; HASH_BUFFER];
    paths.iter().map(|p| hash_one(&root, p, &mut buffer)).collect()
}

/// The canonical folder of the package at `dir` in the registered `folder`: strictly inside it, or the folder itself for an
/// empty `dir`, also after following links.
pub(crate) fn package_root(registry: &Registry, folder: &str, dir: &str) -> Result<PathBuf, PortErr> {
    let refused = |what: &str| PortErr::new("FOLDER_NOT_REGISTERED", what);
    if !(dir.is_empty() || plain_relative(dir)) {
        return Err(refused(dir));
    }
    let canonical = fs::canonicalize(folder).ok();
    if !registry.allows(folder, canonical.as_deref()) {
        return Err(refused(folder));
    }
    let base = canonical.ok_or_else(|| PortErr::new("FOLDER_MISSING", format!("folder missing: {folder}")))?;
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

fn hash_one(root: &Path, path: &str, buffer: &mut [u8]) -> Result<Hashed, PortErr> {
    let failed = |failure| Ok(Hashed::Failed { path: path.to_string(), failure });
    let unreadable = |e: std::io::Error| PortErr::new("FOLDER_READ", format!("{path}: {e}"));
    let real = match fs::canonicalize(root.join(path)) {
        Ok(r) => r,
        Err(e) if e.kind() == ErrorKind::NotFound => return failed(Failure::Missing),
        Err(e) => return Err(unreadable(e)),
    };
    if !real.starts_with(root) {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", path));
    }
    // Opening a folder fails on Windows, so a folder at a file's path is told apart first.
    match fs::metadata(&real) {
        Err(e) if e.kind() == ErrorKind::NotFound => return failed(Failure::Missing),
        Err(e) => return Err(unreadable(e)),
        Ok(m) if !m.is_file() => return failed(Failure::NotFile),
        Ok(_) => {}
    }
    let mut file = match fs::File::open(&real) {
        Err(e) if e.kind() == ErrorKind::NotFound => return failed(Failure::Missing),
        other => other.map_err(unreadable)?,
    };
    let meta = file.metadata().map_err(unreadable)?;
    let modified_ms = ms_since_epoch(meta.modified().map_err(unreadable)?);
    let mut hasher = Sha256::new();
    loop {
        match file.read(buffer) {
            Ok(0) => break,
            Ok(n) => hasher.update(&buffer[..n]),
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => return Err(unreadable(e)),
        }
    }
    Ok(Hashed::File { path: path.to_string(), sha256: format!("{:x}", hasher.finalize()), size: meta.len(), modified_ms })
}

fn rel(base: &Path, p: &Path) -> String {
    p.strip_prefix(base).unwrap_or(p).components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/")
}

// `DirEntry::file_type` does not follow links, so junctions and symlinks cannot lead outside the brand folder.
fn subdirs(dir: &Path) -> std::io::Result<Vec<PathBuf>> {
    let mut v = Vec::new();
    for e in fs::read_dir(dir)? {
        let e = e?;
        if e.file_type()?.is_dir() {
            v.push(e.path());
        }
    }
    Ok(v)
}

fn find(root: &Path, dir: &Path, depth: usize, out: &mut Vec<PackageDir>) -> std::io::Result<()> {
    let manifest = dir.join("manifest.json");
    if manifest.is_file() {
        let mut files = Vec::new();
        list(dir, dir, 0, &mut files)?;
        files.sort_by(|a: &PackageFile, b: &PackageFile| a.path.cmp(&b.path));
        if out.len() >= MAX_PACKAGES {
            return Err(std::io::Error::other(format!("more than {MAX_PACKAGES} packages")));
        }
        let small = fs::metadata(&manifest).is_ok_and(|m| m.len() <= MAX_MANIFEST);
        // Read after `list`: a decision file replaced in between pairs the old size and time with the new text, which
        // the write's compare-and-swap refuses; the other order would let a write replace a history it never read.
        let decision = decision::scan(&dir.join(decision::FILE));
        out.push(PackageDir { dir: rel(root, dir), manifest: small.then(|| fs::read_to_string(&manifest).ok()).flatten(), files, decision });
        return Ok(());
    }
    if depth >= FIND_DEPTH {
        return Ok(());
    }
    for d in subdirs(dir)? {
        find(root, &d, depth + 1, out)?;
    }
    Ok(())
}

fn list(base: &Path, dir: &Path, depth: usize, out: &mut Vec<PackageFile>) -> std::io::Result<()> {
    for e in fs::read_dir(dir)? {
        let e = e?;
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

    fn tree(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("postbell-pkg-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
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

    fn registered(d: &Path) -> (Registry, String) {
        let folder = d.join("brand").to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![folder.clone()]);
        (r, folder)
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

    /// A junction needs no admin rights, unlike a file symlink, which this test leaves out for that reason.
    #[test]
    #[cfg(windows)]
    fn a_junction_leading_outside_the_package_is_refused() {
        let d = tree("junction");
        let (r, folder) = registered(&d);
        let junction = |link: &Path, target: &Path| {
            let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(link).arg(target).output().unwrap();
            assert!(made.status.success(), "{made:?}");
        };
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
        let d = std::env::temp_dir().join(format!("postbell-pkg-later-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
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
            }]
        );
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
        let d = std::env::temp_dir().join(format!("postbell-caps-{}", std::process::id()));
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
        fs::remove_dir_all(&d).unwrap();
    }
}

