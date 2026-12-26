//! Boards (plan 12): free idea cards and frames, one JSON file per board in the data folder's `boards`, written by the
//! window and by `postbell --mcp`. Mirrors `src/core/board.ts`: the same shape and limits, checked on every write, so
//! neither writer can leave a file the other refuses. Images are copied into `boards/files`, named by their content.
use crate::store::PortErr;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const DIR: &str = "boards";
pub const GENERAL: &str = "general";
/// Version 2 adds `post` to cards and frames; version 1 files are read and written back as version 2.
const VERSION: u32 = 2;
const MAX_BYTES: u64 = 2 * 1024 * 1024;
pub const MAX_CARDS: usize = 500;
pub const MAX_FRAMES: usize = 100;
pub const MAX_IMAGES: usize = 300;
/// The largest image kept on a board: a big photo, never a video.
pub const MAX_IMAGE_BYTES: u64 = 40 * 1024 * 1024;
/// The most pixels an image kept on a board may have: a small file can hold an image of gigabytes once it is drawn. An A0
/// poster at 300 dpi has 139 million.
pub const MAX_PIXELS: u64 = 150_000_000;
const IMAGE_SIDE: (f64, f64) = (16.0, 8000.0);
pub const FILES: &str = "files";
/// An image file no board names is removed only after this long, so one just added before its board is written stays, and
/// one just taken off a board is still there for an undo or a paste.
const UNUSED_FOR: std::time::Duration = std::time::Duration::from_secs(24 * 3600);
pub const MAX_TEXT: usize = 2000;
pub const MAX_TITLE: usize = 120;
const COORD: f64 = 100_000.0;
const CARD_W: (f64, f64) = (120.0, 640.0);
const FRAME_SIDE: (f64, f64) = (160.0, 8000.0);
pub const CARD_WIDTH: f64 = 240.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum By {
    User,
    Ai,
}

/// A card's or frame's label color, as `COLORS` in `src/core/board.ts` lists them; none when absent.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Color {
    Red,
    Yellow,
    Green,
    Purple,
}

/// An optional field that is there must hold a value: board.ts refuses a `null`, so this side does too.
fn present<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

