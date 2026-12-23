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
/// The most brands an AI app adds up to; the window sets no limit of its own.
const MAX_BRANDS: usize = 100;
const HANDLE_MAX: usize = 100;
/// The window's store schema caps a brand folder at 1000 characters (`folder: str(1000)` in store.ts).
const FOLDER_MAX: usize = 1000;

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

/// The folders an AI app may not make a brand folder: Windows, the program folders, the app data folders and Postbell's
/// own data folder, nor any folder that holds one of them. Read from Windows itself, as an AI app may start this server
/// with few environment variables, then from those variables, then at their usual places on the system drive.
pub fn protected(data_dir: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = known_folders();
    out.extend(["SystemRoot", "windir", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData", "APPDATA", "LOCALAPPDATA"].iter().filter_map(std::env::var_os).map(PathBuf::from));
    let drive = std::env::var("SystemDrive").ok().filter(|d| d.len() == 2 && d.ends_with(':')).unwrap_or_else(|| "C:".into());
    out.extend(["Windows", "Program Files", "Program Files (x86)", "ProgramData"].iter().map(|f| PathBuf::from(format!("{drive}{}{f}", std::path::MAIN_SEPARATOR))));
    // The folder that holds them all, for an app data folder no name above covers.
    out.extend(user_folder("profile").or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from)).map(|p| p.join("AppData")));
    out.push(data_dir.to_path_buf());
    out
}

#[cfg(windows)]
fn known_folders() -> Vec<PathBuf> {
    use windows::Win32::UI::Shell::{FOLDERID_LocalAppData, FOLDERID_LocalAppDataLow, FOLDERID_ProgramData, FOLDERID_ProgramFiles, FOLDERID_ProgramFilesX64, FOLDERID_ProgramFilesX86, FOLDERID_RoamingAppData, FOLDERID_Windows};
    [FOLDERID_Windows, FOLDERID_ProgramFiles, FOLDERID_ProgramFilesX86, FOLDERID_ProgramFilesX64, FOLDERID_ProgramData, FOLDERID_RoamingAppData, FOLDERID_LocalAppData, FOLDERID_LocalAppDataLow]
        .iter()
        .filter_map(crate::setup_win::known_folder)
        .collect()
}

#[cfg(not(windows))]
fn known_folders() -> Vec<PathBuf> {
    Vec::new()
}

/// Lower case, `\` separators, no `\\?\` prefix and no trailing separator, for comparing paths.
fn key_of(p: &Path) -> String {
    let s = p.display().to_string();
    folder_key(s.strip_prefix(r"\\?\").unwrap_or(&s))
}

fn overlaps(a: &str, b: &str) -> bool {
    inside(a, b) || inside(b, a)
}

/// `a` is `b` or below it; both are keys from `key_of`, and an empty `b` holds nothing.
fn inside(a: &str, b: &str) -> bool {
    !b.is_empty() && (a == b || a.starts_with(&format!("{b}\\")))
}

/// A folder's key as named and at its real place (`real_path`, so a folder not made yet resolves through the part that
/// exists): Windows may name a known folder by a short 8.3 name or through a link, while a path checked against it is resolved.
fn keys(p: &Path) -> Vec<String> {
    let mut out = vec![key_of(p)];
    out.extend(real_path(&as_opened(p)).ok().map(|c| key_of(&c)));
    out
}

/// A folder Windows or the designer named, without the periods and spaces Windows drops at the end of a name, so that
/// its real place is still found. A path an AI app names is refused instead (`folder_form`).
fn as_opened(p: &Path) -> PathBuf {
    if matches!(p.components().next(), Some(Component::Prefix(x)) if x.kind().is_verbatim()) {
        return p.to_path_buf();
    }
    p.components()
        .map(|c| match c {
            Component::Normal(n) => n.to_str().map_or(PathBuf::from(n), |n| PathBuf::from(n.trim_end_matches(['.', ' ']))),
            c => PathBuf::from(c.as_os_str()),
        })
        .collect()
}

fn refused(path: &Path, protected: &[PathBuf]) -> Option<String> {
    let k = key_of(path);
    protected.iter().find(|p| keys(p).iter().any(|c| overlaps(&k, c))).map(|p| p.display().to_string())
}

/// The current user's own folders, where an AI app may take files from and make brand folders: the profile folder and
/// Documents, without AppData and Public. A file elsewhere (Public, another user's profile, a system folder) may be
/// private to someone, and an AI app could be talked into copying it into a folder others can read.
pub struct UserFolders {
    pub profile: PathBuf,
    /// Where a brand folder goes when the AI app names none, as `Documents\Postbell\<brand id>`; it may be moved out of
    /// the profile, and is the user's own all the same.
    pub documents: PathBuf,
    pub excluded: Vec<PathBuf>,
}

impl UserFolders {
    /// Read from Windows, then from `USERPROFILE`; with neither, the profile is empty and holds nothing.
    pub fn of_user() -> UserFolders {
        let profile = user_folder("profile").or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from)).unwrap_or_default();
        let documents = user_folder("documents").unwrap_or_else(|| profile.join("Documents"));
        let mut excluded: Vec<PathBuf> = ["roaming", "local", "locallow", "public"].iter().filter_map(|f| user_folder(f)).collect();
        excluded.push(profile.join("AppData"));
        UserFolders { profile, documents, excluded }
    }

    /// Whether the real path `real` is in the profile or Documents and in none of the excluded folders. Below them, a name
    /// starting with a dot (`.ssh`, `.aws`, `.config`) holds an app's settings or keys, not the user's work, so it is out too.
    pub fn hold(&self, real: &Path) -> bool {
        let k = key_of(real);
        let own = |p: &Path| keys(p).iter().any(|c| inside(&k, c) && !k[c.len()..].split('\\').any(|part| part.starts_with('.')));
        let any = |p: &Path| keys(p).iter().any(|c| inside(&k, c));
        (own(&self.profile) || own(&self.documents)) && !self.excluded.iter().any(|p| any(p))
    }
}

