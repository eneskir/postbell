//! Instagram page crops (plan 13, phase 6): the window crops a page on its canvas and the result is kept in the data
//! folder's `crops`, never in the package. `crops/index.json` names each crop by the source file's sha256, so a crop
//! finds its page again after a rescan, a rename or a move, and is lost when the file's bytes change.
use crate::decision::Stamp;
use crate::packages::{Failure, Hashed, Registry};
use crate::store::PortErr;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const DIR: &str = "crops";
const INDEX: &str = "index.json";
const VERSION: u32 = 1;
const MAX_INDEX_BYTES: u64 = 2 * 1024 * 1024;
/// The oldest crops go first past this many.
const MAX_CROPS: usize = 5000;
/// The largest page read for a crop and the largest cropped image kept, as the largest board image.
pub const MAX_IMAGE_BYTES: u64 = crate::board::MAX_IMAGE_BYTES;
/// A crop file no entry names is removed only after this long, so one just written before its entry stays.
const UNUSED_FOR: std::time::Duration = std::time::Duration::from_secs(24 * 3600);

/// A crop of the file whose sha256 is `source`: the rectangle in its pixels, and the stored image of exactly that size.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Crop {
    pub source: String,
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    pub file: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Index {
    version: u32,
    crops: Vec<Crop>,
}

/// The page a crop is made for, as the window names it: `path` in the package at `dir` of the brand folder `folder`, with
/// the file's stamp when the window drew it.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub folder: String,
    pub dir: String,
    pub path: String,
    pub stamp: Option<Stamp>,
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
}

/// A stored crop: `<16 hex digits>.<png|jpg>`, the only names served from or revealed in `crops`.
pub fn is_file_name(s: &str) -> bool {
    let Some((hash, ext)) = s.split_once('.') else { return false };
    hash.len() == 16 && hash.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) && ["png", "jpg"].contains(&ext)
}

fn is_sha256(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

fn folder(dir: &Path) -> PathBuf {
    dir.join(DIR)
}

/// The path of a stored crop, or None for any other name and for a file not there.
pub fn stored(dir: &Path, file: &str) -> Option<PathBuf> {
    let path = folder(dir).join(file);
    (is_file_name(file) && fs::symlink_metadata(&path).is_ok_and(|m| m.is_file())).then_some(path)
}

/// None when there is no index yet; an index that cannot be read is an error, which `find` reads as no crops.
fn read_index(dir: &Path) -> Result<Option<Index>, String> {
    let path = folder(dir).join(INDEX);
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
        Ok(m) if !m.is_file() => return Err("the index is not a file".into()),
        Ok(m) if m.len() > MAX_INDEX_BYTES => return Err("the index is larger than 2 MiB".into()),
        Ok(_) => {}
    }
    let mut text = String::new();
    fs::File::open(&path).and_then(|f| f.take(MAX_INDEX_BYTES + 1).read_to_string(&mut text)).map_err(|e| e.to_string())?;
    let index: Index = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let bad = index.crops.iter().any(|c| !is_sha256(&c.source) || !is_file_name(&c.file) || c.w == 0 || c.h == 0);
    if index.version != VERSION || bad {
        return Err(format!("not a version {VERSION} crop index"));
    }
    Ok(Some(index))
}

/// Writes a temp file in the same folder and renames it over `path`; a temp file left by a crash is swept a day later.
fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = path.with_file_name(format!(".{name}.{}.part", std::process::id()));
    let done = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .and_then(|mut f| f.write_all(bytes).and_then(|()| f.sync_all()))
        .and_then(|()| fs::rename(&tmp, path));
    if done.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    done
}

/// One writer of the index at a time; only the window writes crops.
static WRITING: Mutex<()> = Mutex::new(());