/// A post asked for from a card or frame (`PostRequest` in board.ts): requested until `create_post` writes it, then made,
/// naming the brand and the post.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "lowercase", deny_unknown_fields)]
pub enum PostRequest {
    // A struct variant: serde lets a unit variant of a tagged enum carry unknown fields.
    Requested {},
    Made { brand: String, post: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Card {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub text: String,
    pub by: By,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    pub color: Option<Color>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    pub post: Option<PostRequest>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Frame {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    pub color: Option<Color>,
    #[serde(default, skip_serializing_if = "Option::is_none", deserialize_with = "present")]
    pub post: Option<PostRequest>,
}

/// An image placed on the board; `file` names a file in `boards/files`. `flip` mirrors it left to right.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Image {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub file: String,
    pub flip: bool,
    pub by: By,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Board {
    pub version: u32,
    pub cards: Vec<Card>,
    pub frames: Vec<Frame>,
    pub images: Vec<Image>,
}

impl Default for Board {
    fn default() -> Self {
        Board { version: VERSION, cards: vec![], frames: vec![], images: vec![] }
    }
}

/// An image file as stored: `<16 hex digits>.<png|jpg|webp|gif>`.
pub fn is_file_name(s: &str) -> bool {
    let Some((hash, ext)) = s.split_once('.') else { return false };
    hash.len() == 16 && hash.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) && ["png", "jpg", "webp", "gif"].contains(&ext)
}

#[derive(Debug, Serialize)]
pub struct Stored {
    pub file: String,
    pub width: u64,
    pub height: u64,
}

/// 16 hex digits of the content's SHA-256: a weaker hash would let a made-up image take another one's place.
fn content_name(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut hex = format!("{:x}", Sha256::digest(bytes));
    hex.truncate(16);
    hex
}

/// Keeps an image's bytes under `boards/files`, named by their content, so the same image added twice is one file.
pub fn put_image(dir: &Path, bytes: &[u8]) -> Result<Stored, PortErr> {
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(PortErr::new("BOARD_IMAGE", "the image is larger than 40 MiB"));
    }
    let ext = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if bytes.starts_with(b"\xff\xd8") {
        "jpg"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "webp"
    } else if bytes.starts_with(b"GIF8") {
        "gif"
    } else {
        return Err(PortErr::new("BOARD_IMAGE", "not a PNG, JPEG, WebP or GIF image"));
    };
    let (width, height) = crate::mcp::image_size_of(bytes).ok_or_else(|| PortErr::new("BOARD_IMAGE", "the image's size cannot be read"))?;
    if width.saturating_mul(height) > MAX_PIXELS {
        return Err(PortErr::new("BOARD_IMAGE", format!("the image has more than {} megapixels", MAX_PIXELS / 1_000_000)));
    }
    let file = format!("{}.{ext}", content_name(bytes));
    let folder = dir.join(DIR).join(FILES);
    let fail = |e: std::io::Error| PortErr::new("BOARD_WRITE", e);
    fs::create_dir_all(&folder).map_err(fail)?;
    let path = folder.join(&file);
    if fs::symlink_metadata(&path).is_ok_and(|m| m.is_file() && m.len() == bytes.len() as u64) {
        // Before the board that names it is written.
        keep(&path);
    } else {
        let tmp = folder.join(format!(".{file}.{}.part", std::process::id()));
        let done = fs::OpenOptions::new().write(true).create_new(true).open(&tmp).and_then(|mut f| f.write_all(bytes).and_then(|()| f.sync_all())).and_then(|()| fs::rename(&tmp, &path));
        if done.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        done.map_err(fail)?;
    }
    Ok(Stored { file, width, height })
}

/// Starts the image file's `UNUSED_FOR` again, so a sweep cannot take it before then.
fn keep(path: &Path) {
    let _ = fs::OpenOptions::new().write(true).open(path).and_then(|f| f.set_modified(std::time::SystemTime::now()));
}

/// A temp file a crash or a failed rename left behind; a day old, so no writer still uses it.
pub(crate) fn left_behind(f: &fs::DirEntry) -> bool {
    let name = f.file_name().to_string_lossy().to_string();
    let old = f.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age > UNUSED_FOR);
    name.starts_with('.') && name.ends_with(".part") && old && f.file_type().is_ok_and(|t| t.is_file())
}

/// Removes image files no board names any more, once they are older than `UNUSED_FOR`.
fn sweep(dir: &Path) {
    let boards = dir.join(DIR);
    for folder in [boards.clone(), boards.join(FILES)] {
        for f in fs::read_dir(&folder).into_iter().flatten().flatten() {
            if left_behind(&f) {
                let _ = fs::remove_file(f.path());
            }
        }
    }
    let Ok(list) = fs::read_dir(&boards) else { return };
    let mut used = std::collections::HashSet::new();
    for e in list.flatten() {
        let p = e.path();
        if p.extension().and_then(|x| x.to_str()) != Some("json") || !e.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        // A board that cannot be read keeps every file: it may name any of them.
        let Some(b) = fs::read_to_string(&p).ok().and_then(|t| parse(&t).ok()) else { return };
        used.extend(b.images.into_iter().map(|i| i.file));
    }
    let Ok(files) = fs::read_dir(boards.join(FILES)) else { return };
    for f in files.flatten() {
        let name = f.file_name().to_string_lossy().to_string();
        let old = f.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age > UNUSED_FOR);
        if is_file_name(&name) && !used.contains(&name) && old && f.file_type().is_ok_and(|t| t.is_file()) {
            let _ = fs::remove_file(f.path());
        }
    }
}

/// The file as read: no text when the board was never written. `rev` names this text for the next write.
#[derive(Debug, Serialize)]
pub struct Text {
    pub text: Option<String>,
    pub rev: Option<String>,
}

/// `general`, or a brand id from the store (`SLUG` in `src/core/store.ts`); nothing else names a file.
pub fn file(dir: &Path, board: &str) -> Result<PathBuf, PortErr> {
    let name = if board == GENERAL {
        "general.json".to_string()
    } else if crate::mcp::is_key(board, 40) {
        format!("brand-{board}.json")
    } else {
        return Err(PortErr::new("BOARD_NAME", format!("no board {board:?}")));
    };
    Ok(dir.join(DIR).join(name))
}