#[cfg(windows)]
fn user_folder(name: &str) -> Option<PathBuf> {
    use windows::Win32::UI::Shell::{FOLDERID_Documents, FOLDERID_LocalAppData, FOLDERID_LocalAppDataLow, FOLDERID_Profile, FOLDERID_Public, FOLDERID_RoamingAppData};
    let id = match name {
        "profile" => FOLDERID_Profile,
        "documents" => FOLDERID_Documents,
        "roaming" => FOLDERID_RoamingAppData,
        "local" => FOLDERID_LocalAppData,
        "locallow" => FOLDERID_LocalAppDataLow,
        "public" => FOLDERID_Public,
        _ => return None,
    };
    crate::setup_win::known_folder(&id)
}

#[cfg(not(windows))]
fn user_folder(_: &str) -> Option<PathBuf> {
    None
}

/// Where `path` really is: the deepest part that exists followed to its real place (a short 8.3 name, a
/// junction, a mapped network drive), and the rest as named.
pub fn real_path(path: &Path) -> Result<PathBuf, String> {
    // Asked before anything is opened: following a link to a network share would contact that computer.
    if !crate::packages::stays_local(path) {
        return Err(format!("{} is or leads to a network path, or has a name Windows opens as something else (one that ends in a period or a space, or a reserved one such as nul)", path.display()));
    }
    let found = path.ancestors().find(|a| fs::symlink_metadata(a).is_ok()).ok_or_else(|| format!("no drive for {}", path.display()))?;
    let real_found = fs::canonicalize(found).map_err(|e| format!("cannot open {}: {e}", found.display()))?;
    Ok(real_found.join(path.strip_prefix(found).unwrap_or(Path::new(""))))
}

/// Whether `postbell --mcp` added the brand: its folder was then the AI app's choice, not the designer's.
pub fn made_by_ai(brand: &Value) -> bool {
    text(brand, "madeBy") == "ai"
}

/// The folders an AI app's files may come from besides where `Reach` lets it.
pub struct Sources {
    /// Postbell's board images and crops: any file in them.
    postbell: Vec<PathBuf>,
    /// The folders the designer set for brands in Postbell's window.
    designer: Vec<PathBuf>,
    /// The folders no file below a designer's brand folder may come from: AppData, Public and the protected folders.
    closed: Vec<PathBuf>,
}

