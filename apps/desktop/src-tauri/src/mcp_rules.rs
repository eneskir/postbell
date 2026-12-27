//! A brand's rules for the tool server (`core/brand-rules.ts` holds their form): an AI app reads them, sends their revision
//! with a post, and proposes changes. They are the designer's wishes about pictures and words; nothing here lets a rule
//! widen what an AI app may do.

use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};

use crate::brands::UserFolders;
use crate::decision::Scanned;
use crate::mcp::{brand_folder, image_size_of, may_use, opt_str, store, str_arg, SHEET};
use crate::mcp_pages::{mark, Workplace};
use crate::packages::{self, Capped, PackageDir};

const TEXTS: [&str; 4] = ["about", "pictures", "writing", "avoid"];
const FIELDS: [&str; 5] = ["about", "pictures", "sources", "writing", "avoid"];
const SOURCES: [&str; 3] = ["own", "web", "ai"];
const TEXT_MAX: usize = 600;
const WHY_MAX: usize = 300;
/// How much of a rule `list_brands` shows.
const SUMMARY: usize = 120;
/// The approved posts shown as examples, and the pictures of each.
const EXAMPLES: usize = 4;
const PICTURES: usize = 2;
/// The files of one post tried for its pictures.
const TRIED: usize = 6;
const NOTES: usize = 40;

type Run<'a> = &'a dyn Fn(&Value) -> Result<Value, String>;

fn is_empty(v: Option<&Value>) -> bool {
    match v {
        Some(Value::String(s)) => s.is_empty(),
        Some(Value::Array(a)) => a.is_empty(),
        _ => true,
    }
}

/// The brand's rules in a fixed order, without the empty ones.
fn set_of(brand: &Value) -> Map<String, Value> {
    let set = brand.get("rules").and_then(|r| r.get("set"));
    FIELDS.iter().filter_map(|f| Some((f.to_string(), set?.get(f)?.clone()))).filter(|(_, v)| !is_empty(Some(v))).collect()
}

fn revision(set: &Map<String, Value>) -> String {
    let text: Vec<String> = FIELDS.iter().map(|f| set.get(*f).map(Value::to_string).unwrap_or_default()).collect();
    mark(text.join("\n").as_bytes())
}

/// What `list_brands` says of the rules: enough to tell the brands apart, never enough to work from.
pub fn summary(brand: &Value) -> Value {
    let set = set_of(brand);
    if set.is_empty() {
        return Value::Null;
    }
    let short = |f: &str| set.get(f).and_then(Value::as_str).map(|t| if t.chars().count() > SUMMARY { t.chars().take(SUMMARY).chain(['…']).collect() } else { t.to_string() });
    json!({"about": short("about"), "pictures": short("pictures"), "all": "get_brand_rules"})
}

/// The rules as an AI app gets them, with what to do for a picture spelled out.
fn told(set: &Map<String, Value>) -> Value {
    let mut out = Value::Object(set.clone());
    let allowed = |s: &str| set.get("sources").and_then(Value::as_array).is_some_and(|a| a.iter().any(|x| x == s));
    let ways: Vec<&str> = [("own", "the designer's own files"), ("web", "photos and pictures on the internet whose license allows it"), ("ai", "a picture you make with AI")].iter().filter(|(s, _)| allowed(s)).map(|(_, w)| *w).collect();
    out["for_a_picture"] = json!(if ways.is_empty() {
        "Ask the designer where the pictures should come from.".to_string()
    } else {
        format!("Allowed, in this order: {}. When none of these gives one that fits the rules, tell the designer what you looked for and ask. Never use another source without asking.", ways.join("; "))
    });
    out
}

/// Refuses a post by an AI app that has not read the brand's rules as they are now. The refusal carries them.
pub fn check(brand: &Value, args: &Value) -> Result<(), String> {
    let set = set_of(brand);
    let sent = args.get("rules").and_then(Value::as_str);
    let now = revision(&set);
    if set.is_empty() || sent == Some(&now) {
        return Ok(());
    }
    let why = if sent.is_some() { "the brand's rules changed since you read them" } else { "this brand has rules, and a post needs their revision" };
    Err(format!("rules: {why}. Hold the post against them, change what does not fit, then send it with \"rules\": \"{now}\". The rules: {}", told(&set)))
}