pub fn is_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 40 && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

fn within(v: f64, min: f64, max: f64) -> bool {
    v.is_finite() && v >= min && v <= max
}

fn check_post(id: &str, post: Option<&PostRequest>) -> Result<(), String> {
    match post {
        Some(PostRequest::Made { brand, post }) if !crate::mcp::is_key(brand, 40) || !crate::mcp::is_key(post, 80) => Err(format!("{id} links to no post: brand {brand:?}, post {post:?}")),
        _ => Ok(()),
    }
}

pub fn check(b: &Board) -> Result<(), String> {
    if b.version != 1 && b.version != VERSION {
        return Err(format!("version {} is not 1 or {VERSION}", b.version));
    }
    if b.cards.len() > MAX_CARDS || b.frames.len() > MAX_FRAMES || b.images.len() > MAX_IMAGES {
        return Err(format!("at most {MAX_CARDS} cards, {MAX_FRAMES} frames and {MAX_IMAGES} images"));
    }
    let mut ids = std::collections::HashSet::new();
    for c in &b.cards {
        if !is_id(&c.id) || !ids.insert(c.id.as_str()) {
            return Err(format!("card id {:?} is not a unique id", c.id));
        }
        if !within(c.x, -COORD, COORD) || !within(c.y, -COORD, COORD) || !within(c.w, CARD_W.0, CARD_W.1) {
            return Err(format!("card {} is out of the board", c.id));
        }
        if c.text.chars().count() > MAX_TEXT {
            return Err(format!("card {} is longer than {MAX_TEXT} characters", c.id));
        }
        check_post(&c.id, c.post.as_ref())?;
    }
    for f in &b.frames {
        if !is_id(&f.id) || !ids.insert(f.id.as_str()) {
            return Err(format!("frame id {:?} is not a unique id", f.id));
        }
        if !within(f.x, -COORD, COORD) || !within(f.y, -COORD, COORD) || !within(f.w, FRAME_SIDE.0, FRAME_SIDE.1) || !within(f.h, FRAME_SIDE.0, FRAME_SIDE.1) {
            return Err(format!("frame {} is out of the board", f.id));
        }
        if f.title.chars().count() > MAX_TITLE {
            return Err(format!("frame {} has a title longer than {MAX_TITLE} characters", f.id));
        }
        check_post(&f.id, f.post.as_ref())?;
    }
    for i in &b.images {
        if !is_id(&i.id) || !ids.insert(i.id.as_str()) {
            return Err(format!("image id {:?} is not a unique id", i.id));
        }
        if !within(i.x, -COORD, COORD) || !within(i.y, -COORD, COORD) || !within(i.w, IMAGE_SIDE.0, IMAGE_SIDE.1) || !within(i.h, IMAGE_SIDE.0, IMAGE_SIDE.1) {
            return Err(format!("image {} is out of the board", i.id));
        }
        if !is_file_name(&i.file) {
            return Err(format!("image {} names no stored file", i.id));
        }
    }
    Ok(())
}

pub fn parse(text: &str) -> Result<Board, String> {
    let b: Board = serde_json::from_str(text).map_err(|e| e.to_string())?;
    check(&b)?;
    Ok(b)
}

/// FNV-1a: the same in the window and in the MCP process, and it changes with any edit, even one that keeps the size
/// and lands in the same millisecond.
pub(crate) fn fnv(bytes: &[u8]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

fn rev(text: &str) -> String {
    fnv(text.as_bytes())
}

pub fn read(dir: &Path, board: &str) -> Result<Text, PortErr> {
    let path = file(dir, board)?;
    let fail = |e: std::io::Error| PortErr::new("BOARD_READ", e);
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Text { text: None, rev: None }),
        Err(e) => return Err(fail(e)),
        Ok(m) if !m.is_file() => return Err(PortErr::new("BOARD_READ", "the board is not a file")),
        Ok(m) if m.len() > MAX_BYTES => return Err(PortErr::new("BOARD_READ", "the board is larger than 2 MiB")),
        Ok(_) => {}
    }
    let mut bytes = Vec::new();
    fs::File::open(&path).map_err(fail)?.take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(fail)?;
    let text = String::from_utf8(bytes).map_err(|_| PortErr::new("BOARD_READ", "the board is not UTF-8"))?;
    let r = rev(&text);
    Ok(Text { text: Some(text), rev: Some(r) })
}

