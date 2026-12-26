//! Pages an AI app sends as texts and photos, for `create_post` and `update_post` in `mcp.rs`. A hidden window draws them
//! in the brand's look (`draw.rs`) and holds them to the rules of the pages file (`core/pages.ts`), so no rule stands here
//! a second time. The post then has the drawn pages as its files, and beside them what they were made of.

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

use crate::mcp::{image_size, is_key};
use crate::packages::{read_capped, Capped};

pub const FILE: &str = "postbell-pages.json";
const PICTURE: &str = "postbell-picture-";
const LOGO: &str = "postbell-logo.";
/// Twenty pages of the longest texts are far below it.
const MAX_FILE: u64 = 1 << 20;
pub const MAX_PAGES: usize = 20;
/// What an answer says of a page besides its own fields.
const TOLD: [&str; 3] = ["id", "correct", "review"];

/// The contract of the pages file, so that an AI app is told of the page kinds the window knows.
fn contract() -> Value {
    serde_json::from_str(include_str!("../../../../contracts/pages.schema.json")).unwrap_or_default()
}

/// What `create_post` and `update_post` take besides the fields of every post.
pub fn fields() -> Value {
    let contract = contract();
    let page = &contract["properties"]["pages"]["items"]["properties"];
    let picture = &contract["properties"]["pictures"]["items"]["properties"];
    let with = |field: &Value, description: &str| {
        let mut field = field.clone();
        field["description"] = json!(description);
        field
    };
    json!({
        "pages": {"type": "array", "maxItems": MAX_PAGES, "description": "In place of files: the post's pages, in order. Postbell draws each as an image in the brand's look and calls them page-1, page-2 and so on; an entry without files gets them all. The answer shows the pages and says what to correct. Read the carousel-pages guide first.",
            "items": {"type": "object", "required": ["kind"], "properties": {
                "kind": with(&page["kind"], "cover: the first page, a short title on a photo. photo: a sentence on a large photo. text-photo: a longer text beside a photo. number: one big number and what it counts. whole-photo: the photo uncropped, text optional. text: text alone."),
                "text": with(&page["text"], "Every kind needs one but whole-photo."),
                "number": with(&page["number"], "Kind number only, such as 45 years."),
                "picture": with(&page["picture"], "The id of one of pictures; for the kinds with a photo."),
                "move": with(&page["move"], "The designer's own change to the photo's place. Send it back as list_posts gave it.")
            }}},
        "pictures": {"type": "array", "maxItems": MAX_PAGES, "description": "The photos the pages use. On update_post, one the post already has needs only its id.",
            "items": {"type": "object", "required": ["id"], "properties": {
                "id": picture["id"],
                "source": {"type": "string", "description": "Absolute path of a PNG, JPEG or WebP photo of the designer's, at most 40 MiB, under the same rules as a file's source. It is copied into the post."},
                "keep": with(&picture["keep"], "The box around the main subject, as shares of the photo's width and height: it stays visible and free of text."),
                "credit": with(&picture["credit"], "Who made the photo, and its license where it needs naming; printed small on the page. A photo without one is reported.")
            }}},
        "seen": {"type": "string", "description": "update_post, when the post has pages: the mark that the last answer or list_posts gave for them. It is refused when the pages changed since, so a correction of the designer's is not lost."}
    })
}

/// How many pages the post is to have; 0 for a post made of files.
pub fn count(args: &Value) -> Result<usize, String> {
    let filled = |key: &str| args.get(key).and_then(Value::as_array).map_or(0, Vec::len);
    let pages = filled("pages");
    if pages > MAX_PAGES || filled("pictures") > MAX_PAGES {
        return Err(format!("pages and pictures: at most {MAX_PAGES} each"));
    }
    if pages > 0 && filled("files") > 0 {
        return Err("files and pages: a post has one or the other".into());
    }
    if pages == 0 && filled("pictures") > 0 {
        return Err("pictures: they are for pages; send images of a post without pages as files".into());
    }
    Ok(pages)
}

/// The files entry of page `n`, counted from 1.
fn listed(n: usize, path: &str, (width, height): (u64, u64)) -> Value {
    json!({"id": format!("page-{n}"), "kind": "image", "role": "main", "path": path, "width": width, "height": height})
}

/// The files the manifest will list, before they are drawn: enough to check the rest of the post against.
pub fn expected(count: usize) -> Vec<Value> {
    (1..=count).map(|n| listed(n, "", (1, 1))).collect()
}