pub fn read(data_dir: &Path, user: &UserFolders, args: &Value, run: Run) -> Result<Value, String> {
    let s = store(data_dir)?;
    let (brand, root) = brand_folder(&s, str_arg(args, "brand")?)?;
    let set = set_of(brand);
    let rules = brand.get("rules");
    let mut out = json!({
        "rules": if set.is_empty() { Value::Null } else { told(&set) },
        "revision": if set.is_empty() { Value::Null } else { json!(revision(&set)) },
        "waiting": rules.and_then(|r| r.get("proposed")),
        "declined": rules.and_then(|r| r.get("declined")),
    });
    if let Err(e) = fs::canonicalize(&root).map_or(Ok(()), |at| may_use(&s, data_dir, user, brand, &at)) {
        out["warning"] = json!(format!("the brand's posts are not shown: {e}"));
        return Ok(out);
    }
    let posts = posts_in(&root);
    let (examples, pictures) = examples(&root, &posts);
    out["past_notes"] = json!(notes(&posts));
    out["examples"] = json!(examples);
    if !pictures.is_empty() {
        match sheet(&pictures, run) {
            Ok(sheet) => out[SHEET] = json!(sheet),
            Err(e) => out["warning"] = json!(format!("the examples' pictures could not be shown: {e}")),
        }
    }
    Ok(out)
}

struct Post {
    dir: PackageDir,
    manifest: Value,
    history: Vec<Value>,
}

/// The posts in the brand's folder that the designer decided on.
fn posts_in(root: &Path) -> Vec<Post> {
    let folder = root.display().to_string();
    let mut registry = packages::Registry::default();
    registry.set(vec![folder.clone()]);
    let mut posts = vec![];
    for dir in packages::read(&registry, &folder).unwrap_or_default() {
        let Scanned::Text { text } = &dir.decision else { continue };
        let Some(Value::Array(history)) = serde_json::from_str::<Value>(text).ok().and_then(|mut d| d.get_mut("history").map(Value::take)) else { continue };
        let Some(manifest) = dir.manifest.as_deref().and_then(|m| serde_json::from_str(m).ok()) else { continue };
        posts.push(Post { dir, manifest, history });
    }
    posts
}

fn at(row: &Value) -> &str {
    row.get("at").and_then(Value::as_str).unwrap_or_default()
}

fn short(v: Option<&Value>, max: usize) -> Option<String> {
    v.and_then(Value::as_str).map(|t| t.chars().take(max).collect())
}

/// Whether the post is still what the designer approved: its manifest, and the size and time of its files.
fn approved(p: &Post) -> Option<&Value> {
    let last = p.history.last().filter(|r| r["state"] == "approved")?;
    let was = &last["fingerprint"];
    let manifest: String = Sha256::digest(p.dir.manifest.as_deref()?).iter().map(|b| format!("{b:02x}")).collect();
    let files = was["files"].as_array()?;
    let same = |f: &Value| p.dir.files.iter().any(|x| f["path"] == x.path && f["size"] == x.size && f["modifiedMs"] == x.modified_ms);
    (was["manifest"] == manifest && files.iter().all(same)).then_some(last)
}

/// The posts approved last, and their pictures' bytes in the order the examples number them.
fn examples(root: &Path, posts: &[Post]) -> (Vec<Value>, Vec<(Vec<u8>, &'static str)>) {
    let mut good: Vec<(&Post, &Value)> = posts.iter().filter_map(|p| Some((p, approved(p)?))).collect();
    good.sort_by(|a, b| at(b.1).cmp(at(a.1)).then_with(|| a.0.dir.dir.cmp(&b.0.dir.dir)));
    let mut pictures = vec![];
    let examples = good
        .iter()
        .take(EXAMPLES)
        .map(|(p, _)| {
            let own: Vec<_> = p.manifest["files"].as_array().into_iter().flatten().take(TRIED).filter_map(|f| picture(root, &p.dir.dir, f["path"].as_str()?)).take(PICTURES).collect();
            let from = pictures.len() + 1;
            pictures.extend(own);
            json!({"title": short(p.manifest.get("title"), 300), "date": short(p.manifest.get("date"), 10), "text": short(p.manifest["entries"].get(0).and_then(|e| e.get("text")), TEXT_MAX), "pictures": (from..=pictures.len()).collect::<Vec<_>>()})
        })
        .collect();
    (examples, pictures)
}

/// A post's picture, read as the window reads it: never through a link, and none too large to draw.
pub(crate) fn picture(root: &Path, dir: &str, path: &str) -> Option<(Vec<u8>, &'static str)> {
    let ext = match Path::new(path).extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "png" => "png",
        "jpg" | "jpeg" => "jpg",
        "webp" => "webp",
        _ => return None,
    };
    let root = std::fs::canonicalize(root).ok()?;
    let rel: PathBuf = [dir, path].iter().filter(|p| !p.is_empty()).flat_map(|p| p.split('/')).collect();
    if !packages::plain_relative(rel.to_str()?) || packages::through_link(&root, &rel) {
        return None;
    }
    let Capped::Bytes(bytes) = packages::read_capped(&root.join(rel), crate::board::MAX_IMAGE_BYTES) else { return None };
    let (w, h) = image_size_of(&bytes)?;
    (w.saturating_mul(h) <= crate::board::MAX_PIXELS).then_some((bytes, ext))
}