/// One writer at a time: the mutex within this process, a lock on `boards/.lock` between the window and `postbell --mcp`.
static WRITING: Mutex<()> = Mutex::new(());

/// Replaces the board when it is still the text named by `previous` (None: no board yet), and returns the new `rev`.
pub fn write(dir: &Path, board: &str, text: &str, previous: Option<&str>) -> Result<String, PortErr> {
    if text.len() as u64 > MAX_BYTES {
        return Err(PortErr::new("BOARD_WRITE", "the board is larger than 2 MiB"));
    }
    let next = parse(text).map_err(|e| PortErr::new("BOARD_INVALID", e))?;
    let path = file(dir, board)?;
    let _one = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let fail = |e: std::io::Error| PortErr::new("BOARD_WRITE", e);
    let folder = dir.join(DIR);
    fs::create_dir_all(&folder).map_err(fail)?;
    let lock = fs::OpenOptions::new().create(true).truncate(false).write(true).open(folder.join(".lock")).map_err(fail)?;
    lock.lock().map_err(fail)?;
    let now = read(dir, board)?;
    if now.rev.as_deref() != previous {
        return Err(PortErr::new("BOARD_CHANGED", "the board changed since it was read"));
    }
    let tmp = folder.join(format!(".{board}.{}.part", std::process::id()));
    let done = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .and_then(|mut f| f.write_all(text.as_bytes()).and_then(|()| f.sync_all()))
        .and_then(|()| fs::rename(&tmp, &path));
    if done.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    done.map_err(fail)?;
    let before = now.text.and_then(|t| parse(&t).ok()).unwrap_or_default();
    for gone in before.images.iter().filter(|i| next.images.iter().all(|n| n.file != i.file)) {
        keep(&folder.join(FILES).join(&gone.file));
    }
    sweep(dir);
    Ok(rev(text))
}

/// Deletes the board, as when its brand is removed; its images stay for `UNUSED_FOR`, as a copied one can still be
/// pasted on another board.
pub fn remove(dir: &Path, board: &str) -> Result<(), PortErr> {
    let path = file(dir, board)?;
    let _one = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let fail = |e: std::io::Error| PortErr::new("BOARD_WRITE", e);
    let folder = dir.join(DIR);
    if !folder.is_dir() {
        return Ok(());
    }
    let lock = fs::OpenOptions::new().create(true).truncate(false).write(true).open(folder.join(".lock")).map_err(fail)?;
    lock.lock().map_err(fail)?;
    let before = read(dir, board).ok().and_then(|t| t.text).and_then(|t| parse(&t).ok()).unwrap_or_default();
    match fs::remove_file(&path) {
        Err(e) if e.kind() != ErrorKind::NotFound => return Err(fail(e)),
        _ => {}
    }
    for gone in &before.images {
        keep(&folder.join(FILES).join(&gone.file));
    }
    sweep(dir);
    Ok(())
}

/// Reads, changes and writes the board, again from the top when the window wrote in between.
pub fn edit<T>(dir: &Path, board: &str, mut change: impl FnMut(&mut Board) -> Result<T, String>) -> Result<T, String> {
    for _ in 0..5 {
        let t = read(dir, board).map_err(|e| e.detail)?;
        let mut b = match &t.text {
            Some(text) => parse(text).map_err(|e| format!("the board file cannot be read: {e}"))?,
            None => Board::default(),
        };
        let out = change(&mut b)?;
        b.version = VERSION;
        check(&b)?;
        let text = serde_json::to_string_pretty(&b).map_err(|e| e.to_string())? + "\n";
        match write(dir, board, &text, t.rev.as_deref()) {
            Ok(_) => return Ok(out),
            Err(e) if e.code == "BOARD_CHANGED" => continue,
            Err(e) => return Err(e.detail),
        }
    }
    Err("the board keeps changing in Postbell: try again".into())
}

