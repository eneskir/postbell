//! Posts the designer writes in the window: version 2 packages under `posts/<id>/` in a brand's folder. An edit also
//! reaches the ones an AI app wrote under `ai/<id>/` (`mcp.rs`). The window sends a file's bytes, never a path to copy.

use serde::Deserialize;
use serde_json::{json, Value};
use std::fs;
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};

use crate::decision::{hold, made_in, pin, stamp_of, Stamp};
use crate::logo;
use crate::mcp::{self, is_key};
use crate::mcp_pages;
use crate::packages::{self, package_root, Capped, Registry};
use crate::store::PortErr;

pub const DIR: &str = "posts";
/// The first file written in a post's folder and the last removed: only a folder with it is changed or removed.
const MARKER: &str = "postbell-post.json";
const EXTENSIONS: [&str; 9] = ["png", "jpg", "jpeg", "webp", "gif", "mp4", "m4v", "mov", "webm"];

pub(crate) fn failed(e: io::Error) -> PortErr {
    let code = match e.kind() {
        ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => "POST_READ_ONLY",
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => "POST_DISK_FULL",
        _ => "POST_WRITE",
    };
    PortErr::new(code, e)
}

fn refused(what: impl std::fmt::Display) -> PortErr {
    PortErr::new("FOLDER_NOT_REGISTERED", what)
}

fn plain_key(id: &str, max: usize) -> bool {
    is_key(id, max) && !packages::rewritten(id)
}

/// The folder of the post at `dir` (`posts/<id>` or `ai/<id>`), its id and its marker, which must be there.
fn written_here<'a>(registry: &Registry, folder: &str, dir: &'a str) -> Result<(PathBuf, &'a str, &'static str), PortErr> {
    let (marker, id) = match dir.split_once('/') {
        Some((DIR, id)) => (MARKER, id),
        Some((mcp::AI_DIR, id)) => (mcp::MARKER, id),
        _ => return Err(refused(dir)),
    };
    if !plain_key(id, 80) {
        return Err(refused(dir));
    }
    let root = package_root(registry, folder, dir)?;
    if !fs::symlink_metadata(root.join(marker)).is_ok_and(|m| m.is_file()) {
        return Err(refused(dir));
    }
    Ok((root, id, marker))
}

/// Makes the folder of a new post, with its marker and nothing else: the scan reads no post there until `save`.
pub fn begin(registry: &Registry, folder: &str, brand: &str, id: &str) -> Result<(), PortErr> {
    if !plain_key(id, 80) || !plain_key(brand, 40) {
        return Err(refused(id));
    }
    let posts = package_root(registry, folder, "")?.join(DIR);
    match fs::symlink_metadata(&posts) {
        Ok(m) if m.is_dir() => {}
        Ok(_) => return Err(refused(format!("{} is a link or a file", posts.display()))),
        Err(e) if e.kind() == ErrorKind::NotFound => fs::create_dir(&posts).map_err(failed)?,
        Err(e) => return Err(failed(e)),
    }
    let dir = posts.join(id);
    fs::create_dir(&dir).map_err(|e| if e.kind() == ErrorKind::AlreadyExists { PortErr::new("POST_EXISTS", id) } else { failed(e) })?;
    let text = json!({"brand": brand, "id": id}).to_string();
    let done = pin(&dir).and_then(|_pinned| mcp::put(&dir, MARKER, |to| to.write_all(text.as_bytes())).map_err(failed));
    if done.is_err() {
        let _ = fs::remove_dir(&dir);
    }
    done
}

/// A part of a file of the post at `dir`, in order: `offset` is what the earlier parts wrote.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Part {
    pub folder: String,
    pub dir: String,
    pub name: String,
    pub offset: u64,
    pub last: bool,
}