/// A post's pages file and the mark of its state.
fn stored(dir: &Path) -> Option<(Value, String)> {
    let Capped::Bytes(bytes) = read_capped(&dir.join(FILE), MAX_FILE) else { return None };
    Some((serde_json::from_slice(&bytes).unwrap_or_default(), mark(&bytes)))
}

fn mark(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().take(8).map(|b| format!("{b:02x}")).collect()
}

/// Refuses a change to pages the AI app has not read as they are now.
pub fn check_seen(dir: &Path, args: &Value) -> Result<(), String> {
    let Some((_, now)) = stored(dir) else { return Ok(()) };
    match args.get("seen").and_then(Value::as_str) {
        Some(seen) if seen == now => Ok(()),
        Some(_) => Err("seen: the pages changed since you read them. Read them again with list_posts and this post's id, keep what the designer changed, and send the new mark".into()),
        None => Err("seen: this post has pages. Read them with list_posts and this post's id, and send the mark it gives".into()),
    }
}

/// A folder for one drawing, gone with it.
struct Workplace(PathBuf);

impl Workplace {
    fn new() -> std::io::Result<Self> {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!("postbell-draw-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        // One a stopped process with the same id left behind.
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir(&dir)?;
        Ok(Workplace(dir))
    }
}

impl Drop for Workplace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub struct Drawn {
    /// The manifest's files.
    pub files: Vec<Value>,
    /// Everything the post's folder gets, under its name there.
    pub copies: Vec<(fs::File, String)>,
    /// One JPEG of all pages, in base64.
    pub sheet: String,
    /// Each page with what is wrong with it.
    pub report: Vec<Value>,
    pub seen: String,
    pub all_right: bool,
    // Last, so that the open files above are closed before their folder goes.
    _place: Workplace,
}

type Open<'a> = &'a dyn Fn(&Path) -> Result<fs::File, String>;

/// Draws the pages of `args` for the post in `dir`, `root` being the brand's folder and `look` its saved look.
pub fn draw(args: &Value, look: Option<&Value>, root: &Path, dir: &Path, open: Open, run: &dyn Fn(&Value) -> Result<Value, String>) -> Result<Drawn, String> {
    let place = Workplace::new().map_err(|e| format!("cannot make a folder to draw in: {e}"))?;
    let none = vec![];
    let pages = args.get("pages").and_then(Value::as_array).unwrap_or(&none);
    let used: HashSet<&str> = pages.iter().filter_map(|p| p.get("picture")?.as_str()).collect();
    let before = stored(dir).map(|(v, _)| v).unwrap_or_default();
    let mut names = vec![];
    let mut pictures = vec![];
    for (i, p) in args.get("pictures").and_then(Value::as_array).unwrap_or(&none).iter().enumerate() {
        let id = p.get("id").and_then(Value::as_str).filter(|id| is_key(id, 40)).ok_or(format!("pictures[{i}].id: lowercase letters and digits joined by hyphens, at most 40 characters"))?;
        if !used.contains(id) {
            continue;
        }
        let kept = before["pictures"].as_array().unwrap_or(&none).iter().find(|k| k["id"] == id);
        let path = match (p.get("source").and_then(Value::as_str), kept) {
            (Some(source), _) => copy(Path::new(source), &place.0, open).map_err(|e| format!("pictures[{i}].source: {e}"))?,
            (None, Some(k)) => copy_kept(dir, k["path"].as_str().unwrap_or_default(), &place.0).map_err(|e| format!("pictures[{i}]: {e}"))?,
            (None, None) => return Err(format!("pictures[{i}].source is required: the post has no picture {id} yet")),
        };
        let mut picture = json!({"id": id, "path": path});
        for key in ["keep", "credit"] {
            if let Some(v) = p.get(key).or_else(|| kept.and_then(|k| k.get(key))) {
                picture[key] = v.clone();
            }
        }
        if !names.contains(&path) {
            names.push(path);
        }
        pictures.push(picture);
    }
    if let Some(logo) = look.and_then(|l| l.get("logo")).and_then(Value::as_str).filter(|l| crate::logo::is_file_name(l)) {
        fs::copy(root.join(logo), place.0.join(logo)).map_err(|_| "the brand's logo file is no longer in its folder: ask the designer to choose the logo again in the brand's settings in Postbell")?;
        names.push(logo.to_string());
    }

    let mut sent = pages.clone();
    for page in sent.iter_mut().filter_map(Value::as_object_mut) {
        // What `read` adds for the AI app, which sends the pages back as it read them.
        for key in TOLD {
            page.remove(key);
        }
    }
    let answer = run(&json!({"folder": place.0, "look": look, "pictures": pictures, "pages": sent}))?;
    if let Some(e) = answer.get("error") {
        return Err(refusal(e));
    }
    let text = answer["pages"].as_str().ok_or("the pages were not drawn")?;
    let set: Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    fs::write(place.0.join(FILE), text).map_err(|e| e.to_string())?;
    let mut files = vec![];
    let mut report = vec![];
    let mut all_right = true;
    for (i, page) in set["pages"].as_array().unwrap_or(&none).iter().enumerate() {
        let name = page["file"].as_str().unwrap_or_default().to_string();
        let size = fs::File::open(place.0.join(&name)).ok().and_then(|mut f| image_size(&mut f)).ok_or(format!("page {} was not drawn", i + 1))?;
        files.push(listed(i + 1, &name, size));
        let checks: Vec<(bool, String)> = page["checks"].as_array().unwrap_or(&none).iter().map(finding).collect();
        all_right &= checks.iter().all(|(wrong, _)| !wrong);
        report.push(json!({"id": format!("page-{}", i + 1), "kind": page["kind"], "correct": said(&checks, true), "review": said(&checks, false)}));
        names.push(name);
    }
    if files.len() != pages.len() {
        return Err("not all pages were drawn".into());
    }
    names.push(FILE.into());
    let copies = names.into_iter().map(|n| fs::File::open(place.0.join(&n)).map(|f| (f, n))).collect::<Result<_, _>>().map_err(|e| e.to_string())?;
    let sheet = answer["sheet"].as_str().unwrap_or_default().to_string();
    Ok(Drawn { files, copies, sheet, report, seen: mark(text.as_bytes()), all_right, _place: place })
}

fn copy(source: &Path, to: &Path, open: Open) -> Result<String, String> {
    if !crate::packages::is_local(source) {
        return Err("an absolute path on a drive of this computer; network paths are refused".into());
    }
    let ext = match source.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() {
        Some("png") => "png",
        Some("jpg" | "jpeg") => "jpg",
        Some("webp") => "webp",
        _ => return Err("a PNG, JPEG or WebP photo".into()),
    };
    let mut file = open(source)?;
    let (w, h) = image_size(&mut file).ok_or(format!("cannot read the image size of {}", source.display()))?;
    if w.saturating_mul(h) > crate::board::MAX_PIXELS {
        return Err(format!("the photo has more than {} megapixels", crate::board::MAX_PIXELS / 1_000_000));
    }
    std::io::Seek::rewind(&mut file).map_err(|e| e.to_string())?;
    let mut bytes = vec![];
    file.take(crate::board::MAX_IMAGE_BYTES + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > crate::board::MAX_IMAGE_BYTES {
        return Err(format!("the photo is larger than {} MiB", crate::board::MAX_IMAGE_BYTES >> 20));
    }
    let name = format!("{PICTURE}{}.{ext}", mark(&bytes));
    fs::write(to.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(name)
}

/// A photo the post already has. Its name comes from a file that anything on the computer can write, so only a name
/// Postbell gives is followed.
fn copy_kept(dir: &Path, name: &str, to: &Path) -> Result<String, String> {
    let gone = || "the photo is no longer in the post's folder: send its source again".to_string();
    if !is_picture(name) || !fs::symlink_metadata(dir.join(name)).is_ok_and(|m| m.is_file()) {
        return Err(gone());
    }
    fs::copy(dir.join(name), to.join(name)).map_err(|_| gone())?;
    Ok(name.to_string())
}

fn is_picture(name: &str) -> bool {
    name.strip_prefix(PICTURE).is_some_and(crate::crop::is_file_name) || name.strip_prefix(PICTURE).and_then(|n| n.strip_suffix(".webp")).is_some_and(|h| crate::crop::is_file_name(&format!("{h}.png")))
}

/// Removes what earlier pages of the post were made of and `keep` does not name.
pub fn sweep(dir: &Path, keep: &[&str]) {
    for f in fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = f.file_name().to_string_lossy().to_string();
        let ours = name == FILE || is_picture(&name) || name.strip_prefix(LOGO).is_some() && crate::logo::is_file_name(&name);
        if ours && !keep.contains(&name.as_str()) && f.file_type().is_ok_and(|t| t.is_file()) {
            let _ = fs::remove_file(f.path());
        }
    }
}

/// The post's pages as `update_post` takes them, with the mark it needs; nothing for a post without pages.
pub fn read(dir: &Path) -> Option<Value> {
    let (set, seen) = stored(dir)?;
    let none = vec![];
    let pages: Vec<Value> = set["pages"]
        .as_array()
        .unwrap_or(&none)
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let checks: Vec<(bool, String)> = p["checks"].as_array().unwrap_or(&none).iter().map(finding).collect();
            let mut page = json!({"id": format!("page-{}", i + 1), "correct": said(&checks, true), "review": said(&checks, false)});
            for key in ["kind", "text", "number", "picture", "move"] {
                if let Some(v) = p.get(key) {
                    page[key] = v.clone();
                }
            }
            page
        })
        .collect();
    let mut pictures: Vec<Value> = set["pictures"].as_array().unwrap_or(&none).iter().cloned().collect();
    for p in pictures.iter_mut().filter_map(Value::as_object_mut) {
        p.remove("path");
    }
    Some(json!({"pages": pages, "pictures": pictures, "seen": seen}))
}