/// A frame holds a card or image whose top middle point is inside it; the smallest such frame wins (`holderOf` in board.ts).
pub fn holder_at(b: &Board, x: f64, y: f64, w: f64) -> Option<&Frame> {
    let x = x + w / 2.0;
    // Of equal frames the last, which the window draws on top: `.rev()` because `min_by` keeps the first of equals.
    b.frames.iter().rev().filter(|f| x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h).min_by(|p, q| (p.w * p.h).total_cmp(&(q.w * q.h)))
}

pub fn holder<'a>(b: &'a Board, c: &Card) -> Option<&'a Frame> {
    holder_at(b, c.x, c.y, c.w)
}

/// The frame a frame sits in: the smallest larger one its top middle point is inside, as `parentOf` in core/board.ts.
pub fn parent_of<'a>(b: &'a Board, g: &Frame) -> Option<&'a Frame> {
    let x = g.x + g.w / 2.0;
    b.frames.iter().rev().filter(|f| f.w * f.h > g.w * g.h && x >= f.x && x <= f.x + f.w && g.y >= f.y && g.y <= f.y + f.h).min_by(|p, q| (p.w * p.h).total_cmp(&(q.w * q.h)))
}

/// What a frame holds, all the way down: the ids of its cards, images and the frames in it, with what those hold.
pub fn held_by(b: &Board, id: &str) -> std::collections::HashSet<String> {
    let mut all = std::collections::HashSet::new();
    let mut open = vec![id.to_string()];
    while let Some(f) = open.pop() {
        all.extend(b.cards.iter().filter(|c| holder(b, c).is_some_and(|h| h.id == f)).map(|c| c.id.clone()));
        all.extend(b.images.iter().filter(|m| holder_at(b, m.x, m.y, m.w).is_some_and(|h| h.id == f)).map(|m| m.id.clone()));
        for g in &b.frames {
            if !all.contains(&g.id) && g.id != id && parent_of(b, g).is_some_and(|p| p.id == f) {
                all.insert(g.id.clone());
                open.push(g.id.clone());
            }
        }
    }
    all
}

/// A new id that no card or frame uses: `<prefix>-<n>`.
pub fn new_id(b: &Board, prefix: &str) -> String {
    (1..).map(|n| format!("{prefix}-{n}")).find(|id| !b.cards.iter().any(|c| &c.id == id) && !b.frames.iter().any(|f| &f.id == id) && !b.images.iter().any(|i| &i.id == id)).unwrap_or_default()
}