/// Whether the post's manifest lists `name`; one that cannot be read lists everything.
fn lists(root: &Path, name: &str) -> bool {
    match packages::read_capped(&root.join("manifest.json"), packages::MAX_MANIFEST) {
        Capped::Missing => false,
        Capped::Bytes(b) => serde_json::from_slice::<Value>(&b).map_or(true, |m| paths(&m).any(|p| p.eq_ignore_ascii_case(name))),
        _ => true,
    }
}

fn paths(manifest: &Value) -> impl Iterator<Item = &str> {
    manifest.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(|f| f.get("path").and_then(Value::as_str))
}

/// Writes one part of a file beside the post's others, under a name the scan leaves out until the last part is in. A file
/// the post already lists is never replaced: the picture of an approved post changes only with its manifest. The last part
/// answers with the stamp the scan will find the file with.
pub fn put(registry: &Registry, part: &Part, bytes: &[u8]) -> Result<Option<Stamp>, PortErr> {
    let (root, _, marker) = written_here(registry, &part.folder, &part.dir)?;
    let name = part.name.as_str();
    let known = mcp_pages::is_picture(name) || name.split_once('.').is_some_and(|(id, ext)| plain_key(id, 40) && !id.starts_with("postbell") && EXTENSIONS.contains(&ext));
    if !known {
        return Err(refused(name));
    }
    let _pinned = pin(&root)?;
    let _held = hold(&root, marker)?;
    if lists(&root, name) {
        return Err(PortErr::new("POST_EXISTS", name));
    }
    let partial = root.join(format!(".{name}.part"));
    let mut open = fs::OpenOptions::new();
    if part.offset == 0 {
        match fs::remove_file(&partial) {
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(failed(e)),
            _ => open.write(true).create_new(true),
        }
    } else {
        open.append(true)
    };
    let mut file = open.open(&partial).map_err(failed)?;
    made_in(&file, &root)?;
    if file.metadata().map_err(failed)?.len() != part.offset {
        return Err(PortErr::new("POST_WRITE", format!("{name} is not at {}", part.offset)));
    }
    file.write_all(bytes).map_err(failed)?;
    if !part.last {
        return Ok(None);
    }
    file.sync_all().map_err(failed)?;
    drop(file);
    let stamp = fs::symlink_metadata(&partial).and_then(|m| stamp_of(&m)).map_err(failed)?;
    fs::rename(&partial, root.join(name)).map_err(failed)?;
    Ok(Some(stamp))
}