/// Replaces the index with `change` applied; an index that cannot be read is set aside as `index.broken.json` first.
fn change_index(dir: &Path, change: impl FnOnce(&mut Vec<Crop>)) -> Result<(), PortErr> {
    let fail = |e: std::io::Error| PortErr::new("CROP_WRITE", e);
    let _one = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    fs::create_dir_all(folder(dir)).map_err(fail)?;
    let mut crops = match read_index(dir) {
        Ok(i) => i.map(|i| i.crops).unwrap_or_default(),
        Err(_) => {
            fs::rename(folder(dir).join(INDEX), folder(dir).join("index.broken.json")).map_err(fail)?;
            Vec::new()
        }
    };
    change(&mut crops);
    let extra = crops.len().saturating_sub(MAX_CROPS);
    crops.drain(..extra);
    let text = serde_json::to_string_pretty(&Index { version: VERSION, crops }).map_err(|e| PortErr::new("CROP_WRITE", e))? + "\n";
    write_atomic(&folder(dir).join(INDEX), text.as_bytes()).map_err(fail)
}

/// The sha256 of the page file, which must be in the registered brand folder's package and still the one the window drew:
/// a crop follows its page's bytes, so one of an earlier picture would show in place of the new one.
fn source_of(registry: &Registry, t: &Target) -> Result<String, PortErr> {
    match crate::packages::hash_up_to(registry, &t.folder, &t.dir, std::slice::from_ref(&t.path), MAX_IMAGE_BYTES)?.pop() {
        Some(Hashed::File { sha256, size, modified_ms, .. }) if t.stamp == Some(Stamp { size, modified_ms }) => Ok(sha256),
        Some(Hashed::File { .. }) => Err(PortErr::new("FILE_CHANGED", &t.path)),
        Some(Hashed::Failed { failure: Failure::TooLarge, .. }) => Err(PortErr::new("CROP_IMAGE", "the page is larger than 40 MiB")),
        _ => Err(PortErr::new("FILE_MISSING", &t.path)),
    }
}

/// Keeps the cropped image for the page `t` names, replacing that file's earlier crop. The bytes must be a PNG or JPEG of
/// exactly the crop's size; they are stored under a name made from their content, so saving the same crop twice is one file.
pub fn put(dir: &Path, registry: &Registry, t: &Target, bytes: &[u8]) -> Result<Crop, PortErr> {
    let refused = |why: &str| Err(PortErr::new("CROP_IMAGE", why));
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return refused("the image is larger than 40 MiB");
    }
    let ext = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if bytes.starts_with(b"\xff\xd8") {
        "jpg"
    } else {
        return refused("not a PNG or JPEG image");
    };
    if t.w == 0 || t.h == 0 || t.x.checked_add(t.w).is_none() || t.y.checked_add(t.h).is_none() {
        return refused("the crop has no area");
    }
    if crate::mcp::image_size_of(bytes) != Some((u64::from(t.w), u64::from(t.h))) {
        return refused("the image is not the crop's size");
    }
    let source = source_of(registry, t)?;
    let file = format!("{}.{ext}", crate::board::fnv(bytes));
    let path = folder(dir).join(&file);
    fs::create_dir_all(folder(dir)).map_err(|e| PortErr::new("CROP_WRITE", e))?;
    if fs::symlink_metadata(&path).is_ok_and(|m| m.is_file() && m.len() == bytes.len() as u64) {
        // Kept again: its age restarts, so a sweep cannot take it before the index names it.
        let _ = fs::OpenOptions::new().write(true).open(&path).and_then(|f| f.set_modified(std::time::SystemTime::now()));
    } else {
        write_atomic(&path, bytes).map_err(|e| PortErr::new("CROP_WRITE", e))?;
    }
    let crop = Crop { source, x: t.x, y: t.y, w: t.w, h: t.h, file };
    let entry = crop.clone();
    change_index(dir, |crops| {
        crops.retain(|c| c.source != entry.source);
        crops.push(entry);
    })?;
    sweep(dir);
    Ok(crop)
}

/// Forgets the crop of the file whose sha256 is `source`; its image goes with a later sweep. None there is no error.
pub fn remove(dir: &Path, source: &str) -> Result<(), PortErr> {
    if !is_sha256(source) {
        return Err(PortErr::new("CROP_WRITE", "not a sha256"));
    }
    change_index(dir, |crops| crops.retain(|c| c.source != source))?;
    sweep(dir);
    Ok(())
}