/// Where a new card goes: in the frame's next free cell, or right of everything on the board.
pub fn place(b: &Board, frame: Option<&Frame>) -> (f64, f64) {
    const GAP: f64 = 16.0;
    const ROW: f64 = 140.0;
    match frame {
        Some(f) => {
            let cols = (((f.w - GAP) / (CARD_WIDTH + GAP)).floor() as usize).max(1);
            let inside = |x: f64, y: f64, w: f64| holder_at(b, x, y, w).is_some_and(|h| h.id == f.id);
            let held = b.cards.iter().filter(|c| inside(c.x, c.y, c.w)).count() + b.images.iter().filter(|i| inside(i.x, i.y, i.w)).count();
            ((f.x + GAP + (held % cols) as f64 * (CARD_WIDTH + GAP)).round(), (f.y + 48.0 + (held / cols) as f64 * ROW).round())
        }
        None => {
            let right = b.cards.iter().map(|c| c.x + c.w).chain(b.frames.iter().map(|f| f.x + f.w)).chain(b.images.iter().map(|i| i.x + i.w)).fold(f64::NEG_INFINITY, f64::max);
            if right.is_finite() { ((right + 40.0).round(), 0.0) } else { (0.0, 0.0) }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    fn card(id: &str, x: f64, y: f64) -> Card {
        Card { id: id.into(), x, y, w: CARD_WIDTH, text: "idea".into(), by: By::User, color: None, post: None }
    }

    #[test]
    fn board_names_are_general_or_a_brand_id() {
        let d = Path::new("C:/data");
        assert!(file(d, "general").unwrap().ends_with("boards/general.json"));
        assert!(file(d, "initech").unwrap().ends_with("boards/brand-initech.json"));
        for bad in ["", "../x", "Initech", "a/b", "a..b", &"a".repeat(41)] {
            assert_eq!(file(d, bad).unwrap_err().code, "BOARD_NAME", "{bad}");
        }
    }

    #[test]
    fn a_write_needs_the_board_it_read() {
        let d = TestDir::new("board-write");
        assert!(read(&d, "general").unwrap().text.is_none());
        let one = serde_json::to_string(&Board { cards: vec![card("a", 0.0, 0.0)], ..Board::default() }).unwrap();
        let r1 = write(&d, "general", &one, None).unwrap();
        assert_eq!(write(&d, "general", &one, None).unwrap_err().code, "BOARD_CHANGED");
        let two = one.replace("idea", "idee");
        let r2 = write(&d, "general", &two, Some(&r1)).unwrap();
        assert_ne!(r1, r2);
        assert_eq!(write(&d, "general", &one, Some(&r1)).unwrap_err().code, "BOARD_CHANGED");
        assert_eq!(read(&d, "general").unwrap().text.as_deref(), Some(two.as_str()));
        assert_eq!(write(&d, "general", "{\"version\":1}", Some(&r2)).unwrap_err().code, "BOARD_INVALID");
    }

    #[test]
    fn a_removed_board_is_gone_and_a_missing_one_is_no_error() {
        let d = TestDir::new("board-remove");
        remove(&d, "initech").unwrap();
        let one = serde_json::to_string(&Board { cards: vec![card("a", 0.0, 0.0)], ..Board::default() }).unwrap();
        write(&d, "initech", &one, None).unwrap();
        write(&d, "general", &one, None).unwrap();
        remove(&d, "initech").unwrap();
        assert!(read(&d, "initech").unwrap().text.is_none());
        assert!(read(&d, "general").unwrap().text.is_some());
        remove(&d, "initech").unwrap();
        assert_eq!(remove(&d, "../x").unwrap_err().code, "BOARD_NAME");
    }

    #[test]
    fn a_day_old_temp_file_goes_with_the_sweep() {
        let d = TestDir::new("board-parts");
        let files = d.join(DIR).join(FILES);
        fs::create_dir_all(&files).unwrap();
        let day_ago = std::time::SystemTime::now() - UNUSED_FOR - std::time::Duration::from_secs(60);
        for (path, old) in [(d.join(DIR).join(".general.1.part"), true), (files.join(".0123456789abcdef.png.1.part"), true), (files.join(".fedcba9876543210.png.2.part"), false)] {
            fs::write(&path, "x").unwrap();
            if old {
                fs::OpenOptions::new().write(true).open(&path).unwrap().set_modified(day_ago).unwrap();
            }
        }
        remove(&d, "initech").unwrap();
        assert!(!d.join(DIR).join(".general.1.part").exists());
        assert!(!files.join(".0123456789abcdef.png.1.part").exists());
        assert!(files.join(".fedcba9876543210.png.2.part").exists());
    }

    #[test]
    fn broken_boards_are_refused() {
        let ok = Board { cards: vec![card("a", 0.0, 0.0)], ..Board::default() };
        let bad = |f: &dyn Fn(&mut Board)| {
            let mut b = ok.clone();
            f(&mut b);
            check(&b).is_err()
        };
        assert!(check(&ok).is_ok());
        assert!(bad(&|b| b.version = 3));
        assert!(!bad(&|b| b.version = 1));
        assert!(bad(&|b| b.cards[0].x = f64::NAN));
        assert!(bad(&|b| b.cards[0].x = 1e9));
        assert!(bad(&|b| b.cards[0].id = "../a".into()));
        assert!(bad(&|b| b.cards[0].text = "x".repeat(MAX_TEXT + 1)));
        assert!(bad(&|b| b.cards.push(card("a", 1.0, 1.0))));
        assert!(bad(&|b| b.frames.push(Frame { id: "a".into(), x: 0.0, y: 0.0, w: 400.0, h: 300.0, title: String::new(), color: None, post: None })));
        assert!(parse(r#"{"version":1,"cards":[],"frames":[],"images":[],"extra":1}"#).is_err());
        assert!(parse(r#"{"version":2,"cards":[{"id":"a","x":0,"y":0,"w":240,"text":"i","by":"user","color":null}],"frames":[],"images":[]}"#).is_err(), "a null color, as board.ts");
        let image = Image { id: "i".into(), x: 0.0, y: 0.0, w: 100.0, h: 80.0, file: "0123456789abcdef.png".into(), flip: false, by: By::User };
        assert!(!bad(&|b| b.images.push(image.clone())));
        assert!(bad(&|b| b.images.push(Image { file: "../store.json".into(), ..image.clone() })));
        assert!(bad(&|b| b.images.push(Image { file: "0123456789abcdef.exe".into(), ..image.clone() })));
        assert!(bad(&|b| b.images.push(Image { w: 1e6, ..image.clone() })));
    }

    #[test]
    fn a_version_1_board_is_read_and_written_back_as_version_2() {
        let d = TestDir::new("board-v1");
        let v1 = r#"{"version":1,"cards":[{"id":"a","x":0,"y":0,"w":240,"text":"idea","by":"user"}],"frames":[],"images":[]}"#;
        write(&d, "general", v1, None).unwrap();
        edit(&d, "general", |_| Ok(())).unwrap();
        let b = parse(&read(&d, "general").unwrap().text.unwrap()).unwrap();
        assert_eq!((b.version, b.cards.len()), (2, 1));
    }

    #[test]
    fn a_broken_post_request_refuses_the_file() {
        let with = |post: &str| format!(r#"{{"version":2,"cards":[{{"id":"a","x":0,"y":0,"w":240,"text":"idea","by":"user","post":{post}}}],"frames":[],"images":[]}}"#);
        assert_eq!(parse(&with(r#"{"state":"requested"}"#)).unwrap().cards[0].post, Some(PostRequest::Requested {}));
        assert!(parse(&with(r#"{"state":"made","brand":"initech","post":"week-1"}"#)).is_ok());
        for bad in [r#"{"state":"done"}"#, r#"{"state":"requested","post":"x"}"#, r#"{"state":"made","post":"x"}"#, r#"{"state":"made","brand":"initech","post":"../x"}"#, r#"{"state":"made","brand":"Initech","post":"x"}"#, "null", r#""requested""#] {
            assert!(parse(&with(bad)).is_err(), "{bad}");
        }
    }

    /// `src/core/board.ts` reads the same file in `board.test.ts`; both must agree on it, version included.
    #[test]
    fn the_shared_board_file_reads_as_board_ts_reads_it() {
        let b = parse(include_str!("../../src/core/board.fixture.json")).unwrap();
        assert_eq!(b.version, VERSION);
        let posts: Vec<(&str, Option<&PostRequest>)> = b.cards.iter().map(|c| (c.id.as_str(), c.post.as_ref())).chain(b.frames.iter().map(|f| (f.id.as_str(), f.post.as_ref()))).collect();
        let made = PostRequest::Made { brand: "initech".into(), post: "initech-week-1".into() };
        assert_eq!(posts, [("c-1", Some(&PostRequest::Requested {})), ("ai-1", None), ("f-1", Some(&made))]);
        assert_eq!(b.images[0].file, "0123456789abcdef.png");
    }

    fn png(w: u32, h: u32) -> Vec<u8> {
        let mut b = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        b.extend_from_slice(&w.to_be_bytes());
        b.extend_from_slice(&h.to_be_bytes());
        b.extend_from_slice(&[8, 6, 0, 0, 0]);
        b
    }

    #[test]
    fn images_are_kept_by_content_and_only_images() {
        let d = TestDir::new("board-images");
        let a = put_image(&d, &png(640, 480)).unwrap();
        assert!(is_file_name(&a.file) && a.file.ends_with(".png"));
        assert_eq!((a.width, a.height), (640, 480));
        assert_eq!(put_image(&d, &png(640, 480)).unwrap().file, a.file);
        assert_ne!(put_image(&d, &png(641, 480)).unwrap().file, a.file);
        assert_eq!(put_image(&d, b"MZ\x90\0 not an image").unwrap_err().code, "BOARD_IMAGE");
        assert!(put_image(&d, &png(15_000, 10_000)).is_ok());
        assert!(put_image(&d, &png(15_001, 10_000)).unwrap_err().detail.contains("150 megapixels"));
        assert!(d.join("boards").join("files").join(&a.file).is_file());
    }

    #[test]
    fn unused_images_go_only_after_a_day() {
        let d = TestDir::new("board-sweep");
        let kept = put_image(&d, &png(10, 10)).unwrap().file;
        let gone = put_image(&d, &png(20, 20)).unwrap().file;
        let fresh = put_image(&d, &png(30, 30)).unwrap().file;
        let files = d.join("boards").join("files");
        let back = put_image(&d, &png(40, 40)).unwrap().file;
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(25 * 3600);
        for f in [&kept, &gone, &back] {
            fs::File::options().write(true).open(files.join(f)).unwrap().set_modified(old).unwrap();
        }
        // Stored again, as when a dropped image is dropped once more: its day starts over.
        assert_eq!(put_image(&d, &png(40, 40)).unwrap().file, back);
        let b = Board { images: vec![Image { id: "i".into(), x: 0.0, y: 0.0, w: 10.0 + 6.0, h: 16.0, file: kept.clone(), flip: false, by: By::User }], ..Board::default() };
        write(&d, "general", &serde_json::to_string(&b).unwrap(), None).unwrap();
        assert!(files.join(&kept).is_file() && files.join(&fresh).is_file() && files.join(&back).is_file());
        assert!(!files.join(&gone).exists());
    }

    /// Undo and paste find the file of an image taken off the board, however long it was there.
    #[test]
    fn an_image_taken_off_a_board_stays_for_a_day() {
        let d = TestDir::new("board-undo");
        let file = put_image(&d, &png(10, 10)).unwrap().file;
        let path = d.join("boards").join("files").join(&file);
        let age = |h: u64| fs::File::options().write(true).open(&path).unwrap().set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(h * 3600)).unwrap();
        let with = Board { images: vec![Image { id: "i".into(), x: 0.0, y: 0.0, w: 16.0, h: 16.0, file, flip: false, by: By::User }], ..Board::default() };
        let text = |b: &Board| serde_json::to_string(b).unwrap();
        let on = write(&d, "general", &text(&with), None).unwrap();
        age(48);
        let off = write(&d, "general", &text(&Board::default()), Some(&on)).unwrap();
        assert!(path.is_file(), "taken off after two days on the board");
        age(25);
        write(&d, "general", &(text(&Board::default()) + "\n"), Some(&off)).unwrap();
        assert!(!path.exists(), "a day after no board named it");
        // A copied image can still be pasted on another board after its own board went with the brand.
        assert_eq!(put_image(&d, &png(10, 10)).unwrap().file, with.images[0].file);
        write(&d, "acme", &text(&with), None).unwrap();
        age(48);
        remove(&d, "acme").unwrap();
        assert!(path.is_file(), "its board was removed");
    }

    #[test]
    fn new_cards_fill_a_frame_then_go_right_of_the_board() {
        let mut b = Board::default();
        assert_eq!(place(&b, None), (0.0, 0.0));
        b.frames.push(Frame { id: "f".into(), x: 0.0, y: 0.0, w: 600.0, h: 400.0, title: "Week 1".into(), color: None, post: None });
        let f = b.frames[0].clone();
        assert_eq!(place(&b, Some(&f)), (16.0, 48.0));
        b.cards.push(card("a", 16.0, 48.0));
        assert_eq!(place(&b, Some(&f)), (272.0, 48.0));
        b.cards.push(card("b", 272.0, 48.0));
        assert_eq!(place(&b, Some(&f)), (16.0, 188.0));
        assert_eq!(place(&b, None), (640.0, 0.0));
        assert_eq!(new_id(&b, "ai"), "ai-1");
    }
}