/// Writes the post's manifest, after its files, and removes the files it no longer lists. `previous` is the manifest as the
/// scan listed it, `None` for a new post: an AI app may have rewritten the post while the form was open. `pages` is the pages
/// file of a post whose pages were made or corrected here, `None` to leave it as it is. A new post gets the brand's logo
/// that its pages carry.
pub fn save(registry: &Registry, folder: &str, dir: &str, manifest: &str, previous: Option<&Stamp>, pages: Option<&str>) -> Result<(), PortErr> {
    let (root, id, marker) = written_here(registry, folder, dir)?;
    let invalid = |what: &str| PortErr::new("POST_INVALID", what);
    if manifest.len() as u64 > packages::MAX_MANIFEST {
        return Err(invalid("too long"));
    }
    let m: Value = serde_json::from_str(manifest).map_err(|e| invalid(&e.to_string()))?;
    if m.get("schemaVersion") != Some(&json!(2)) || m.get("id").and_then(Value::as_str) != Some(id) {
        return Err(invalid("another post's manifest"));
    }
    let _pinned = pin(&root)?;
    let _held = hold(&root, marker)?;
    let on_disk = match fs::symlink_metadata(root.join("manifest.json")) {
        Ok(m) => Some(stamp_of(&m).map_err(failed)?),
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        Err(e) => return Err(failed(e)),
    };
    if on_disk.as_ref() != previous {
        return Err(PortErr::new("POST_CHANGED", dir));
    }
    let keep: Vec<&str> = paths(&m).collect();
    for p in &keep {
        if !packages::plain_relative(p) || packages::through_link(&root, Path::new(p)) || !fs::symlink_metadata(root.join(p)).is_ok_and(|m| m.is_file()) {
            return Err(PortErr::new("FILE_MISSING", p));
        }
    }
    let write = |name: &str, bytes: &[u8]| mcp::put(&root, name, |to| to.write_all(bytes)).map_err(failed);
    if let Some(text) = pages {
        let mut made_of = mcp_pages::made_of(text, &keep).map_err(|e| invalid(&e))?;
        if previous.is_none() {
            let brand = package_root(registry, folder, "")?;
            for name in made_of.iter().filter(|n| logo::is_file_name(n)) {
                match packages::read_capped(&brand.join(name), logo::MAX as u64) {
                    Capped::Bytes(bytes) => write(name, &bytes)?,
                    _ => return Err(PortErr::new("FILE_MISSING", name)),
                }
            }
        }
        // The two files belong together: without the new manifest the earlier pages file still describes the post.
        let before = mcp_pages::bytes_of(&root, mcp_pages::FILE, mcp_pages::MAX_FILE);
        write(mcp_pages::FILE, text.as_bytes())?;
        if let Err(e) = write("manifest.json", manifest.as_bytes()) {
            if let Some(before) = before {
                let _ = write(mcp_pages::FILE, &before);
            }
            return Err(e);
        }
        made_of.push(mcp_pages::FILE.into());
        mcp_pages::sweep(&root, &made_of.iter().map(String::as_str).collect::<Vec<_>>());
    } else {
        write("manifest.json", manifest.as_bytes())?;
    }
    mcp::sweep(&root, &keep);
    Ok(())
}

/// Removes a new post whose saving stopped halfway, so nothing of it stays; one with a manifest is not touched.
pub fn discard(registry: &Registry, folder: &str, dir: &str) -> Result<(), PortErr> {
    let (root, _, marker) = written_here(registry, folder, dir)?;
    if fs::symlink_metadata(root.join("manifest.json")).is_ok() {
        return Err(refused(dir));
    }
    let pinned = pin(&root)?;
    let held = hold(&root, marker)?;
    for f in fs::read_dir(&root).map_err(failed)?.flatten() {
        if f.file_name() != marker && f.file_type().is_ok_and(|t| t.is_file()) {
            fs::remove_file(f.path()).map_err(failed)?;
        }
    }
    drop(held);
    fs::remove_file(root.join(marker)).map_err(failed)?;
    drop(pinned);
    fs::remove_dir(&root).map_err(failed)
}

/// Moves the post's folder to the Recycle Bin. The shell takes a name, so the folder the post is in is kept in place from
/// before the check until the shell is done; the post's own folder stays free to move.
pub fn remove(registry: &Registry, folder: &str, dir: &str) -> Result<(), PortErr> {
    let (found, _, _) = written_here(registry, folder, dir)?;
    let _kept = keep_place(found.parent().ok_or_else(|| refused(dir))?)?;
    let (root, _, _) = written_here(registry, folder, dir)?;
    if root != found {
        return Err(refused(dir));
    }
    recycle(&root)
}

/// Keeps the checked folder `at` where it is: no folder on its path can be renamed (`pin`), and an open file in it, which
/// goes when it is closed, keeps it from being emptied and turned into a junction (`made_in`).
#[cfg(windows)]
fn keep_place(at: &Path) -> Result<(fs::File, fs::File), PortErr> {
    use std::os::windows::fs::OpenOptionsExt;
    use std::sync::atomic::{AtomicU64, Ordering};
    use windows::Win32::Storage::FileSystem::{DELETE, FILE_FLAG_DELETE_ON_CLOSE, FILE_GENERIC_WRITE};
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let pinned = pin(at)?;
    let mut open = fs::OpenOptions::new();
    open.write(true).create_new(true).access_mode(FILE_GENERIC_WRITE.0 | DELETE.0).share_mode(0).custom_flags(FILE_FLAG_DELETE_ON_CLOSE.0);
    let file = open.open(at.join(format!(".postbell-{}-{}.part", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed)))).map_err(failed)?;
    made_in(&file, at)?;
    Ok((pinned, file))
}