fn said(checks: &[(bool, String)], wrong: bool) -> Vec<&str> {
    checks.iter().filter(|(w, _)| *w == wrong).map(|(_, s)| s.as_str()).collect()
}

/// A check in words, and whether the page is wrong with it; the others are for an eye to judge (`isWrong` in
/// `core/pages.ts`).
fn finding(check: &Value) -> (bool, String) {
    let part = check["part"].as_str().unwrap_or("text");
    let value = &check["value"];
    match check["code"].as_str().unwrap_or_default() {
        "overflow" => (true, format!("The {part} does not fit the page: make it shorter.")),
        "contrast" => (true, format!("The {part} is hard to read on its background, with a contrast of {value} where 4.5 is needed: tell the designer, who sets the colors in the brand's settings.")),
        "credit" => (true, "The photo has no credit: add it to the picture.".into()),
        "cut" => (false, format!("{value}% of the main subject is outside the page: try another kind of page, or a smaller keep box.")),
        "covered" => (false, format!("The text covers {value}% of the main subject: make it shorter, or try text-photo.")),
        "soft" => (false, format!("The photo is enlarged {value} times and may look blurry: use a larger one if there is one.")),
        "small-photo" => (false, "The photo takes up little of the page: a taller one, or another kind of page, shows it larger.".into()),
        other => (false, other.to_string()),
    }
}