impl Sources {
    /// Whether the real path `real` is in Postbell's own folders, or below a designer's brand folder through no folder
    /// whose name starts with a dot or is AppData, and in no closed folder that lies below the brand folder. A broad folder
    /// the designer chose, such as the folder of all users, so never opens an app's settings or keys to AI apps.
    fn hold(&self, real: &Path) -> bool {
        let k = key_of(real);
        if self.postbell.iter().any(|s| keys(s).iter().any(|c| inside(&k, c))) {
            return true;
        }
        let closed: Vec<String> = self.closed.iter().flat_map(|p| keys(p)).collect();
        let below = |c: &str| {
            !k[c.len()..].split('\\').any(|part| part.starts_with('.') || part == "appdata") && !closed.iter().any(|p| p.len() > c.len() && inside(p, c) && inside(&k, p))
        };
        self.designer.iter().any(|b| keys(b).iter().any(|c| inside(&k, c) && below(c)))
    }
}

/// The copy sources of the store `store`. A brand an AI app made gives none: its folder must pass `Reach` on its own, so
/// an AI app cannot widen its own reach by naming a folder, nor keep a reach the designer has since turned off.
pub fn copy_sources(data_dir: &Path, user: &UserFolders, store: &Value) -> Sources {
    let named = |f: &PathBuf| crate::packages::is_local(f) && f.components().any(|c| matches!(c, Component::Normal(_)));
    let designer = list(store, "brands").iter().filter(|b| !made_by_ai(b)).map(|b| PathBuf::from(text(b, "folder"))).filter(named).collect();
    let mut closed = user.excluded.clone();
    closed.extend(protected(data_dir));
    Sources { postbell: vec![data_dir.join(crate::board::DIR).join(crate::board::FILES), data_dir.join(crate::crop::DIR)], designer, closed }
}

/// Where an AI app may reach: only the user's own folders (the default), or, when the designer turned on «Let AI apps
/// use files and folders anywhere» in Settings, any folder of this computer but the `protected` ones.
pub enum Reach<'a> {
    Own(&'a UserFolders),
    Anywhere(Vec<PathBuf>),
}

impl Reach<'_> {
    /// Whether the real path `real` is where an AI app may reach.
    pub fn holds(&self, real: &Path) -> bool {
        match self {
            Reach::Own(user) => user.hold(real),
            Reach::Anywhere(protected) => refused(real, protected).is_none(),
        }
    }
}

/// Whether the file at its real place `real`, read from the open file's handle, may be copied by an AI app: on a drive of
/// this computer, and in one of `sources` or where `reach` allows.
pub fn source_allowed(real: &Path, reach: &Reach, sources: &Sources) -> Result<(), String> {
    if !crate::packages::is_local(real) {
        return Err("it is on a network drive: Postbell copies only files on this computer".into());
    }
    if sources.hold(real) || reach.holds(real) {
        return Ok(());
    }
    let shown = real.display().to_string();
    let shown = shown.strip_prefix(r"\\?\").unwrap_or(&shown);
    Err(match reach {
        Reach::Own(user) => format!(
            "{shown} is not one of the designer's own files: Postbell copies only files in the user folder {} (not AppData or a folder whose name starts with a dot), in Documents, in a folder the designer set for a brand in Postbell's window or on a board; ask the designer to put the file in one of them",
            user.profile.display()
        ),
        Reach::Anywhere(protected) => format!("{shown} is in a system or app data folder ({}): Postbell does not copy files from there", refused(real, protected).unwrap_or_default()),
    })
}

/// A folder as typed, without the blanks around it. U+FEFF goes too: the window's trim takes it, so a folder kept with
/// it would be checked here under one name and respelled by the window into another.
pub fn trim_folder(raw: &str) -> &str {
    raw.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}')
}

/// Eight hex digits no earlier account id is likely to have: from this process's random hash keys and the clock.
fn fresh_part() -> String {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos()));
    format!("{:08x}", h.finish() as u32)
}

