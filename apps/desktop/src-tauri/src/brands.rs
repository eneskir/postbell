//! Brands and accounts that `postbell --mcp` adds to the store, by the window's own rules (`src/core/brands.ts`,
//! `src/core/accounts.ts`, `src/core/names.ts`): the same ids, names, clash checks and store fields. An AI app only adds:
//! it never renames or removes a brand or an account, and never touches the password vault.
use serde_json::{json, Value};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// `NETWORK_SET` in `src/core/shares.ts`.
pub const NETWORKS: [&str; 8] = ["x", "instagram", "threads", "facebook", "bluesky", "tiktok", "youtube", "pinterest"];
/// `LANGUAGES` in `src/core/manifest.ts`.
pub const LANGUAGES: [&str; 2] = ["en", "tr"];
/// `ORDER` in `src/ui/stickers.ts`, in its order.
const STICKERS: [&str; 24] = [
    "camera", "night", "crown", "guitar", "movie-clapper", "paint-brush", "balloon", "anchor", "tv", "flashlight", "frame", "rocket", "fire", "trophy", "bot", "plane",
    "coffee-cup-1", "hot-air-balloon", "pizza", "ice-cream", "cake", "sunny", "snowflake", "thunderstorm",
];
const NAME_MAX: usize = 80;
const HANDLE_MAX: usize = 100;

/// Turkish casing by hand, as `lower` in names.ts.
fn lower(c: char) -> String {
    match c {
        'I' => "ı".into(),
        'İ' => "i".into(),
        _ => c.to_lowercase().collect(),
    }
}

/// `cleanName`: spaces trimmed and joined, at most 80 characters.
pub fn clean_name(name: &str) -> Option<String> {
    let t = name.split_whitespace().collect::<Vec<_>>().join(" ");
    (!t.is_empty()).then(|| t.chars().take(NAME_MAX).collect())
}

/// `sameName`: dotted and dotless i compare equal.
fn name_key(n: &str) -> String {
    clean_name(n).unwrap_or_default().chars().map(lower).collect::<String>().replace('ı', "i")
}

/// `slug`: at most 36 characters, leaving room for a number suffix within the 40-character id limit.
pub fn slug(name: &str, fallback: &str) -> String {
    let ascii: String = name
        .chars()
        .map(lower)
        .collect::<String>()
        .chars()
        .map(|c| match c {
            'ç' => 'c',
            'ğ' => 'g',
            'ı' => 'i',
            'ö' => 'o',
            'ş' => 's',
            'ü' => 'u',
            _ => c,
        })
        .collect();
    let mut out = String::new();
    for c in ascii.chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let s: String = out.trim_matches('-').chars().take(36).collect();
    let s = s.trim_end_matches('-');
    if s.is_empty() { fallback.to_string() } else { s.to_string() }
}

/// `uniqueId`.
pub fn unique_id(base: &str, taken: &[&str]) -> String {
    if !taken.contains(&base) {
        return base.to_string();
    }
    (2..).map(|n| format!("{base}-{n}")).find(|id| !taken.contains(&id.as_str())).unwrap_or_default()
}

/// `folderKey`: Windows paths are case-insensitive; separator style and a trailing separator are spelling differences.
pub fn folder_key(f: &str) -> String {
    let mut out = String::new();
    for c in f.trim().chars() {
        let c = if c == '/' { '\\' } else { c };
        if !(c == '\\' && out.ends_with('\\')) {
            out.push(c);
        }
    }
    out.trim_end_matches('\\').to_lowercase()
}

/// `stickerOf`: a name this build does not know falls back to one derived from the id.
fn sticker_of(id: &str, sticker: &str) -> &'static str {
    if let Some(s) = STICKERS.iter().find(|s| **s == sticker) {
        return s;
    }
    let h = id.encode_utf16().fold(0u32, |h, c| h.wrapping_mul(31).wrapping_add(u32::from(c)));
    STICKERS[h as usize % STICKERS.len()]
}

fn list<'a>(store: &'a Value, key: &str) -> &'a [Value] {
    store.get(key).and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}