/// One picture of all of them, numbered from 1.
fn sheet(pictures: &[(Vec<u8>, &str)], run: Run) -> Result<String, String> {
    let place = Workplace::new().map_err(|e| e.to_string())?;
    let mut names = vec![];
    for (i, (bytes, ext)) in pictures.iter().enumerate() {
        let name = format!("example-{}.{ext}", i + 1);
        std::fs::write(place.0.join(&name), bytes).map_err(|e| e.to_string())?;
        names.push(name);
    }
    let answer = run(&json!({"folder": place.0, "examples": names}))?;
    answer["sheet"].as_str().map(String::from).ok_or_else(|| answer["error"]["detail"].as_str().or(answer["error"]["code"].as_str()).unwrap_or("no picture came back").to_string())
}

/// What the designer wrote on posts so far, the newest first: the same wish on several posts may be a rule.
fn notes(posts: &[Post]) -> Vec<Value> {
    let mut rows: Vec<(&str, &Post, &Value)> = posts.iter().flat_map(|p| p.history.iter().map(move |r| (at(r), p, r))).collect();
    rows.sort_by(|a, b| b.0.cmp(a.0));
    let mut out: Vec<Value> = vec![];
    for (when, p, row) in rows {
        for n in row["notes"].as_array().into_iter().flatten() {
            let Some(text) = short(n.get("text"), TEXT_MAX) else { continue };
            // A later decision on the post repeats the notes still open.
            let one = json!({"post": short(p.manifest.get("id"), 80), "text": text});
            if out.iter().any(|x| x["post"] == one["post"] && x["text"] == one["text"]) {
                continue;
            }
            out.push(json!({"post": one["post"], "day": when.get(..10), "text": one["text"]}));
            if out.len() == NOTES {
                return out;
            }
        }
    }
    out
}

/// Whether the text holds characters that do not show, or that turn the order of what is shown: the designer would accept
/// a rule without seeing all of it. Joiners and variation marks count where they stand behind nothing that uses them.
fn hides(text: &str) -> bool {
    let mut before = ' ';
    text.chars().any(|c| {
        let blank = matches!(c, '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{115f}' | '\u{1160}' | '\u{17b4}' | '\u{17b5}' | '\u{180b}'..='\u{180f}' | '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{2800}' | '\u{3164}' | '\u{feff}' | '\u{ffa0}' | '\u{fff0}'..='\u{fffb}' | '\u{1bca0}'..='\u{1bca3}' | '\u{1d173}'..='\u{1d17a}' | '\u{e0000}'..='\u{e0fff}');
        let alone = match c {
            // A digit in a box: the digit, this mark and the box.
            '\u{fe0f}' if before.is_ascii_digit() || matches!(before, '#' | '*') => false,
            '\u{200d}' if matches!(before, '\u{fe00}'..='\u{fe0f}') => false,
            '\u{200c}' | '\u{200d}' | '\u{fe00}'..='\u{fe0f}' => before.is_ascii() || matches!(before, '\u{200c}' | '\u{200d}' | '\u{fe00}'..='\u{fe0f}'),
            _ => false,
        };
        before = c;
        blank || alone
    })
}

/// The change as the arguments give it, held to the store's form; an empty field clears its rule.
fn change_of(args: &Value) -> Result<Map<String, Value>, String> {
    let known = ["brand", "why", "revision", "agreed_in_chat"];
    if let Some(k) = args.as_object().into_iter().flatten().map(|(k, _)| k).find(|k| !known.contains(&k.as_str()) && !FIELDS.contains(&k.as_str())) {
        return Err(format!("{k}: rules have only {}", FIELDS.join(", ")));
    }
    let mut change = Map::new();
    for f in TEXTS {
        let Some(text) = opt_str(args, f)?.map(str::trim) else { continue };
        if text.chars().count() > TEXT_MAX || text.chars().any(|c| c.is_control() && c != '\n') || hides(text) {
            return Err(format!("{f}: at most {TEXT_MAX} characters of plain text, all of them visible"));
        }
        change.insert(f.into(), json!(text));
    }
    if let Some(v) = args.get("sources").filter(|v| !v.is_null()) {
        let list = v.as_array().filter(|a| a.iter().all(|x| SOURCES.iter().any(|s| x == s))).ok_or("sources: a list of own, web and ai")?;
        change.insert("sources".into(), json!(SOURCES.iter().filter(|s| list.iter().any(|x| x == *s)).collect::<Vec<_>>()));
    }
    Ok(change)
}