/// Why no page was drawn (`DrawError` in `core/draw-job.ts`), for the AI app to act on.
fn refusal(e: &Value) -> String {
    let said = |key: &str| e[key].as_str().unwrap_or_default();
    match said("code") {
        "invalid-pages" => {
            let rule = match said("rule") {
                "required" => "is missing",
                "not-allowed" => "is not for this kind of page",
                "reference" => "names no picture in pictures",
                "unique" => "is used twice",
                "enum" => "is not one of the values this field takes",
                "order" => "must be greater than the side across from it",
                rule => return format!("{}: breaks the rule {rule}; see the field's description", said("path")),
            };
            format!("{} {rule}", said("path"))
        }
        "font-missing" => format!("the font of the brand's look, {}, is not on this computer: ask the designer to choose another in the brand's settings in Postbell", said("font")),
        "picture-unreadable" => format!("the photo {} cannot be opened as an image", said("picture")),
        "logo-unreadable" => "the brand's logo cannot be opened as an image: ask the designer to choose it again in the brand's settings in Postbell".into(),
        _ => format!("the pages could not be drawn: {}", said("detail")),
    }
}

/// Runs this program once more to draw the job (`draw.rs`): the tool server has no window of its own.
#[cfg(not(test))]
pub fn in_a_window(job: &Value) -> Result<Value, String> {
    use std::io::{BufRead, BufReader, Write};
    use std::process::{Command, Stdio};
    // The answer: the pages file and one picture of all pages.
    const MAX_ANSWER: u64 = 16 << 20;
    let failed = |e: std::io::Error| format!("Postbell could not draw the pages: {e}");
    let exe = std::env::current_exe().map_err(failed)?;
    let mut child = Command::new(exe).arg(crate::draw::FLAG).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(failed)?;
    if let Some(mut to) = child.stdin.take() {
        to.write_all(job.to_string().as_bytes()).map_err(failed)?;
    }
    let mut line = String::new();
    if let Some(from) = child.stdout.take() {
        // One line, not the whole stream: a helper process of the window may hold the stream open a moment longer.
        BufReader::new(from.take(MAX_ANSWER)).read_line(&mut line).map_err(failed)?;
    }
    child.wait().map_err(failed)?;
    serde_json::from_str(&line).map_err(|_| "Postbell could not draw the pages: its window ended without an answer".into())
}