/// `raw` when it may name a brand folder: an absolute path on a drive of this computer, below a drive's root, with no
/// `..`. It reads only the text, so a network path is refused before anything contacts its computer.
pub fn folder_form(raw: &str) -> Result<&str, String> {
    let folder = trim_folder(raw);
    if folder.chars().count() > FOLDER_MAX {
        return Err(format!("folder: at most {FOLDER_MAX} characters"));
    }
    let path = Path::new(folder);
    let normal = path.components().filter(|c| matches!(c, Component::Normal(_))).count();
    if !crate::packages::is_local(path) || normal == 0 || path.components().any(|c| c == Component::ParentDir) {
        return Err("folder: an absolute path to a folder on a drive of this computer, such as <user folder>\\Documents\\Postbell\\acme; not a drive's root, a network path or a path with ..".into());
    }
    if path.components().any(|c| matches!(c, Component::Normal(n) if n.to_str().is_some_and(crate::packages::rewritten))) {
        return Err("folder: a folder's name may not end in a period or a space, hold a colon or be one Windows reserves, such as con or nul: choose another name".into());
    }
    Ok(folder)
}

/// The brand folder an AI app names, as `folder_form` allows it, away from the `protected` folders and, without `Reach::Anywhere`, inside the user's own folders; it is created when
/// missing. The part that exists is followed to its real place first, so nothing is made in a refused folder.
pub fn brand_folder(raw: &str, protected: &[PathBuf], reach: &Reach) -> Result<String, String> {
    let folder = folder_form(raw)?;
    let path = Path::new(folder);
    let wrong = |p: &Path| refused(p, protected).or_else(|| (!crate::packages::is_local(p)).then(|| "a network drive".to_string()));
    let real = real_path(path).map_err(|e| format!("folder: {e}"))?;
    let own = |p: &Path| match reach {
        Reach::Own(user) => user.hold(p),
        Reach::Anywhere(_) => true,
    };
    if let (Reach::Own(user), false) = (reach, own(&real)) {
        return Err(format!(
            "folder: an AI app makes brand folders only in the user folder {} (not AppData), such as {}; leave folder out for that default. A folder elsewhere, on another drive for example, is set in Postbell's window",
            user.profile.display(),
            user.documents.join("Postbell").join("acme").display()
        ));
    }
    if let Some(p) = wrong(path).or_else(|| wrong(&real)) {
        return Err(format!("folder: {folder} is, holds or leads to a system or app data folder or a network drive ({p}): choose a folder of its own on this computer"));
    }
    fs::create_dir_all(path).map_err(|e| format!("folder: cannot create {folder}: {e}"))?;
    // Checked again as made, in case the folder changed in between.
    let made = fs::canonicalize(path).map_err(|e| format!("folder: cannot open {folder}: {e}"))?;
    if !made.is_dir() || wrong(&made).is_some() || !own(&made) {
        return Err(format!("folder: {folder} leads to a system or app data folder or out of the user folder, or is not a folder"));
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
    // The password vault keeps entries by account id, and one a removed or imported-away account left behind must never
    // show as this account's: so an id no account had before, unlike the window's own, which replaces the vault entry.
    let id = unique_id(&format!("{brand}-{}-{}", d.network, fresh_part()), &taken);
    let account = json!({"id": id, "brand": brand, "network": d.network, "handle": handle, "language": d.language, "times": {}});
    store["accounts"].as_array_mut().ok_or("Postbell's data file has no account list")?.push(account);
    Ok(json!({"id": id, "network": d.network, "handle": handle, "language": d.language}))
}

/// Adds a brand as `addBrand` does: the id from the folder's name (the `brand` its packages carry), else from the name;
/// the first sticker no brand shows yet; marked as made by an AI app (`made_by_ai`). `folder` is checked by `brand_folder` first.
pub fn add_brand(store: &mut Value, name: &str, folder: &str) -> Result<String, String> {
    let name = clean_name(name).ok_or("name: the brand's name, 1 to 80 characters")?;
    let brands = list(store, "brands");
    if brands.len() >= MAX_BRANDS {
        return Err(format!("Postbell already has {} brands, the most an AI app may reach: the designer adds more in Postbell", brands.len()));
    }
    if let Some(b) = brands.iter().find(|b| name_key(text(b, "name")) == name_key(&name)) {
        return Err(format!("name: a brand named {:?} exists: call list_brands", text(b, "name")));
    }
    if let Some(b) = brands.iter().find(|b| folder_key(text(b, "folder")) == folder_key(folder)) {
        return Err(format!("folder: the brand {:?} already uses this folder", text(b, "name")));
    }
    // A stored brand folder on the network is compared by name only: resolving it would contact that computer.
    let resolved = |f: &str| crate::packages::stays_local(Path::new(f)).then(|| fs::canonicalize(f).ok()).flatten();
    if let Ok(real) = real_path(Path::new(folder)) {
        for b in brands {
            let Some(other) = resolved(text(b, "folder")) else { continue };
            if other == real {
                return Err(format!("folder: the brand {:?} already uses this folder", text(b, "name")));
            }
            // The scan of one would also find, and count, the posts of the other, in its `ai/<id>`.
            let read_with = |inner: &Path, outer: &Path| inner.strip_prefix(outer).is_ok_and(|rest| rest.components().count() + 2 <= crate::packages::FIND_DEPTH);
            // A package's files are listed with all below it, so a brand in one would fill that list instead.
            let in_package = || real.ancestors().take_while(|a| a.starts_with(&other)).any(|a| fs::symlink_metadata(a.join("manifest.json")).is_ok());
            if read_with(&real, &other) || read_with(&other, &real) || in_package() {
                return Err(format!("folder: it lies right in the folder of the brand {:?}, in one of its posts, or holds it: choose a folder beside it", text(b, "name")));
            }
        }
    }
    let base = folder.split(['\\', '/']).rfind(|p| !p.is_empty()).unwrap_or("");
    let from_folder = slug(base, "");
    let first = if from_folder.is_empty() { slug(&name, "marka") } else { from_folder };
    let taken: Vec<&str> = brands.iter().map(|b| text(b, "id")).collect();
    let id = unique_id(&first, &taken);
    let shown: Vec<&str> = brands.iter().map(|b| sticker_of(text(b, "id"), text(b, "sticker"))).collect();
    let sticker = STICKERS.iter().find(|s| !shown.contains(s)).unwrap_or(&"camera");
    let brand = json!({"id": id, "name": name, "sticker": sticker, "folder": folder, "madeBy": "ai"});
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
        assert_eq!(trim_folder(" C:/Brands/Acme\u{feff}\t"), "C:/Brands/Acme", "what the window's trim takes goes here too");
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
        let user = UserFolders { profile: d.to_path_buf(), documents: d.join("Documents"), excluded: vec![d.join("AppData")] };
        let ok = d.join("brands").join("acme");
        assert_eq!(brand_folder(&ok.display().to_string(), &guarded, &Reach::Own(&user)).unwrap(), ok.display().to_string());
        assert!(ok.is_dir(), "a missing folder is created");
        assert!(brand_folder("relative/acme", &guarded, &Reach::Own(&user)).is_err());
        assert!(brand_folder(r"\\host\share\acme", &guarded, &Reach::Own(&user)).is_err());
        assert!(brand_folder(&format!("{}/../x", ok.display()), &guarded, &Reach::Own(&user)).is_err());
        assert!(brand_folder(&data.join("boards").display().to_string(), &guarded, &Reach::Own(&user)).is_err(), "inside Postbell's data");
        assert!(brand_folder(&d.display().to_string(), &guarded, &Reach::Own(&user)).is_err(), "a folder holding Postbell's data");
        assert!(brand_folder(&windows.join("acme").display().to_string(), &guarded, &Reach::Own(&user)).is_err());
        assert!(brand_folder("C:/", &guarded, &Reach::Own(&user)).is_err());
        // Spellings that reach a protected folder by its real place are refused before anything is made there.
        fs::create_dir_all(&windows).unwrap();
        assert!(brand_folder(&format!("{}./acme", windows.display()), &guarded, &Reach::Own(&user)).is_err(), "a trailing dot");
        for name in ["Acme Inc.", "Acme .", "Acme. /posts"] {
            let err = brand_folder(&format!("{}/{name}", d.display()), &guarded, &Reach::Own(&user)).unwrap_err();
            assert!(err.contains("may not end in a period"), "{name}: {err}");
        }
        // Windows may name a protected folder with a period it drops: its real place is guarded all the same.
        #[cfg(windows)]
        assert!(refused(&real_path(&windows.join("acme")).unwrap(), &[PathBuf::from(format!("{}.", windows.display()))]).is_some());
        #[cfg(windows)]
        {
            let link = d.join("brands").join("link");
            let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(&windows).output().unwrap();
            assert!(made.status.success(), "{made:?}");
            assert!(brand_folder(&link.join("acme").display().to_string(), &guarded, &Reach::Own(&user)).is_err(), "a junction");
            fs::remove_dir(&link).unwrap();
        }
        assert!(!windows.join("acme").exists(), "nothing made in the protected folder");
        let names: Vec<String> = protected(&data).iter().map(|p| p.display().to_string()).collect();
        assert!(names.contains(&data.display().to_string()));
        #[cfg(windows)]
        assert_eq!(known_folders().len(), 8, "read from Windows, with no environment variable");
        // Every app data folder stays closed with AI apps allowed anywhere, by the list Windows gives.
        #[cfg(windows)]
        {
            let anywhere = Reach::Anywhere(protected(&data));
            let sources = copy_sources(&data, &user, &json!({"brands": []}));
            for f in ["roaming", "local", "locallow"] {
                let at = user_folder(f).unwrap().join("postbell-test-none");
                assert!(source_allowed(&at.join("a.png"), &anywhere, &sources).is_err(), "{f}");
                assert!(brand_folder(&at.display().to_string(), &protected(&data), &anywhere).is_err(), "{f}");
                assert!(!at.exists(), "nothing made in {f}");
            }
        }
        if let Some(w) = std::env::var_os("windir") {
            assert!(names.contains(&w.to_string_lossy().to_string()));
        }
    }

    /// The 8.3 short name Windows gives `p`, as a known folder may be named.
    #[cfg(windows)]
    fn short(p: &Path) -> PathBuf {
        use std::os::windows::process::CommandExt;
        let out = std::process::Command::new("cmd").raw_arg(format!("/C for %I in (\"{}\") do @echo %~sI", p.display())).output().unwrap();
        PathBuf::from(String::from_utf8_lossy(&out.stdout).trim())
    }

    #[cfg(windows)]
    #[test]
    fn user_folders_named_by_short_names_still_hold_their_files() {
        let d = TestDir::new("brands-user-short-name-folder");
        let profile = d.join("Long Profile Name");
        fs::create_dir_all(profile.join("Pictures")).unwrap();
        let named = short(&profile);
        if named == profile {
            return; // short names are off on this drive
        }
        let user = UserFolders { documents: named.join("Documents"), excluded: vec![named.join("AppData")], profile: named };
        assert!(user.hold(&fs::canonicalize(profile.join("Pictures")).unwrap()), "a real path under a profile named by its short name");
        assert!(!user.hold(&profile.join("AppData").join("Local")), "an excluded folder that does not exist yet");
        let mine = profile.join("Documents").join("Postbell").join("acme");
        assert!(brand_folder(&mine.display().to_string(), &[], &Reach::Own(&user)).is_ok() && mine.is_dir(), "Documents not made yet");
        assert!(brand_folder(&profile.join("AppData").join("x").display().to_string(), &[], &Reach::Own(&user)).is_err());
        assert!(refused(&real_path(&profile.join("AppData").join("y")).unwrap(), &[short(&d).join("Long Profile Name").join("AppData")]).is_some(), "a protected folder named by a short name");
    }

    #[test]
    fn only_the_designer_s_brand_folders_widen_where_ai_files_come_from() {
        let d = TestDir::new("brands-sources");
        let users = d.join("Users");
        let profile = users.join("me");
        let data = profile.join("AppData").join("Local").join("Postbell");
        let work = d.join("Work");
        let user = UserFolders { profile: profile.clone(), documents: profile.join("Documents"), excluded: vec![profile.join("AppData"), users.join("Public")] };
        let store = json!({"brands": [
            {"id": "all", "folder": users},
            {"id": "work", "folder": work},
            {"id": "pictures", "folder": profile.join("Pictures"), "madeBy": "ai"},
            {"id": "public", "folder": users.join("Public").join("brand"), "madeBy": "ai"}
        ]});
        let sources = copy_sources(&data, &user, &store);
        let file = |p: PathBuf| {
            fs::create_dir_all(&p).unwrap();
            fs::write(p.join("pic.png"), b"x").unwrap();
            fs::canonicalize(p.join("pic.png")).unwrap()
        };
        let allowed = |p: PathBuf, reach: &Reach| source_allowed(&file(p), reach, &sources).is_ok();
        let own = Reach::Own(&user);
        assert!(allowed(work.join("2026").join("work.v2"), &own), "a designer's brand folder, below the user folder or not");
        assert!(allowed(users.join("other").join("Pictures"), &own), "below a broad folder the designer chose");
        assert!(allowed(profile.join("Pictures").join("trip"), &own), "an AI app's brand folder the user folder's rules allow");
        assert!(allowed(data.join("boards").join("files"), &own) && allowed(data.join("crops"), &own), "Postbell's own boards and crops");
        for (p, why) in [
            (profile.join("Pictures").join(".hidden"), "a dot folder in an AI app's brand folder"),
            (users.join("Public").join("brand"), "an AI app's brand folder outside the user folder's rules"),
            (profile.join("AppData").join("Roaming").join("app"), "AppData below a designer's broad folder"),
            (users.join("other").join("AppData").join("Local"), "another user's AppData"),
            (users.join("other").join(".ssh"), "a dot folder below a designer's broad folder"),
            (work.join(".git"), "a dot folder below a designer's brand folder"),
            (users.join("Public").join("shared"), "Public below a designer's broad folder"),
            (data.join("store"), "Postbell's data below a designer's broad folder"),
        ] {
            assert!(!allowed(p, &own), "{why}");
        }
        // A closed folder the designer chose, or one holding it, is the designer's choice.
        let inside_public = TestDir::new("brands-sources-public");
        let user = UserFolders { profile: profile.clone(), documents: profile.join("Documents"), excluded: vec![inside_public.to_path_buf()] };
        let chosen = copy_sources(&data, &user, &json!({"brands": [{"id": "p", "folder": inside_public.join("brand")}]}));
        assert!(source_allowed(&file(inside_public.join("brand").join("set")), &Reach::Own(&user), &chosen).is_ok());
        // With AI apps allowed anywhere, an AI app's brand folder is reached as any folder is, and AppData still is not.
        let anywhere = Reach::Anywhere(vec![profile.join("AppData")]);
        assert!(allowed(users.join("Public").join("brand"), &anywhere));
        assert!(!allowed(profile.join("AppData").join("Local").join("app"), &anywhere));
    }

    #[test]
    fn a_brand_folder_longer_than_the_store_allows_is_refused() {
        let store_ts = include_str!("../../src/core/store.ts");
        assert!(store_ts.contains(&format!("folder: str({FOLDER_MAX})")), "the limit matches the window's store schema");
        let d = TestDir::new("brands-long");
        let user = UserFolders { profile: d.to_path_buf(), documents: d.join("Documents"), excluded: vec![] };
        let long = d.join("a".repeat(FOLDER_MAX));
        let err = brand_folder(&long.display().to_string(), &[], &Reach::Own(&user)).unwrap_err();
        assert!(err.contains("at most 1000 characters"), "{err}");
        assert!(!long.exists(), "nothing made");
    }

    #[test]
    fn an_ai_brand_folder_stays_in_the_user_s_own_folders() {
        let d = TestDir::new("brands-user");
        let other = TestDir::new("brands-user-other");
        let profile = d.join("profile");
        let public = d.join("Public");
        fs::create_dir_all(&public).unwrap();
        let user = UserFolders { profile: profile.clone(), documents: profile.join("Documents"), excluded: vec![profile.join("AppData"), public.clone()] };
        let mine = profile.join("Documents").join("Postbell").join("acme");
        assert!(brand_folder(&mine.display().to_string(), &[], &Reach::Own(&user)).is_ok() && mine.is_dir());
        let refused = |p: &Path, why: &str| assert!(brand_folder(&p.display().to_string(), &[], &Reach::Own(&user)).unwrap_err().contains("only in the user folder"), "{why}");
        refused(&public.join("acme"), "Public");
        refused(&profile.join("AppData").join("Local").join("acme"), "AppData");
        refused(&other.join("acme"), "another folder outside the profile");
        #[cfg(windows)]
        {
            let link = profile.join("link");
            let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(&public).output().unwrap();
            assert!(made.status.success(), "{made:?}");
            refused(&link.join("acme"), "a junction from the profile to Public");
            fs::remove_dir(&link).unwrap();
        }
        assert!(!public.join("acme").exists() && !other.join("acme").exists(), "nothing made outside");
        #[cfg(windows)]
        {
            let real = UserFolders::of_user();
            assert!(real.profile.is_dir() && real.excluded.contains(&real.profile.join("AppData")) && real.excluded.len() == 5, "read from Windows");
        }
    }
}