#[cfg(not(windows))]
fn keep_place(_: &Path) -> Result<(), PortErr> {
    Err(PortErr::new("POST_WRITE", "unsupported"))
}

#[cfg(windows)]
fn recycle(dir: &Path) -> Result<(), PortErr> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{FileOperation, IFileOperation, IShellItem, SHCreateItemFromParsingName, FOFX_RECYCLEONDELETE, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT};
    let shown = dir.display().to_string();
    // The shell takes no `\\?\` path.
    let shown = shown.strip_prefix(r"\\?\").unwrap_or(&shown).to_string();
    let done = std::thread::spawn(move || -> windows::core::Result<bool> {
        // SAFETY: COM is initialized for this thread before any call, every object is dropped before it is uninitialized,
        // and the string outlives the call that reads it.
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
            let run = || {
                let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)?;
                op.SetOperationFlags(FOFX_RECYCLEONDELETE | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT)?;
                let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(shown.as_str()), None)?;
                op.DeleteItem(&item, None)?;
                op.PerformOperations()?;
                Ok(op.GetAnyOperationsAborted()?.as_bool())
            };
            let r = run();
            CoUninitialize();
            r
        }
    });
    match done.join() {
        Ok(Ok(false)) if fs::symlink_metadata(dir).is_err() => Ok(()),
        Ok(Ok(_)) => Err(PortErr::new("POST_WRITE", "the folder was not moved to the Recycle Bin")),
        Ok(Err(e)) => Err(PortErr::new("POST_WRITE", e)),
        Err(_) => Err(PortErr::new("POST_WRITE", "the shell thread stopped")),
    }
}