/// The folders an AI app may not make a brand folder: a drive's root, Windows, the program folders, the app data folders
/// and Postbell's own data folder, nor any folder that holds one of them.
pub fn protected(data_dir: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = ["SystemRoot", "windir", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData", "APPDATA", "LOCALAPPDATA"]
        .iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .collect();
    out.push(data_dir.to_path_buf());
    out
}

/// Lower case, `\` separators, no `\\?\` prefix and no trailing separator, for comparing paths.
fn key_of(p: &Path) -> String {
    let s = p.display().to_string();
    folder_key(s.strip_prefix(r"\\?\").unwrap_or(&s))
}

fn overlaps(a: &str, b: &str) -> bool {
    let inside = |x: &str, y: &str| x == y || x.starts_with(&format!("{y}\\"));
    inside(a, b) || inside(b, a)
}

fn refused(path: &Path, protected: &[PathBuf]) -> Option<String> {
    let k = key_of(path);
    let canonical = |p: &Path| fs::canonicalize(p).ok().map(|c| key_of(&c));
    protected.iter().find(|p| overlaps(&k, &key_of(p)) || canonical(p).is_some_and(|c| overlaps(&k, &c))).map(|p| p.display().to_string())
}

/// The brand folder an AI app names: an absolute path on a drive of this computer, below a drive's root, with no `..`,
/// away from the `protected` folders; it is created when missing.
pub fn brand_folder(raw: &str, protected: &[PathBuf]) -> Result<String, String> {
    let folder = raw.trim();
    let path = Path::new(folder);
    let normal = path.components().filter(|c| matches!(c, Component::Normal(_))).count();
    if !crate::packages::is_local(path) || normal == 0 || path.components().any(|c| c == Component::ParentDir) {
        return Err("folder: an absolute path to a folder on a drive of this computer, such as C:\\Brands\\acme; not a drive's root, a network path or a path with ..".into());
    }
    if let Some(p) = refused(path, protected) {
        return Err(format!("folder: {folder} is or holds a system or app data folder ({p}): choose a folder of its own"));
    }
    fs::create_dir_all(path).map_err(|e| format!("folder: cannot create {folder}: {e}"))?;
    // A link inside an allowed folder may still point into a protected one.
    let real = fs::canonicalize(path).map_err(|e| format!("folder: cannot open {folder}: {e}"))?;
    if !real.is_dir() || refused(&real, protected).is_some() || !crate::packages::is_local(&real) {
        return Err(format!("folder: {folder} leads to a system or app data folder, or is not a folder"));
    }
    Ok(folder.to_string())
}

/// An account as typed: `network`, `handle` (with or without its `@`) and `language`.
pub struct AccountDraft {
    pub network: String,
    pub handle: String,
    pub language: String,
}

impl AccountDraft {
    pub fn from(v: &Value, at: &str) -> Result<AccountDraft, String> {
        let get = |k: &str| v.get(k).and_then(Value::as_str).map(str::to_string).ok_or_else(|| format!("{at}.{k} is required"));
        Ok(AccountDraft { network: get("network")?, handle: get("handle")?, language: get("language")? })
    }
}

/// The handle as the store keeps it, `@` and the name. Only letters, digits, `.`, `_` and `-`, which every network's
/// handles use, so `cleanHandle` and `handleOf` in accounts.ts would keep it as it is; a Page's name takes no `_` or `-`.
fn handle_of(network: &str, raw: &str) -> Option<String> {
    let t = raw.trim().trim_start_matches('@');
    let page = network == "facebook";
    let ok = |c: char| c.is_ascii_alphanumeric() || c == '.' || (!page && (c == '_' || c == '-'));
    (!t.is_empty() && t.chars().count() < HANDLE_MAX && t.chars().all(ok)).then(|| format!("@{t}"))
}

/// Adds an account as `addAccount` does, with the same clash checks as `accountProblems`; returns its id.
pub fn add_account(store: &mut Value, brand: &str, d: &AccountDraft, at: &str) -> Result<Value, String> {
    if !list(store, "brands").iter().any(|b| text(b, "id") == brand) {
        return Err(format!("{at}: no brand {brand:?}: call list_brands"));
    }
    if !NETWORKS.contains(&d.network.as_str()) {
        return Err(format!("{at}.network: one of {NETWORKS:?}"));
    }
    if !LANGUAGES.contains(&d.language.as_str()) {
        return Err(format!("{at}.language: one of {LANGUAGES:?}, the language the account posts in"));
    }
    let handle = handle_of(&d.network, &d.handle).ok_or_else(|| {
        format!("{at}.handle: the account's username, such as @acme: letters, digits, . _ and -, at most {} characters; a Facebook Page's username has no _ or -", HANDLE_MAX - 1)
    })?;
    let others: Vec<&Value> = list(store, "accounts").iter().filter(|a| text(a, "brand") == brand && text(a, "network") == d.network).collect();
    if others.iter().any(|a| text(a, "handle").to_lowercase() == handle.to_lowercase()) {
        return Err(format!("{at}.handle: {brand} already has the {} account {handle}", d.network));
    }
    if let Some(a) = others.iter().find(|a| text(a, "language") == d.language) {
        return Err(format!("{at}.language: {brand} already posts in {} on {} as {}", d.language, d.network, text(a, "handle")));
    }
    let taken: Vec<&str> = list(store, "accounts").iter().map(|a| text(a, "id")).collect();
    let id = unique_id(&format!("{brand}-{}", d.network), &taken);
    let account = json!({"id": id, "brand": brand, "network": d.network, "handle": handle, "language": d.language, "times": {}});
    store["accounts"].as_array_mut().ok_or("Postbell's data file has no account list")?.push(account);
    Ok(json!({"id": id, "network": d.network, "handle": handle, "language": d.language}))
}

/// Adds a brand as `addBrand` does: the id from the folder's name (the `brand` its packages carry), else from the name;
/// the first sticker no brand shows yet. `folder` is checked by `brand_folder` first.
pub fn add_brand(store: &mut Value, name: &str, folder: &str) -> Result<String, String> {
    let name = clean_name(name).ok_or("name: the brand's name, 1 to 80 characters")?;
    let brands = list(store, "brands");
    if let Some(b) = brands.iter().find(|b| name_key(text(b, "name")) == name_key(&name)) {
        return Err(format!("name: a brand named {:?} exists: call list_brands", text(b, "name")));
    }
    if let Some(b) = brands.iter().find(|b| folder_key(text(b, "folder")) == folder_key(folder)) {
        return Err(format!("folder: the brand {:?} already uses this folder", text(b, "name")));
    }
    let real = fs::canonicalize(folder).ok();
    if let Some(b) = brands.iter().find(|b| real.is_some() && fs::canonicalize(text(b, "folder")).ok() == real) {
        return Err(format!("folder: the brand {:?} already uses this folder", text(b, "name")));
    }
    let base = folder.split(['\\', '/']).rfind(|p| !p.is_empty()).unwrap_or("");
    let from_folder = slug(base, "");
    let first = if from_folder.is_empty() { slug(&name, "marka") } else { from_folder };
    let taken: Vec<&str> = brands.iter().map(|b| text(b, "id")).collect();
    let id = unique_id(&first, &taken);
    let shown: Vec<&str> = brands.iter().map(|b| sticker_of(text(b, "id"), text(b, "sticker"))).collect();
    let sticker = STICKERS.iter().find(|s| !shown.contains(s)).unwrap_or(&"camera");
    let brand = json!({"id": id, "name": name, "sticker": sticker, "folder": folder});
    store["brands"].as_array_mut().ok_or("Postbell's data file has no brand list")?.push(brand);
    Ok(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    #[test]
    fn ids_and_names_follow_the_window_s_rules() {
        assert_eq!(slug("Çiçek Şöleni", ""), "cicek-soleni");
        assert_eq!(slug("INITECH", ""), "initech");
        assert_eq!(slug("  --  ", "marka"), "marka");
        assert_eq!(slug(&"a".repeat(50), ""), "a".repeat(36));
        assert_eq!(slug(&format!("{}-b", "a".repeat(35)), ""), "a".repeat(35));
        assert_eq!(unique_id("acme", &["acme", "acme-2"]), "acme-3");
        assert_eq!(clean_name("  Acme   Studio "), Some("Acme Studio".into()));
        assert_eq!(name_key("INITECH"), name_key("initech"));
        assert_eq!(folder_key("C:/Brands//Acme/"), folder_key(r"c:\brands\acme"));
    }

    #[test]
    fn the_sticker_list_is_the_window_s() {
        let source = include_str!("../../src/ui/stickers.ts");
        let from = source.find("const ORDER").unwrap();
        let body = &source[from + source[from..].find("= {").unwrap() + 3..from + source[from..].find("};").unwrap()];
        let names: Vec<&str> = body.split(',').filter_map(|p| p.split(':').next()).map(|k| k.trim().trim_matches('"')).filter(|k| !k.is_empty()).collect();
        assert_eq!(names, STICKERS);
    }

    #[test]
    fn a_folder_must_be_local_and_away_from_system_folders() {
        let d = TestDir::new("brands-folder");
        let data = d.join("data");
        let windows = d.join("windows");
        let guarded = [data.clone(), windows.clone()];
        let ok = d.join("brands").join("acme");
        assert_eq!(brand_folder(&ok.display().to_string(), &guarded).unwrap(), ok.display().to_string());
        assert!(ok.is_dir(), "a missing folder is created");
        assert!(brand_folder("relative/acme", &guarded).is_err());
        assert!(brand_folder(r"\\host\share\acme", &guarded).is_err());
        assert!(brand_folder(&format!("{}/../x", ok.display()), &guarded).is_err());
        assert!(brand_folder(&data.join("boards").display().to_string(), &guarded).is_err(), "inside Postbell's data");
        assert!(brand_folder(&d.display().to_string(), &guarded).is_err(), "a folder holding Postbell's data");
        assert!(brand_folder(&windows.join("acme").display().to_string(), &guarded).is_err());
        assert!(brand_folder("C:/", &guarded).is_err());
        let names: Vec<String> = protected(&data).iter().map(|p| p.display().to_string()).collect();
        assert!(names.contains(&data.display().to_string()));
        if let Some(w) = std::env::var_os("windir") {
            assert!(names.contains(&w.to_string_lossy().to_string()));
        }
    }
}