/// Whether the designer lets an AI app save rules agreed to in its chat. Read from the store on every call; no tool here
/// ever writes it.
fn chat_counts(store: &Value) -> bool {
    store.get("settings").and_then(|s| s.get("aiRulesFromChat")).and_then(Value::as_bool) == Some(true)
}

/// `rules` without what is empty, or nothing when no part is left.
fn trimmed(mut rules: Map<String, Value>) -> Option<Value> {
    let gone = |v: &Value| v.as_object().is_none_or(Map::is_empty);
    rules.retain(|k, v| k == "set" || !gone(if k == "proposed" { &v["change"] } else { v }));
    (rules.len() > 1 || !gone(&rules["set"])).then_some(Value::Object(rules))
}

pub fn suggest(data_dir: &Path, args: &Value) -> Result<Value, String> {
    let id = str_arg(args, "brand")?;
    let change = change_of(args)?;
    let why = str_arg(args, "why")?.trim();
    if !(1..=WHY_MAX).contains(&why.chars().count()) || why.chars().any(char::is_control) || hides(why) {
        return Err(format!("why: 1 to {WHY_MAX} visible characters on one line"));
    }
    let agreed = args.get("agreed_in_chat").and_then(Value::as_bool) == Some(true);
    crate::store::edit(data_dir, |s| {
        let saves = agreed && chat_counts(s);
        let (brand, _) = brand_folder(s, id)?;
        let set = set_of(brand);
        if !set.is_empty() && args.get("revision").and_then(Value::as_str) != Some(&revision(&set)) {
            return Err(format!("revision: the brand has rules. Read them with get_brand_rules, keep what still holds, and send the revision it gives. The rules: {}", told(&set)));
        }
        let new: Map<String, Value> = change.iter().filter(|(f, v)| !(is_empty(set.get(*f)) && is_empty(Some(v)) || set.get(*f) == Some(v))).map(|(f, v)| (f.clone(), v.clone())).collect();
        if new.is_empty() {
            return Err("this changes nothing in the brand's rules".into());
        }
        let mut rules = brand.get("rules").and_then(Value::as_object).cloned().unwrap_or_default();
        if !agreed && rules.get("declined").is_some_and(|d| new.iter().all(|(f, v)| d.get(f) == Some(v))) {
            return Err("the designer refused this change before: propose it again only when they ask for it".into());
        }
        let done = if saves {
            let before: Map<String, Value> = new.iter().map(|(f, v)| (f.clone(), set.get(f).cloned().unwrap_or(if v.is_array() { json!([]) } else { json!("") }))).collect();
            let mut next = set.clone();
            next.extend(new.clone());
            next.retain(|_, v| !is_empty(Some(v)));
            for part in ["/proposed/change", "/declined"] {
                let mut whole = Value::Object(std::mem::take(&mut rules));
                if let Some(o) = whole.pointer_mut(part).and_then(Value::as_object_mut) {
                    o.retain(|f, _| !new.contains_key(f));
                }
                rules = whole.as_object().cloned().unwrap_or_default();
            }
            let now = if next.is_empty() { Value::Null } else { json!(revision(&next)) };
            let told = told(&next);
            rules.insert("set".into(), Value::Object(next));
            rules.insert("changed".into(), Value::Object(before));
            json!({"saved": true, "rules": told, "revision": now, "next": "Tell the designer in one sentence what changed. They can undo it in Postbell, in the brand's settings under Brand rules."})
        } else {
            rules.entry("set").or_insert_with(|| json!({}));
            rules.insert("proposed".into(), json!({"change": new, "why": why}));
            let mut done = json!({"saved": false, "next": "The change waits in Postbell, in the brand's settings under Brand rules, and is no rule until the designer accepts it there. Tell them so. Until then work by the rules as they are."});
            if agreed {
                done["note"] = json!("Rules agreed to in the chat are saved at once only when the designer turns that on in Postbell, in Settings under AI apps. You cannot turn it on.");
            }
            done
        };
        let brand = s["brands"].as_array_mut().and_then(|l| l.iter_mut().find(|b| b["id"] == id)).and_then(Value::as_object_mut).ok_or("no such brand")?;
        match trimmed(rules) {
            Some(r) => brand.insert("rules".into(), r),
            None => brand.remove("rules"),
        };
        Ok(done)
    })
}