/// Each path's crop, by the file's content; None for a file without one, missing or too large. An index that cannot be read has none.
pub fn find(dir: &Path, registry: &Registry, folder_: &str, pkg: &str, paths: &[String]) -> Result<Vec<Option<Crop>>, PortErr> {
    let hashed = crate::packages::hash_up_to(registry, folder_, pkg, paths, MAX_IMAGE_BYTES)?;
    let crops = read_index(dir).ok().flatten().map(|i| i.crops).unwrap_or_default();
    Ok(hashed
        .into_iter()
        .map(|h| match h {
            Hashed::File { sha256, .. } => crops.iter().find(|c| c.source == sha256).cloned(),
            Hashed::Failed { .. } => None,
        })
        .collect())
}

/// Removes, once a day old, the temp files a crash left and the crop images the index no longer names.
fn sweep(dir: &Path) {
    let Ok(list) = fs::read_dir(folder(dir)) else { return };
    // An index that cannot be read keeps every image: it may name any of them.
    let Ok(index) = read_index(dir) else { return };
    let used: std::collections::HashSet<String> = index.map(|i| i.crops.into_iter().map(|c| c.file).collect()).unwrap_or_default();
    for f in list.flatten() {
        let name = f.file_name().to_string_lossy().to_string();
        let old = f.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age > UNUSED_FOR);
        let stale = (name.starts_with('.') && name.ends_with(".part")) || (is_file_name(&name) && !used.contains(&name));
        if stale && old && f.file_type().is_ok_and(|t| t.is_file()) {
            let _ = fs::remove_file(f.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    // A PNG header of `w`×`h`: enough for the size check.
    fn png(w: u32, h: u32, fill: u8) -> Vec<u8> {
        let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        b.extend(w.to_be_bytes());
        b.extend(h.to_be_bytes());
        b.extend([8, 6, 0, 0, 0, fill]);
        b
    }

    fn stamp_of(file: &Path) -> Option<Stamp> {
        let m = fs::metadata(file).unwrap();
        Some(Stamp { size: m.len(), modified_ms: crate::packages::ms_since_epoch(m.modified().unwrap()) })
    }

    // brand/pkg/page.png in a registered brand folder.
    fn package(name: &str) -> (TestDir, Registry, Target) {
        let d = TestDir::new(&format!("crop-{name}"));
        fs::create_dir_all(d.join("brand").join("pkg")).unwrap();
        fs::write(d.join("brand").join("pkg").join("page.png"), png(100, 100, 1)).unwrap();
        let folder = d.join("brand").to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![folder.clone()]);
        let stamp = stamp_of(&d.join("brand").join("pkg").join("page.png"));
        let t = Target { folder, dir: "pkg".into(), path: "page.png".into(), stamp, x: 10, y: 0, w: 80, h: 100 };
        (d, r, t)
    }

    fn age(path: &Path, hours: u64) {
        let then = std::time::SystemTime::now() - std::time::Duration::from_secs(hours * 3600);
        fs::OpenOptions::new().write(true).open(path).unwrap().set_modified(then).unwrap();
    }

    #[test]
    fn a_crop_is_found_by_the_source_bytes_after_a_rename_and_lost_when_they_change() {
        let (d, r, t) = package("find");
        let data = d.join("data");
        let crop = put(&data, &r, &t, &png(80, 100, 7)).unwrap();
        assert_eq!((crop.x, crop.y, crop.w, crop.h), (10, 0, 80, 100));
        assert!(is_file_name(&crop.file) && crop.file.ends_with(".png"));
        assert_eq!(fs::read(data.join(DIR).join(&crop.file)).unwrap(), png(80, 100, 7));
        let pkg = d.join("brand").join("pkg");
        fs::rename(pkg.join("page.png"), pkg.join("moved.png")).unwrap();
        fs::write(pkg.join("other.png"), png(100, 100, 2)).unwrap();
        let paths = ["moved.png", "other.png", "gone.png"].map(String::from);
        assert_eq!(find(&data, &r, &t.folder, "pkg", &paths).unwrap(), vec![Some(crop.clone()), None, None]);
        // The package folder holds only what it held: nothing is written into it.
        let mut names: Vec<_> = fs::read_dir(&pkg).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names, ["moved.png", "other.png"]);
        fs::write(pkg.join("moved.png"), png(100, 100, 3)).unwrap();
        assert_eq!(find(&data, &r, &t.folder, "pkg", &paths[..1]).unwrap(), vec![None]);
    }

    #[test]
    fn a_new_crop_replaces_the_old_and_removing_forgets_it() {
        let (d, r, t) = package("replace");
        let data = d.join("data");
        let first = put(&data, &r, &t, &png(80, 100, 1)).unwrap();
        let second = put(&data, &r, &Target { x: 20, ..t.clone() }, &png(80, 100, 2)).unwrap();
        assert_ne!(first.file, second.file);
        assert_eq!(second.source, first.source);
        let paths = ["page.png".to_string()];
        assert_eq!(find(&data, &r, &t.folder, "pkg", &paths).unwrap(), vec![Some(second.clone())]);
        assert_eq!(read_index(&data).unwrap().unwrap().crops.len(), 1);
        remove(&data, &second.source).unwrap();
        assert_eq!(find(&data, &r, &t.folder, "pkg", &paths).unwrap(), vec![None]);
        assert_eq!(remove(&data, "../index").unwrap_err().code, "CROP_WRITE");
    }

    #[test]
    fn refuses_another_format_the_wrong_size_a_too_large_image_and_a_file_outside_the_brand_folder() {
        let (d, r, t) = package("refuse");
        let data = d.join("data");
        let code = |t: &Target, b: &[u8]| put(&data, &r, t, b).unwrap_err().code;
        assert_eq!(code(&t, b"GIF89a\x50\0\x64\0"), "CROP_IMAGE");
        assert_eq!(code(&t, b"RIFF\0\0\0\0WEBPVP8 "), "CROP_IMAGE");
        assert_eq!(code(&t, &png(80, 99, 1)), "CROP_IMAGE");
        assert_eq!(code(&Target { w: 0, h: 0, ..t.clone() }, &png(0, 0, 1)), "CROP_IMAGE");
        let mut big = png(80, 100, 1);
        big.resize(MAX_IMAGE_BYTES as usize + 1, 0);
        assert_eq!(code(&t, &big), "CROP_IMAGE");
        fs::write(d.join("brand").join("secret.png"), png(100, 100, 1)).unwrap();
        assert_eq!(code(&Target { path: "../secret.png".into(), ..t.clone() }, &png(80, 100, 1)), "FOLDER_NOT_REGISTERED");
        assert_eq!(code(&Target { dir: "..".into(), path: "secret.png".into(), ..t.clone() }, &png(80, 100, 1)), "FOLDER_NOT_REGISTERED");
        assert_eq!(code(&Target { path: "missing.png".into(), ..t.clone() }, &png(80, 100, 1)), "FILE_MISSING");
        let outside = d.join("outside");
        fs::create_dir_all(outside.join("pkg")).unwrap();
        fs::write(outside.join("pkg").join("page.png"), png(100, 100, 1)).unwrap();
        assert_eq!(code(&Target { folder: outside.to_string_lossy().into_owned(), ..t.clone() }, &png(80, 100, 1)), "FOLDER_NOT_REGISTERED");
        assert!(!data.join(DIR).join(INDEX).exists(), "nothing refused is recorded");
    }

    #[test]
    fn a_crop_of_a_page_that_changed_since_it_was_drawn_is_refused() {
        let (d, r, t) = package("changed");
        let data = d.join("data");
        let page = d.join("brand").join("pkg").join("page.png");
        fs::write(&page, png(100, 100, 2)).unwrap();
        age(&page, 1);
        assert_eq!(put(&data, &r, &t, &png(80, 100, 1)).unwrap_err().code, "FILE_CHANGED");
        assert_eq!(put(&data, &r, &Target { stamp: None, ..t.clone() }, &png(80, 100, 1)).unwrap_err().code, "FILE_CHANGED");
        assert!(!data.join(DIR).join(INDEX).exists());
        put(&data, &r, &Target { stamp: stamp_of(&page), ..t }, &png(80, 100, 1)).unwrap();
    }

    #[test]
    fn a_page_over_the_image_limit_gets_no_crop_and_the_others_keep_theirs() {
        let (d, r, t) = package("large-page");
        let data = d.join("data");
        let crop = put(&data, &r, &t, &png(80, 100, 1)).unwrap();
        let huge = d.join("brand").join("pkg").join("huge.png");
        fs::write(&huge, png(100, 100, 1)).unwrap();
        let size = |n: u64| fs::OpenOptions::new().write(true).open(&huge).unwrap().set_len(n).unwrap();
        size(MAX_IMAGE_BYTES);
        let large = Target { path: "huge.png".into(), stamp: stamp_of(&huge), ..t.clone() };
        let edge = put(&data, &r, &large, &png(80, 100, 2)).unwrap();
        let paths = ["huge.png", "page.png"].map(String::from);
        assert_eq!(find(&data, &r, &t.folder, "pkg", &paths).unwrap(), vec![Some(edge), Some(crop.clone())]);
        size(MAX_IMAGE_BYTES + 1);
        assert_eq!(put(&data, &r, &large, &png(80, 100, 3)).unwrap_err().code, "CROP_IMAGE");
        assert_eq!(find(&data, &r, &t.folder, "pkg", &paths).unwrap(), vec![None, Some(crop)]);
    }

    #[test]
    fn only_stored_names_resolve() {
        let d = TestDir::new("crop-stored");
        fs::create_dir_all(d.join(DIR)).unwrap();
        fs::write(d.join(DIR).join("0123456789abcdef.jpg"), "x").unwrap();
        fs::write(d.join("store.json"), "{}").unwrap();
        assert_eq!(stored(&d, "0123456789abcdef.jpg"), Some(d.join(DIR).join("0123456789abcdef.jpg")));
        for bad in ["fedcba9876543210.jpg", "../store.json", "..\\store.json", "0123456789abcdef.gif", "index.json", "0123456789ABCDEF.jpg", ""] {
            assert_eq!(stored(&d, bad), None, "{bad}");
        }
    }

    #[test]
    fn a_sweep_takes_day_old_temp_files_and_unnamed_crops_and_keeps_the_rest() {
        let (d, r, t) = package("sweep");
        let data = d.join("data");
        let kept = put(&data, &r, &t, &png(80, 100, 1)).unwrap();
        let crops = data.join(DIR);
        for (name, hours) in [(".index.json.1.part", 30), (".fresh.json.1.part", 1), ("00000000000000aa.png", 30), ("00000000000000bb.png", 1), ("notes.txt", 30)] {
            fs::write(crops.join(name), "x").unwrap();
            age(&crops.join(name), hours);
        }
        age(&crops.join(&kept.file), 30);
        remove(&data, "0".repeat(64).as_str()).unwrap();
        let mut left: Vec<_> = fs::read_dir(&crops).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        left.sort();
        let mut want = vec![".fresh.json.1.part".to_string(), "00000000000000bb.png".into(), INDEX.into(), "notes.txt".into(), kept.file.clone()];
        want.sort();
        assert_eq!(left, want);
    }

    #[test]
    fn an_unreadable_index_finds_nothing_and_is_set_aside_by_the_next_crop() {
        let (d, r, t) = package("broken");
        let data = d.join("data");
        fs::create_dir_all(data.join(DIR)).unwrap();
        fs::write(data.join(DIR).join(INDEX), "{not json").unwrap();
        assert_eq!(find(&data, &r, &t.folder, "pkg", &["page.png".to_string()]).unwrap(), vec![None]);
        let crop = put(&data, &r, &t, &png(80, 100, 1)).unwrap();
        assert_eq!(fs::read_to_string(data.join(DIR).join("index.broken.json")).unwrap(), "{not json");
        assert_eq!(find(&data, &r, &t.folder, "pkg", &["page.png".to_string()]).unwrap(), vec![Some(crop)]);
    }
}