#[cfg(not(windows))]
fn recycle(_: &Path) -> Result<(), PortErr> {
    Err(PortErr::new("POST_WRITE", "unsupported"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    struct Brand {
        root: TestDir,
        registry: Registry,
        folder: String,
    }

    fn brand(name: &str) -> Brand {
        let root = TestDir::new(name);
        let folder = root.display().to_string();
        let mut registry = Registry::default();
        registry.set(vec![folder.clone()]);
        Brand { root, registry, folder }
    }

    impl Brand {
        fn put(&self, dir: &str, name: &str, offset: u64, last: bool, bytes: &[u8]) -> Result<Option<Stamp>, PortErr> {
            put(&self.registry, &Part { folder: self.folder.clone(), dir: dir.into(), name: name.into(), offset, last }, bytes)
        }
        fn save(&self, dir: &str, manifest: &Value, previous: Option<&Stamp>) -> Result<(), PortErr> {
            save(&self.registry, &self.folder, dir, &manifest.to_string(), previous, None)
        }
        fn save_pages(&self, dir: &str, manifest: &Value, pages: &Value) -> Result<(), PortErr> {
            save(&self.registry, &self.folder, dir, &manifest.to_string(), Some(&self.stamp(dir)), Some(&pages.to_string()))
        }
        fn names(&self, dir: &str) -> Vec<String> {
            let mut n: Vec<String> = fs::read_dir(self.root.join(dir)).unwrap().flatten().map(|f| f.file_name().to_string_lossy().into_owned()).collect();
            n.sort();
            n
        }
        fn stamp(&self, dir: &str) -> Stamp {
            stamp_of(&fs::symlink_metadata(self.root.join(dir).join("manifest.json")).unwrap()).unwrap()
        }
    }

    fn manifest(id: &str, files: &[&str]) -> Value {
        json!({"schemaVersion": 2, "id": id, "brand": "initech", "files": files.iter().map(|f| json!({"path": f})).collect::<Vec<_>>()})
    }

    fn code<T: std::fmt::Debug>(r: Result<T, PortErr>) -> String {
        r.unwrap_err().code.to_string()
    }

    #[test]
    fn a_post_is_written_part_by_part_and_read_only_once_saved() {
        let b = brand("post-new");
        begin(&b.registry, &b.folder, "initech", "a").unwrap();
        assert_eq!(b.put("posts/a", "clip.mp4", 0, false, b"one").unwrap(), None);
        assert_eq!(b.names("posts/a"), [".clip.mp4.part", MARKER]);
        assert_eq!(code(b.put("posts/a", "clip.mp4", 2, true, b"two")), "POST_WRITE");
        let written = b.put("posts/a", "clip.mp4", 3, true, b"two").unwrap();
        assert_eq!(fs::read(b.root.join("posts/a/clip.mp4")).unwrap(), b"onetwo");
        assert!(packages::read(&b.registry, &b.folder).unwrap().is_empty());
        b.save("posts/a", &manifest("a", &["clip.mp4"]), None).unwrap();
        let scanned = packages::read(&b.registry, &b.folder).unwrap();
        assert_eq!(scanned.iter().map(|p| p.dir.as_str()).collect::<Vec<_>>(), ["posts/a"]);
        let clip = scanned[0].files.iter().find(|f| f.path == "clip.mp4").unwrap();
        assert_eq!(written, Some(Stamp { size: clip.size, modified_ms: clip.modified_ms }), "the stamp is the one the scan finds");
        assert_eq!(code(begin(&b.registry, &b.folder, "initech", "a")), "POST_EXISTS");
    }

    #[test]
    fn an_edit_never_replaces_a_listed_file_and_drops_what_is_no_longer_listed() {
        let b = brand("post-edit");
        begin(&b.registry, &b.folder, "initech", "a").unwrap();
        b.put("posts/a", "a.png", 0, true, b"old").unwrap();
        b.save("posts/a", &manifest("a", &["a.png"]), None).unwrap();
        fs::write(b.root.join("posts/a/postbell-decision.json"), "{}").unwrap();
        assert_eq!(code(b.put("posts/a", "a.png", 0, true, b"new")), "POST_EXISTS");
        b.put("posts/a", "b.png", 0, true, b"new").unwrap();
        // The same part again, after a save that failed, starts over.
        b.put("posts/a", "b.png", 0, true, b"newer").unwrap();
        let read = b.stamp("posts/a");
        assert_eq!(code(b.save("posts/a", &manifest("a", &["c.png"]), Some(&read))), "FILE_MISSING");
        assert_eq!(code(b.save("posts/a", &manifest("a", &["b.png"]), None)), "POST_CHANGED");
        assert_eq!(code(b.save("posts/a", &manifest("b", &["b.png"]), Some(&read))), "POST_INVALID");
        b.save("posts/a", &manifest("a", &["b.png"]), Some(&read)).unwrap();
        assert_eq!(b.names("posts/a"), ["b.png", "manifest.json", "postbell-decision.json", MARKER]);
        assert_eq!(fs::read(b.root.join("posts/a/b.png")).unwrap(), b"newer");
    }

    #[test]
    fn corrected_pages_are_saved_with_their_manifest_and_what_no_page_shows_any_more_goes() {
        const ID: &str = "0123456789abcdef";
        let b = brand("post-pages");
        let picture = |c: &str| format!("postbell-picture-{}.jpg", c.repeat(16));
        let set = |file: &str, picture: &str| json!({"look": {"logo": "postbell-logo.png"}, "pictures": [{"path": picture}], "pages": [{"file": file}]});
        let page = |n: u32| format!("page-{n}-{ID}.jpg");
        begin(&b.registry, &b.folder, "initech", "a").unwrap();
        b.put("posts/a", &page(1), 0, true, b"one").unwrap();
        b.put("posts/a", &picture("a"), 0, true, b"photo").unwrap();
        b.save("posts/a", &manifest("a", &[&page(1)]), None).unwrap();
        let before = set(&page(1), &picture("a")).to_string();
        fs::write(b.root.join("posts/a").join(mcp_pages::FILE), &before).unwrap();
        fs::write(b.root.join("posts/a/postbell-logo.png"), "logo").unwrap();

        // Nothing of a save that is refused stays in the pages file.
        b.put("posts/a", &page(2), 0, true, b"two").unwrap();
        let next = manifest("a", &[&page(2)]);
        for pages in [set(&page(1), &picture("a")), set(&page(2), "../a.jpg"), json!({})] {
            assert_eq!(code(b.save_pages("posts/a", &next, &pages)), "POST_INVALID", "{pages}");
        }
        let stale = Stamp { size: 1, modified_ms: 1 };
        assert_eq!(code(save(&b.registry, &b.folder, "posts/a", &next.to_string(), Some(&stale), Some(&set(&page(2), &picture("a")).to_string()))), "POST_CHANGED");
        assert_eq!(fs::read_to_string(b.root.join("posts/a").join(mcp_pages::FILE)).unwrap(), before);

        b.put("posts/a", &picture("b"), 0, true, b"other").unwrap();
        let pages = set(&page(2), &picture("b"));
        b.save_pages("posts/a", &next, &pages).unwrap();
        assert_eq!(b.names("posts/a"), ["manifest.json", &page(2), "postbell-logo.png", mcp_pages::FILE, &picture("b"), MARKER]);
        assert_eq!(fs::read_to_string(b.root.join("posts/a").join(mcp_pages::FILE)).unwrap(), pages.to_string());
    }

    #[test]
    fn a_new_post_of_pages_gets_the_logo_they_carry() {
        let b = brand("post-pages-new");
        let page = "page-1-0123456789abcdef.jpg";
        let picture = format!("postbell-picture-{}.jpg", "a".repeat(16));
        let pages = json!({"look": {"logo": "postbell-logo.png"}, "pictures": [{"path": picture}], "pages": [{"file": page}]}).to_string();
        begin(&b.registry, &b.folder, "initech", "a").unwrap();
        for name in [page, &picture] {
            b.put("posts/a", name, 0, true, b"image").unwrap();
        }
        let save = || save(&b.registry, &b.folder, "posts/a", &manifest("a", &[page]).to_string(), None, Some(&pages));
        assert_eq!(code(save()), "FILE_MISSING");
        assert_eq!(b.names("posts/a"), [page, &picture, MARKER]);
        fs::write(b.root.join("postbell-logo.png"), "logo").unwrap();
        save().unwrap();
        assert_eq!(b.names("posts/a"), ["manifest.json", page, "postbell-logo.png", mcp_pages::FILE, &picture, MARKER]);
        assert_eq!(fs::read(b.root.join("posts/a/postbell-logo.png")).unwrap(), b"logo");
    }

    #[test]
    fn a_new_post_cut_halfway_leaves_nothing() {
        let b = brand("post-cut");
        begin(&b.registry, &b.folder, "initech", "a").unwrap();
        b.put("posts/a", "a.png", 0, true, b"x").unwrap();
        b.put("posts/a", "b.png", 0, false, b"x").unwrap();
        discard(&b.registry, &b.folder, "posts/a").unwrap();
        assert!(b.names("posts").is_empty());
        begin(&b.registry, &b.folder, "initech", "a").unwrap();
        b.save("posts/a", &manifest("a", &[]), None).unwrap();
        assert_eq!(code(discard(&b.registry, &b.folder, "posts/a")), "FOLDER_NOT_REGISTERED");
    }

    #[test]
    fn only_a_post_written_here_is_touched() {
        let b = brand("post-other");
        for dir in ["week/a", "posts/other", "ai/other"] {
            fs::create_dir_all(b.root.join(dir)).unwrap();
            assert_eq!(code(b.save(dir, &manifest("other", &[]), None)), "FOLDER_NOT_REGISTERED", "{dir}");
            assert_eq!(code(remove(&b.registry, &b.folder, dir)), "FOLDER_NOT_REGISTERED", "{dir}");
        }
        fs::write(b.root.join("ai/other").join(mcp::MARKER), "{}").unwrap();
        b.save("ai/other", &manifest("other", &[]), None).unwrap();
        for id in ["..", "a/b", "A", "nul", "a.b", ""] {
            assert_eq!(code(begin(&b.registry, &b.folder, "initech", id)), "FOLDER_NOT_REGISTERED", "{id}");
        }
        begin(&b.registry, &b.folder, "initech", "a").unwrap();
        for name in ["../a.png", "a.exe", "manifest.json", "postbell-x.png", "a.png.exe", ".a.png", "a"] {
            assert_eq!(code(b.put("posts/a", name, 0, true, b"x")), "FOLDER_NOT_REGISTERED", "{name}");
        }
        assert_eq!(code(begin(&Registry::default(), &b.folder, "initech", "b")), "FOLDER_NOT_REGISTERED");
    }

    #[cfg(windows)]
    #[test]
    fn nothing_is_written_through_a_link() {
        let b = brand("post-link");
        let outside = TestDir::new("post-link-outside");
        let link = |at: &Path| assert!(std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(at).arg(&*outside).output().unwrap().status.success());
        link(&b.root.join("posts"));
        assert_eq!(code(begin(&b.registry, &b.folder, "initech", "a")), "FOLDER_NOT_REGISTERED");
        fs::remove_dir(b.root.join("posts")).unwrap();
        fs::write(outside.join(MARKER), "{}").unwrap();
        fs::create_dir(b.root.join("posts")).unwrap();
        link(&b.root.join("posts").join("a"));
        assert_eq!(code(b.put("posts/a", "a.png", 0, true, b"x")), "FOLDER_NOT_REGISTERED");
        assert_eq!(fs::read_dir(&*outside).unwrap().count(), 1);
        fs::write(outside.join("a.png"), "x").unwrap();
        begin(&b.registry, &b.folder, "initech", "b").unwrap();
        link(&b.root.join("posts").join("b").join("sub"));
        assert_eq!(code(b.save("posts/b", &manifest("b", &["sub/a.png"]), None)), "FILE_MISSING", "a listed file is not looked for through a link");
    }

    #[cfg(windows)]
    #[test]
    fn a_post_s_place_stays_the_same_folder_while_it_is_removed() {
        let b = brand("post-stay");
        begin(&b.registry, &b.folder, "initech", "a").unwrap();
        let (posts, away) = (fs::canonicalize(b.root.join("posts")).unwrap(), b.root.join("away"));
        let kept = keep_place(&posts).unwrap();
        drop(keep_place(&posts).unwrap());
        fs::rename(&posts, &away).unwrap_err();
        fs::rename(posts.join("a"), &away).unwrap();
        assert_eq!(b.names("posts").len(), 1, "with the post gone the folder is still not empty, so it cannot become a junction");
        drop(kept);
        assert!(b.names("posts").is_empty());
        fs::rename(&posts, b.root.join("posts-2")).unwrap();
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "leaves a folder in this computer's Recycle Bin"]
    fn a_removed_post_goes_to_the_recycle_bin() {
        let b = brand("post-bin");
        begin(&b.registry, &b.folder, "initech", "postbell-test-a").unwrap();
        b.save("posts/postbell-test-a", &manifest("postbell-test-a", &[]), None).unwrap();
        remove(&b.registry, &b.folder, "posts/postbell-test-a").unwrap();
        assert!(b.names("posts").is_empty());
    }
}
