//! Boards (plan 12): free idea cards and frames, one JSON file per board in the data folder's `boards`, written by the
//! window and by `postbell --mcp`. Mirrors `src/core/board.ts`: the same shape and limits, checked on every write, so
//! neither writer can leave a file the other refuses.
use crate::store::PortErr;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const DIR: &str = "boards";
pub const GENERAL: &str = "general";
const VERSION: u32 = 1;
const MAX_BYTES: u64 = 2 * 1024 * 1024;
pub const MAX_CARDS: usize = 500;
pub const MAX_FRAMES: usize = 100;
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

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Card {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub text: String,
    pub by: By,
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
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Board {
    pub version: u32,
    pub cards: Vec<Card>,
    pub frames: Vec<Frame>,
}

impl Default for Board {
    fn default() -> Self {
        Board { version: VERSION, cards: vec![], frames: vec![] }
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

fn is_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 40 && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

fn within(v: f64, min: f64, max: f64) -> bool {
    v.is_finite() && v >= min && v <= max
}

pub fn check(b: &Board) -> Result<(), String> {
    if b.version != VERSION {
        return Err(format!("version {} is not {VERSION}", b.version));
    }
    if b.cards.len() > MAX_CARDS || b.frames.len() > MAX_FRAMES {
        return Err(format!("at most {MAX_CARDS} cards and {MAX_FRAMES} frames"));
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
    }
    Ok(())
}

pub fn parse(text: &str) -> Result<Board, String> {
    let b: Board = serde_json::from_str(text).map_err(|e| e.to_string())?;
    check(&b)?;
    Ok(b)
}

/// FNV-1a of the text: the same in the window and in the MCP process, and it changes with any edit, even one that keeps
/// the size and lands in the same millisecond.
fn rev(text: &str) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in text.bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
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

/// One writer at a time in this process; across processes `previous` catches a board changed since it was read.
static WRITING: Mutex<()> = Mutex::new(());

/// Replaces the board when it is still the text named by `previous` (None: no board yet), and returns the new `rev`.
pub fn write(dir: &Path, board: &str, text: &str, previous: Option<&str>) -> Result<String, PortErr> {
    if text.len() as u64 > MAX_BYTES {
        return Err(PortErr::new("BOARD_WRITE", "the board is larger than 2 MiB"));
    }
    parse(text).map_err(|e| PortErr::new("BOARD_INVALID", e))?;
    let path = file(dir, board)?;
    let _one = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let now = read(dir, board)?.rev;
    if now.as_deref() != previous {
        return Err(PortErr::new("BOARD_CHANGED", "the board changed since it was read"));
    }
    let fail = |e: std::io::Error| PortErr::new("BOARD_WRITE", e);
    let folder = dir.join(DIR);
    fs::create_dir_all(&folder).map_err(fail)?;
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
    Ok(rev(text))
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

/// A frame holds a card whose top middle point is inside it; the smallest such frame wins (`cardsIn` in board.ts).
pub fn holder<'a>(b: &'a Board, c: &Card) -> Option<&'a Frame> {
    let x = c.x + c.w / 2.0;
    b.frames.iter().filter(|f| x >= f.x && x <= f.x + f.w && c.y >= f.y && c.y <= f.y + f.h).min_by(|p, q| (p.w * p.h).total_cmp(&(q.w * q.h)))
}

/// A new id that no card or frame uses: `<prefix>-<n>`.
pub fn new_id(b: &Board, prefix: &str) -> String {
    (1..).map(|n| format!("{prefix}-{n}")).find(|id| !b.cards.iter().any(|c| &c.id == id) && !b.frames.iter().any(|f| &f.id == id)).unwrap_or_default()
}

/// Where a new card goes: in the frame's next free cell, or right of everything on the board.
pub fn place(b: &Board, frame: Option<&Frame>) -> (f64, f64) {
    const GAP: f64 = 16.0;
    const ROW: f64 = 140.0;
    match frame {
        Some(f) => {
            let cols = (((f.w - GAP) / (CARD_WIDTH + GAP)).floor() as usize).max(1);
            let held = b.cards.iter().filter(|c| holder(b, c).is_some_and(|h| h.id == f.id)).count();
            ((f.x + GAP + (held % cols) as f64 * (CARD_WIDTH + GAP)).round(), (f.y + 48.0 + (held / cols) as f64 * ROW).round())
        }
        None => {
            let right = b.cards.iter().map(|c| c.x + c.w).chain(b.frames.iter().map(|f| f.x + f.w)).fold(f64::NEG_INFINITY, f64::max);
            if right.is_finite() { ((right + 40.0).round(), 0.0) } else { (0.0, 0.0) }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    fn card(id: &str, x: f64, y: f64) -> Card {
        Card { id: id.into(), x, y, w: CARD_WIDTH, text: "idea".into(), by: By::User }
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
    fn broken_boards_are_refused() {
        let ok = Board { cards: vec![card("a", 0.0, 0.0)], ..Board::default() };
        let bad = |f: &dyn Fn(&mut Board)| {
            let mut b = ok.clone();
            f(&mut b);
            check(&b).is_err()
        };
        assert!(check(&ok).is_ok());
        assert!(bad(&|b| b.version = 2));
        assert!(bad(&|b| b.cards[0].x = f64::NAN));
        assert!(bad(&|b| b.cards[0].x = 1e9));
        assert!(bad(&|b| b.cards[0].id = "../a".into()));
        assert!(bad(&|b| b.cards[0].text = "x".repeat(MAX_TEXT + 1)));
        assert!(bad(&|b| b.cards.push(card("a", 1.0, 1.0))));
        assert!(bad(&|b| b.frames.push(Frame { id: "a".into(), x: 0.0, y: 0.0, w: 400.0, h: 300.0, title: String::new() })));
        assert!(parse(r#"{"version":1,"cards":[],"frames":[],"extra":1}"#).is_err());
    }

    #[test]
    fn new_cards_fill_a_frame_then_go_right_of_the_board() {
        let mut b = Board::default();
        assert_eq!(place(&b, None), (0.0, 0.0));
        b.frames.push(Frame { id: "f".into(), x: 0.0, y: 0.0, w: 600.0, h: 400.0, title: "Week 1".into() });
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
