mod alarms;
mod autostart;
mod backup;
mod board;
mod brands;
mod browsers;
mod crop;
mod data;
mod decision;
mod dialog;
mod draw;
mod fonts;
mod guides;
mod hand;
#[cfg(windows)]
mod language;
mod log;
mod logo;
mod mcp;
mod mcp_pages;
mod mcp_rules;
mod media;
mod open;
mod packaging;
mod packages;
mod posts;
mod restore;
mod session;
#[cfg(windows)]
mod setup;
#[cfg(windows)]
mod setup_win;
mod store;
#[cfg(test)]
mod test_dir;
mod tray;
mod vault;

use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};
use store::PortErr;
use tauri::{AppHandle, Manager, State};

/// Sent to the UI; the shape is a contract with `parseAppInfo` in `src/core/app-info.ts`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    /// Installed from a Store package; Windows then removes the app and its folders, but not its passwords.
    pub packaged: bool,
    /// Packaged only: the full path of the `postbell.exe` alias. AI apps get this path, never the bare name, which some
    /// resolve in their working folder first and so could start a `postbell.exe` placed there.
    #[serde(rename = "mcpPath", skip_serializing_if = "Option::is_none")]
    pub mcp_path: Option<String>,
}

/// Command-line flags:
/// - `--self-test <file>`: never shows the window; writes the rendered text and `AppInfo` to the file, then exits.
/// - `--self-test-add-record`: the UI adds a trial record during self-test.
/// - `--self-test-stay`: keeps running, hidden, after the report.
/// - `--data-dir <folder>`: keeps the store here instead of the app data folder.
/// - `--draw`: draws the pages of the job on stdin without showing a window, then exits (`draw.rs`).
/// - `--background`: starts without showing the window; the Run value of «Bilgisayar açılınca başlat» passes it.
#[derive(Debug, Default, PartialEq)]
pub struct Options {
    pub self_test: Option<PathBuf>,
    pub add_record: bool,
    pub stay: bool,
    pub data_dir: Option<PathBuf>,
    pub background: bool,
}

impl Options {
    /// A test copy keeps its vault entries and its Run value apart from the real ones.
    fn test_copy(&self) -> bool {
        self.data_dir.is_some() || self.self_test.is_some()
    }
}

pub fn parse_args(args: &[String]) -> Result<Options, String> {
    let value = |flag: &str, code: &str| -> Result<Option<PathBuf>, String> {
        match args.iter().position(|a| a == flag) {
            None => Ok(None),
            Some(i) => match args.get(i + 1) {
                Some(p) if !p.starts_with("--") => Ok(Some(PathBuf::from(p))),
                _ => Err(format!("{code}: {flag} needs a path")),
            },
        }
    };
    let o = Options {
        self_test: value("--self-test", "SELF_TEST_PATH_MISSING")?,
        add_record: args.iter().any(|a| a == "--self-test-add-record"),
        stay: args.iter().any(|a| a == "--self-test-stay"),
        data_dir: value("--data-dir", "DATA_DIR_MISSING")?,
        background: args.iter().any(|a| a == autostart::BACKGROUND),
    };
    if (o.add_record || o.stay) && o.self_test.is_none() {
        return Err("SELF_TEST_FLAG_ALONE: --self-test-add-record and --self-test-stay need --self-test".into());
    }
    // The trial record is a write, so it never goes to the user's own store.
    if o.add_record && o.data_dir.is_none() {
        return Err("SELF_TEST_RECORD_NEEDS_DATA_DIR: --self-test-add-record needs --data-dir".into());
    }
    Ok(o)
}

struct DataDir(PathBuf);
struct Registry(Mutex<packages::Registry>);

impl Registry {
    fn allow_list(&self) -> Result<MutexGuard<'_, packages::Registry>, PortErr> {
        self.0.lock().map_err(|_| PortErr::new("FOLDER_READ", "allow list is locked"))
    }
}

#[derive(Serialize)]
struct SelfTestReport<'a> {
    app_info: &'a AppInfo,
    rendered: &'a str,
}

#[derive(Serialize)]
struct SelfTestOptions {
    active: bool,
    add_record: bool,
}

#[derive(Serialize)]
struct StoreText {
    path: String,
    text: Option<String>,
    // Names `text` for the next save; none when there is no file yet.
    rev: Option<String>,
}

fn info(app: &AppHandle) -> AppInfo {
    let p = app.package_info();
    let packaged = packaging::current() == packaging::Install::Packaged;
    let mcp_path = packaged
        .then(|| std::env::var_os("LOCALAPPDATA"))
        .flatten()
        .map(|d| PathBuf::from(d).join("Microsoft").join("WindowsApps").join("postbell.exe"))
        .filter(|p| crate::packages::is_local(p))
        .map(|p| p.display().to_string());
    AppInfo { name: p.name.clone(), version: p.version.to_string(), packaged, mcp_path }
}

fn remember_folders(registry: &Registry, text: &str) {
    if let Ok(mut r) = registry.0.lock() {
        r.set(store::brand_folders(text));
    }
}

#[tauri::command]
fn app_info(app: AppHandle) -> AppInfo {
    info(&app)
}

#[tauri::command]
fn self_test_options(options: State<Options>) -> SelfTestOptions {
    SelfTestOptions { active: options.self_test.is_some(), add_record: options.add_record }
}

/// On the blocking pool: reading the store and finding each brand folder's real path touches the disk.
#[tauri::command]
async fn store_load(app: AppHandle) -> Result<StoreText, PortErr> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = &app.state::<DataDir>().0;
        let text = store::load(dir)?;
        if let Some(t) = &text {
            remember_folders(&app.state::<Registry>(), t);
        }
        let rev = text.as_deref().map(store::rev);
        Ok(StoreText { path: store::path(dir).to_string_lossy().into_owned(), text, rev })
    })
    .await
    .map_err(|e| PortErr::new("STORE_READ", e))?
}

/// The store file's size and time, for the window to notice a change cheaply before it reads the file again.
#[tauri::command]
async fn store_stamp(app: AppHandle) -> Result<Option<String>, PortErr> {
    let dir = app.state::<DataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || store::stamp(&dir)).await.map_err(|e| PortErr::new("STORE_READ", e))?
}

/// On the blocking pool like `board_write`: the save waits for `store.lock`, which `postbell --mcp` may hold.
#[tauri::command]
async fn store_save(app: AppHandle, text: String, previous: Option<String>) -> Result<String, PortErr> {
    let dir = app.state::<DataDir>().0.clone();
    let saved = text.clone();
    let rev = tauri::async_runtime::spawn_blocking(move || store::save(&dir, &saved, previous.as_deref())).await.map_err(|e| PortErr::new("STORE_WRITE", e))??;
    remember_folders(&app.state::<Registry>(), &text);
    Ok(rev)
}

#[tauri::command]
fn board_read(board: String, dir: State<DataDir>) -> Result<board::Text, PortErr> {
    board::read(&dir.0, &board)
}

/// The image's bytes come as the raw request body: a JSON array of numbers would be four times their size.
#[tauri::command]
fn board_image_put(request: tauri::ipc::Request<'_>, dir: State<DataDir>) -> Result<board::Stored, PortErr> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => board::put_image(&dir.0, bytes),
        tauri::ipc::InvokeBody::Json(_) => Err(PortErr::new("BOARD_IMAGE", "the image must come as raw bytes")),
    }
}

/// On the blocking pool like `packages_hash`: each page file is hashed to find its crop.
#[tauri::command]
async fn crops_find(app: AppHandle, folder: String, dir: String, paths: Vec<String>) -> Result<Vec<Option<crop::Crop>>, PortErr> {
    let registry = app.state::<Registry>().allow_list()?.clone();
    let data = app.state::<DataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || crop::find(&data, &registry, &folder, &dir, &paths)).await.map_err(|e| PortErr::new("FOLDER_READ", e))?
}

/// The cropped image comes as the raw request body like `board_image_put`, the page it is for as percent-encoded JSON in
/// the `postbell-crop` header; on the blocking pool, as the page file is hashed.
#[tauri::command]
async fn crop_put(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<crop::Crop, PortErr> {
    let target: crop::Target = request
        .headers()
        .get("postbell-crop")
        .and_then(|v| v.to_str().ok())
        .and_then(media::decode)
        .and_then(|t| serde_json::from_str(&t).ok())
        .ok_or_else(|| PortErr::new("CROP_IMAGE", "the page to crop is not named"))?;
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        tauri::ipc::InvokeBody::Json(_) => return Err(PortErr::new("CROP_IMAGE", "the image must come as raw bytes")),
    };
    let registry = app.state::<Registry>().allow_list()?.clone();
    let data = app.state::<DataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || crop::put(&data, &registry, &target, &bytes)).await.map_err(|e| PortErr::new("CROP_WRITE", e))?
}

#[tauri::command]
fn crop_remove(source: String, dir: State<DataDir>) -> Result<(), PortErr> {
    crop::remove(&dir.0, &source)
}

#[tauri::command]
fn crop_reveal(file: String, dir: State<DataDir>) -> Result<(), PortErr> {
    let path = crop::stored(&dir.0, &file).ok_or_else(|| PortErr::new("FILE_MISSING", &file))?;
    open::reveal(&path)
}

/// On the blocking pool: the write waits for `boards/.lock`, which `postbell --mcp` may hold, and the window must not freeze meanwhile.
#[tauri::command]
async fn board_write(board: String, text: String, previous: Option<String>, dir: State<'_, DataDir>) -> Result<String, PortErr> {
    let dir = dir.0.clone();
    tauri::async_runtime::spawn_blocking(move || board::write(&dir, &board, &text, previous.as_deref())).await.map_err(|e| PortErr::new("BOARD_WRITE", e))?
}

/// On the blocking pool like `board_write`.
#[tauri::command]
async fn board_remove(board: String, dir: State<'_, DataDir>) -> Result<(), PortErr> {
    let dir = dir.0.clone();
    tauri::async_runtime::spawn_blocking(move || board::remove(&dir, &board)).await.map_err(|e| PortErr::new("BOARD_WRITE", e))?
}

#[tauri::command]
fn store_backup(dir: State<DataDir>) -> Result<String, PortErr> {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    store::backup(&dir.0, secs).map(|p| p.to_string_lossy().into_owned())
}

/// A large brand folder takes seconds to scan, so this runs on the blocking pool with a copy of the allow list: the window
/// and the media protocol never wait for it.
#[tauri::command]
async fn packages_read(app: AppHandle, folder: String) -> Result<Vec<packages::PackageDir>, PortErr> {
    let registry = app.state::<Registry>().allow_list()?.clone();
    tauri::async_runtime::spawn_blocking(move || packages::read(&registry, &folder)).await.map_err(|e| PortErr::new("FOLDER_READ", e))?
}

/// A video takes seconds to hash, so this runs on the blocking pool like `packages_read`.
#[tauri::command]
async fn packages_hash(app: AppHandle, folder: String, dir: String, paths: Vec<String>) -> Result<Vec<packages::Hashed>, PortErr> {
    let registry = app.state::<Registry>().allow_list()?.clone();
    tauri::async_runtime::spawn_blocking(move || packages::hash(&registry, &folder, &dir, &paths))
        .await
        .map_err(|e| PortErr::new("FOLDER_READ", e))?
}

/// On the blocking pool like `packages_hash`: the text may be 16 MiB, and a rename over a file another program reads is retried for seconds.
#[tauri::command]
async fn decision_write(app: AppHandle, folder: String, dir: String, change: decision::Change) -> Result<decision::Stamp, PortErr> {
    let registry = app.state::<Registry>().allow_list()?.clone();
    tauri::async_runtime::spawn_blocking(move || decision::write(&registry, &folder, &dir, &change))
        .await
        .map_err(|e| PortErr::new("DECISION_WRITE", e))?
}

/// On the blocking pool, as every post command: a brand folder may be on a slow drive.
#[tauri::command]
async fn post_begin(app: AppHandle, folder: String, brand: String, id: String) -> Result<(), PortErr> {
    on_posts(app, move |r| posts::begin(r, &folder, &brand, &id)).await
}

/// The part's bytes come as the raw request body like `board_image_put`, where they go as percent-encoded JSON in the
/// `postbell-post` header.
#[tauri::command]
async fn post_put(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<Option<decision::Stamp>, PortErr> {
    let (part, bytes) = sent_file::<posts::Part>(&request, "postbell-post")?;
    on_posts(app, move |r| posts::put(r, &part, &bytes)).await
}

/// A file the window sends: its bytes are the request's body, and what it is stands as percent-encoded JSON in `header`.
fn sent_file<T: serde::de::DeserializeOwned>(request: &tauri::ipc::Request<'_>, header: &str) -> Result<(T, Vec<u8>), PortErr> {
    let what = request
        .headers()
        .get(header)
        .and_then(|v| v.to_str().ok())
        .and_then(media::decode)
        .and_then(|t| serde_json::from_str(&t).ok())
        .ok_or_else(|| PortErr::new("POST_WRITE", "the file is not named"))?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err(PortErr::new("POST_WRITE", "the file must come as raw bytes")) };
    Ok((what, bytes.clone()))
}

#[tauri::command]
async fn logo_save(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, PortErr> {
    let (logo, bytes) = sent_file::<logo::Logo>(&request, "postbell-logo")?;
    on_posts(app, move |r| logo::save(r, &logo, &bytes)).await
}

#[tauri::command]
async fn post_save(app: AppHandle, folder: String, dir: String, manifest: String, previous: Option<decision::Stamp>, pages: Option<String>) -> Result<(), PortErr> {
    on_posts(app, move |r| posts::save(r, &folder, &dir, &manifest, previous.as_ref(), pages.as_deref())).await
}

#[tauri::command]
async fn post_discard(app: AppHandle, folder: String, dir: String) -> Result<(), PortErr> {
    on_posts(app, move |r| posts::discard(r, &folder, &dir)).await
}

#[tauri::command]
async fn post_remove(app: AppHandle, folder: String, dir: String) -> Result<(), PortErr> {
    on_posts(app, move |r| posts::remove(r, &folder, &dir)).await
}

#[tauri::command]
async fn fonts_list() -> Result<Vec<String>, PortErr> {
    tauri::async_runtime::spawn_blocking(fonts::list).await.map_err(|e| PortErr::new("FOLDER_READ", e))
}

async fn on_posts<T: Send + 'static>(app: AppHandle, run: impl FnOnce(&packages::Registry) -> Result<T, PortErr> + Send + 'static) -> Result<T, PortErr> {
    let registry = app.state::<Registry>().allow_list()?.clone();
    tauri::async_runtime::spawn_blocking(move || run(&registry)).await.map_err(|e| PortErr::new("POST_WRITE", e))?
}

#[tauri::command]
fn file_reveal(folder: String, files: Vec<open::Shown>, registry: State<Registry>) -> Result<(), PortErr> {
    open::reveal(&open::shown(&*registry.allow_list()?, &folder, &files)?)
}

/// Runs `f` on the window's own thread, which dragging and the clipboard need, once the call that asked for it is over:
/// a drag has its own message loop and would hold the page up inside it.
async fn with_files<T: Send + 'static>(
    app: AppHandle,
    folder: String,
    files: Vec<hand::Handed>,
    f: impl FnOnce(&tauri::WebviewWindow, &[PathBuf]) -> Result<T, PortErr> + Send + 'static,
) -> Result<T, PortErr> {
    let paths = hand::paths(&*app.state::<Registry>().allow_list()?, &app.state::<DataDir>().0, &folder, &files)?;
    let window = app.get_webview_window("main").ok_or_else(|| PortErr::new("FILE_HAND", "WINDOW_MISSING"))?;
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    app.run_on_main_thread(move || {
        let _ = tx.blocking_send(f(&window, &paths));
    })
    .map_err(|e| PortErr::new("FILE_HAND", e))?;
    rx.recv().await.unwrap_or_else(|| Err(PortErr::new("FILE_HAND", "no answer")))
}

/// Drags the files out of the window with the mouse button already down; false when they were dropped nowhere.
#[tauri::command]
async fn files_drag(app: AppHandle, folder: String, files: Vec<hand::Handed>) -> Result<bool, PortErr> {
    with_files(app, folder, files, |w, paths| {
        let hwnd = w.hwnd().map_err(|e| PortErr::new("FILE_HAND", e))?;
        hand::drag(hwnd, paths).map_err(|e| PortErr::new("FILE_HAND", e))
    })
    .await
}

#[tauri::command]
async fn files_copy(app: AppHandle, folder: String, files: Vec<hand::Handed>) -> Result<(), PortErr> {
    with_files(app, folder, files, |_, paths| hand::copy(paths).map_err(|e| PortErr::new("FILE_HAND", e))).await
}

/// The target is resolved again after the dialog, because the store may change while it is open.
#[tauri::command]
async fn file_restore(app: AppHandle, folder: String, path: String) -> Result<&'static str, PortErr> {
    let target = || restore::restore_target(&*app.state::<Registry>().allow_list()?, &folder, &path);
    let Some(first) = target()? else { return Ok("present") };
    let name = first.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let owner = dialog_owner(&app)?;
    let picked = tauri::async_runtime::spawn_blocking(move || dialog::pick_file(owner, &name))
        .await
        .map_err(|e| PortErr::new("DIALOG_FAILED", e))??;
    let Some(source) = picked else { return Ok("cancelled") };
    let Some(dest) = target()? else { return Ok("present") };
    let again = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let inside = |p: &std::path::Path| again.state::<Registry>().allow_list().is_ok_and(|r| r.contains(p));
        restore::copy_into(std::path::Path::new(&source), &dest, &inside)
    })
        .await
        .map_err(|e| PortErr::new("FILE_WRITE", e))??;
    Ok("copied")
}

#[tauri::command]
fn share_page_open(platform: String, text: String, page: Option<String>, opens_in: Option<browsers::Place>) -> Result<&'static str, PortErr> {
    let (url, dropped) = open::share_url(&platform, &text, page.as_deref()).ok_or_else(|| PortErr::new("OPEN_FAILED", format!("unknown platform: {platform}")))?;
    match opens_in {
        Some(place) => browsers::open(&place, &url)?,
        None => open::open_url(&url)?,
    }
    Ok(if dropped { "text-dropped" } else { "opened" })
}

#[tauri::command]
async fn browser_profiles() -> Result<Vec<browsers::Profile>, PortErr> {
    tauri::async_runtime::spawn_blocking(browsers::list).await.map_err(|e| PortErr::new("FOLDER_READ", e))
}

/// Opens a post link from the store; one not on the platform's own site is refused, not opened.
#[tauri::command]
fn post_open(platform: String, url: String) -> Result<(), PortErr> {
    let url = open::post_url(&platform, &url).ok_or_else(|| PortErr::new("OPEN_FAILED", "not a post link of this platform"))?;
    open::open_url(&url)
}

/// Parses a command's JSON text argument. Errors name only the kind and position: serde's own message can quote values, which must not reach the log.
fn parse_json<T: serde::de::DeserializeOwned>(text: &str) -> Result<T, String> {
    serde_json::from_str(text).map_err(|e| format!("{:?}, line {}, column {}", e.classify(), e.line(), e.column()))
}

/// The plan arrives as JSON text because Tauri never calls a command whose typed argument fails to parse, so the failure would not be logged.
#[tauri::command]
fn alarms_set(plan: String, service: State<Arc<alarms::Service>>, log: State<Arc<log::Log>>) -> Result<(), PortErr> {
    match parse_json::<alarms::Plan>(&plan) {
        Ok(plan) => {
            let n = service.set(plan);
            log.line(&format!("alarms: {n}"));
            Ok(())
        }
        Err(e) => {
            log.line(&format!("ALARMS_REJECTED: {e}"));
            Err(PortErr::new("ALARMS_REJECTED", e))
        }
    }
}

/// Texts arrive as JSON text for the same reason as `alarms_set`.
#[tauri::command]
fn tray_set(app: AppHandle, texts: String, hide_on_close: bool, tray: State<tray::Tray>, options: State<Options>, log: State<Arc<log::Log>>) -> Result<(), PortErr> {
    let texts = parse_json::<tray::Texts>(&texts).map_err(|e| {
        log.line(&format!("TRAY_REJECTED: {e}"));
        PortErr::new("TRAY_REJECTED", e)
    })?;
    tray.set_hide_on_close(hide_on_close);
    if options.self_test.is_some() {
        log.line(&format!("tray: off (self-test), {}", texts.open));
        return Ok(());
    }
    tray::set(&app, &tray, texts).map_err(|e| {
        log.line(&format!("TRAY_FAILED: {e}"));
        PortErr::new("TRAY_FAILED", e)
    })?;
    log.line(&format!("tray: on, close to tray {}", if hide_on_close { "on" } else { "off" }));
    Ok(())
}

/// A debug build also writes the test key, so a development exe never starts at sign-in. A package uses its startup task.
#[tauri::command]
fn autostart_set(on: bool, options: State<Options>, log: State<Arc<log::Log>>) -> Result<(), PortErr> {
    let state = if on { "on" } else { "off" };
    if packaging::current() == packaging::Install::Packaged && !options.test_copy() {
        logged(&log, autostart::set_task(on))?;
        log.line(&format!("autostart: {state} (startup task)"));
        return Ok(());
    }
    let test = options.test_copy() || cfg!(debug_assertions);
    let exe = std::env::current_exe().map_err(|e| PortErr::new("AUTOSTART_FAILED", e));
    logged(&log, exe.and_then(|exe| autostart::set(on, test, &exe)))?;
    log.line(&format!("autostart: {state}{}", if test { " (test key)" } else { "" }));
    Ok(())
}

/// A vault failure is logged with its code and detail, which never carry a secret (`vault::port_err`).
fn logged<T>(log: &log::Log, r: Result<T, PortErr>) -> Result<T, PortErr> {
    if let Err(e) = &r {
        log.line(&format!("{}: {}", e.code, e.detail));
    }
    r
}

#[tauri::command]
fn vault_status(accounts: Vec<String>, vault: State<vault::Vault>, log: State<Arc<log::Log>>) -> Result<Vec<vault::Status>, PortErr> {
    logged(&log, vault.status(&accounts))
}

#[tauri::command]
fn vault_write(
    account: String,
    password: Option<vault::Secret>,
    codes: Option<Vec<vault::Secret>>,
    replace: bool,
    vault: State<vault::Vault>,
    log: State<Arc<log::Log>>,
) -> Result<(), PortErr> {
    logged(&log, vault.write(&account, password, codes, replace))
}

/// The only command that hands a secret to the UI, which shows it for 30 seconds.
#[tauri::command]
fn vault_password(account: String, vault: State<vault::Vault>, log: State<Arc<log::Log>>) -> Result<vault::Secret, PortErr> {
    logged(&log, vault.password(&account))
}

#[tauri::command]
fn vault_copy(account: String, vault: State<vault::Vault>, log: State<Arc<log::Log>>) -> Result<(), PortErr> {
    logged(&log, vault.password(&account).and_then(|p| vault::copy(p, vault::CLEAR_AFTER)))
}

#[tauri::command]
fn vault_delete(account: String, vault: State<vault::Vault>, log: State<Arc<log::Log>>) -> Result<(), PortErr> {
    logged(&log, vault.delete(&account))
}

/// The backup file picked for a restore; the UI never hands the shell a path to read.
#[derive(Default)]
struct BackupPick(Mutex<Option<PathBuf>>);

#[derive(Serialize)]
struct BackupSaved {
    count: usize,
    created: i64,
}

/// Asks where to save, then writes the passphrase-encrypted backup of `accounts`; `None` if the dialog was cancelled.
#[tauri::command]
async fn vault_backup(app: AppHandle, accounts: Vec<backup::BackupAccount>, passphrase: vault::Secret, today: String) -> Result<Option<BackupSaved>, PortErr> {
    let log = app.state::<Arc<log::Log>>().inner().clone();
    logged(&log, backup::check_passphrase(&passphrase))?;
    let owner = dialog_owner(&app)?;
    let name = backup::file_name(&today);
    let picked = tauri::async_runtime::spawn_blocking(move || dialog::save_file(owner, &name)).await.map_err(|e| PortErr::new("DIALOG_FAILED", e))??;
    let Some(path) = picked else { return Ok(None) };
    let created = log::now_ms();
    let done = tauri::async_runtime::spawn_blocking(move || {
        let (bytes, count) = backup::seal(&app.state::<vault::Vault>(), &accounts, &passphrase, created, None)?;
        backup::save(std::path::Path::new(&path), &bytes)?;
        Ok(BackupSaved { count, created })
    })
    .await
    .map_err(|e| PortErr::new("BACKUP_FAILED", e))?;
    logged(&log, done).map(Some)
}

/// Asks for a backup file and keeps its path; returns the path for display, or `None` if cancelled.
#[tauri::command]
async fn backup_pick(app: AppHandle) -> Result<Option<String>, PortErr> {
    let owner = dialog_owner(&app)?;
    let picked = tauri::async_runtime::spawn_blocking(move || dialog::open_file(owner, "age")).await.map_err(|e| PortErr::new("DIALOG_FAILED", e))??;
    let path = picked.map(PathBuf::from);
    // Shown in the dialog only; the shell reads the file from the path it keeps, never from one the UI sends.
    let name = path.as_ref().map(|p| p.display().to_string());
    // A cancelled second pick keeps the file the dialog still shows.
    if path.is_some() {
        *app.state::<BackupPick>().0.lock().unwrap_or_else(|e| e.into_inner()) = path;
    }
    Ok(name)
}

/// Restores the picked backup into the vault for the accounts here; nothing is written unless the whole file opens.
#[tauri::command]
async fn vault_restore(app: AppHandle, passphrase: vault::Secret, accounts: Vec<String>) -> Result<backup::Restored, PortErr> {
    let log = app.state::<Arc<log::Log>>().inner().clone();
    let path = app.state::<BackupPick>().0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let Some(path) = path else { return Err(PortErr::new("BACKUP_NOT_PICKED", "no backup file picked")) };
    let done = tauri::async_runtime::spawn_blocking(move || {
        let bytes = backup::load(&path)?;
        backup::restore(&app.state::<vault::Vault>(), &bytes, &passphrase, &accounts)
    })
    .await
    .map_err(|e| PortErr::new("BACKUP_FAILED", e))?;
    logged(&log, done)
}

/// Asks where to save the data file and writes it; returns the file name, or `None` if cancelled.
#[tauri::command]
async fn data_save(app: AppHandle, name: String, text: String) -> Result<Option<String>, PortErr> {
    let log = app.state::<Arc<log::Log>>().inner().clone();
    if !data::valid_name(&name) {
        return logged(&log, Err(PortErr::new("DATA_WRITE", "not a bare .json or .csv file name")));
    }
    let owner = dialog_owner(&app)?;
    let done = tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = dialog::save_file(owner, &name)? else { return Ok(None) };
        let path = PathBuf::from(path);
        data::write(&path, &text)?;
        Ok(Some(path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()))
    })
    .await
    .map_err(|e| PortErr::new("DIALOG_FAILED", e))?;
    if let Ok(Some(_)) = &done {
        log.line("data: saved");
    }
    logged(&log, done)
}

/// Reads a data file the user picks; `None` if cancelled. The UI checks it like the store file before anything changes.
#[tauri::command]
async fn data_open(app: AppHandle) -> Result<Option<String>, PortErr> {
    let log = app.state::<Arc<log::Log>>().inner().clone();
    let owner = dialog_owner(&app)?;
    let done = tauri::async_runtime::spawn_blocking(move || match dialog::open_file(owner, "json")? {
        Some(path) => data::read(std::path::Path::new(&path)).map(Some),
        None => Ok(None),
    })
    .await
    .map_err(|e| PortErr::new("DIALOG_FAILED", e))?;
    if let Ok(Some(text)) = &done {
        log.line(&format!("data: opened {} bytes", text.len()));
    }
    logged(&log, done)
}

/// «Tüm verileri sil»: the passwords in the Credential Manager, which uninstalling a package leaves behind, then every file in
/// the data folder except the open log; Postbell then quits. A test copy's vault and folder are its own.
#[tauri::command]
fn data_remove_all(app: AppHandle, dir: State<DataDir>, vault: State<vault::Vault>, log: State<Arc<log::Log>>) -> Result<(), PortErr> {
    let passwords = logged(&log, vault.delete_all())?;
    let files = logged(&log, data::remove_all(&dir.0))?;
    log.line(&format!("data: removed all ({passwords} vault entries, {files} files and folders); quitting"));
    app.exit(0);
    Ok(())
}

/// Copies the store before an import replaces it.
#[tauri::command]
fn data_keep(dir: State<DataDir>, log: State<Arc<log::Log>>) -> Result<(), PortErr> {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    logged(&log, data::keep(&dir.0, secs))?;
    log.line("data: store kept before import");
    Ok(())
}

#[tauri::command]
async fn dialog_pick_folder(app: AppHandle) -> Result<Option<String>, PortErr> {
    let owner = dialog_owner(&app)?;
    tauri::async_runtime::spawn_blocking(move || dialog::pick_folder(owner))
        .await
        .map_err(|e| PortErr::new("DIALOG_FAILED", e))?
}

/// The main window's handle, which owns the pickers.
#[cfg(windows)]
fn dialog_owner(app: &AppHandle) -> Result<isize, PortErr> {
    let window = app.get_webview_window("main").ok_or_else(|| PortErr::new("DIALOG_FAILED", "WINDOW_MISSING"))?;
    window.hwnd().map(|h| h.0 as isize).map_err(|e| PortErr::new("DIALOG_FAILED", e))
}

/// The pickers are Windows-only, so they need no owner here.
#[cfg(not(windows))]
fn dialog_owner(_app: &AppHandle) -> Result<isize, PortErr> {
    Ok(0)
}

#[tauri::command]
fn ready(app: AppHandle, window: tauri::WebviewWindow, rendered: String, options: State<Options>) -> Result<(), String> {
    match &options.self_test {
        Some(path) => {
            let i = info(&app);
            let report = serde_json::to_string_pretty(&SelfTestReport { app_info: &i, rendered: &rendered })
                .map_err(|e| format!("SELF_TEST_SERIALIZE: {e}"))?;
            std::fs::write(path, report).map_err(|e| format!("SELF_TEST_WRITE: {e}"))?;
            if !options.stay {
                app.exit(0);
            }
            Ok(())
        }
        None if options.background => {
            if let Some(log) = app.try_state::<Arc<log::Log>>() {
                log.line("window: hidden at start (--background)");
            }
            Ok(())
        }
        None => {
            let r = window
                .show()
                .map_err(|e| format!("WINDOW_SHOW: {e}"))
                .and_then(|()| window.set_focus().map_err(|e| format!("WINDOW_FOCUS: {e}")));
            // The window may still be hidden, so the UI cannot show this error; the log keeps it.
            if let (Err(e), Some(log)) = (&r, app.try_state::<Arc<log::Log>>()) {
                log.line(e);
            }
            r
        }
    }
}

/// Each step runs even if an earlier one failed, so a window that cannot be unminimized still shows.
pub(crate) fn show_main(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else { return };
    for (code, result) in [("WINDOW_UNMINIMIZE", w.unminimize()), ("WINDOW_SHOW", w.show()), ("WINDOW_FOCUS", w.set_focus())] {
        if let (Err(e), Some(log)) = (result, app.try_state::<Arc<log::Log>>()) {
            log.line(&format!("{code}: {e}"));
        }
    }
}

/// `--quit` is honored only from the same exe, so a test copy cannot close the installed app.
fn second_instance(app: &AppHandle, argv: Vec<String>) {
    if argv.iter().any(|a| a == "--quit") {
        #[cfg(windows)]
        if std::env::current_exe().ok().zip(argv.first()).is_some_and(|(me, sender)| setup_win::same_path(&me, std::path::Path::new(sender))) {
            app.exit(0);
        }
        return;
    }
    let options = app.state::<Options>();
    if let Some(report) = &options.self_test {
        let mut mark = report.clone().into_os_string();
        mark.push(".second-instance.json");
        if let (Err(e), Some(log)) = (std::fs::write(PathBuf::from(mark), serde_json::to_string_pretty(&argv).unwrap_or_default()), app.try_state::<Arc<log::Log>>()) {
            log.line(&format!("SELF_TEST_WRITE: {e}"));
        }
        return;
    }
    // A sign-in start while the app already runs leaves the window as it is.
    if argv.iter().any(|a| a == autostart::BACKGROUND) {
        return;
    }
    show_main(app);
}

/// ERROR_BUSY from WebView2: a Postbell that closed a moment ago still holds the WebView2 data folder.
const WEBVIEW_BUSY: &str = "HRESULT(0x800700AA)";
const WEBVIEW_BUSY_WAIT: std::time::Duration = std::time::Duration::from_secs(10);

/// Whether a window may open `url`: the app's own page only, so nothing dropped or linked in it replaces the app.
fn own_page(url: &tauri::Url, dev: Option<&tauri::Url>) -> bool {
    let origin = url.origin().ascii_serialization();
    origin == media::APP_ORIGIN || dev.is_some_and(|d| d.origin().ascii_serialization() == origin)
}

/// The dev server's address while `tauri dev` runs.
fn dev_url(app: &AppHandle) -> Option<tauri::Url> {
    tauri::is_dev().then(|| app.config().build.dev_url.clone()).flatten()
}

/// Opens a window, and tries again while WebView2 is busy (`WEBVIEW_BUSY`). Also says how long that took, if it was.
fn when_free<T>(open: impl Fn() -> tauri::Result<T>) -> tauri::Result<(T, Option<std::time::Duration>)> {
    let start = std::time::Instant::now();
    let mut busy = false;
    loop {
        match open() {
            Ok(w) => return Ok((w, busy.then(|| start.elapsed()))),
            Err(e) if e.to_string().contains(WEBVIEW_BUSY) && start.elapsed() < WEBVIEW_BUSY_WAIT => busy = true,
            Err(e) => return Err(e),
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
    }
}

/// The main window has `create: false` in `tauri.conf.json` so that setup mode never builds it.
fn open_main(app: &tauri::App, log: &log::Log) -> Result<(), Box<dyn std::error::Error>> {
    let config = app.config().app.windows.iter().find(|w| w.label == "main").cloned().ok_or("WINDOW_CONFIG_MISSING")?;
    let dev = dev_url(app.handle());
    let opened = when_free(|| {
        let dev = dev.clone();
        tauri::WebviewWindowBuilder::from_config(app.handle(), &config).and_then(|b| b.on_navigation(move |u| own_page(u, dev.as_ref())).build())
    });
    match opened {
        Ok((_, waited)) => {
            if let Some(t) = waited {
                log.line(&format!("window: WebView2 was busy, opened after {} ms", t.as_millis()));
            }
            Ok(())
        }
        Err(e) => {
            log.line(&format!("WINDOW_CREATE_FAILED: {e}"));
            // A self-test runs unattended, so it ends without a dialog.
            #[cfg(windows)]
            if app.state::<Options>().self_test.is_none() {
                let store = store::path(&app.state::<DataDir>().0);
                setup::webview_missing(&e.to_string(), language::current(Some(&store)));
            }
            Err(e.into())
        }
    }
}

/// Answers a window's request for a file: one the app stores itself, or one in a registered folder.
fn serve_file(app: &AppHandle, request: tauri::http::Request<Vec<u8>>, responder: tauri::UriSchemeResponder) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let stored = app.try_state::<DataDir>().and_then(|d| media::stored(&d.0, request.uri().path()));
        // Cloned first, so a slow drive holds up only the file on it and never the other commands.
        let folders = app.state::<Registry>().0.lock().map(|r| r.clone()).map_err(drop);
        let path = match (stored, folders) {
            (Some(p), _) => p,
            (None, Ok(r)) => media::resolve(&r, request.uri().path()),
            (None, Err(_)) => Err(tauri::http::StatusCode::INTERNAL_SERVER_ERROR),
        };
        let header = |h| request.headers().get(h).and_then(|v: &tauri::http::HeaderValue| v.to_str().ok());
        // `tauri dev` serves the page from the dev server instead.
        let dev = dev_url(&app).map(|u| u.origin().ascii_serialization());
        let own: Vec<&str> = std::iter::once(media::APP_ORIGIN).chain(dev.as_deref()).collect();
        let cors = media::allowed_origin(header(tauri::http::header::ORIGIN), &own);
        responder.respond(media::respond(path, request.method(), header(tauri::http::header::RANGE), cors, &app.state::<Arc<log::Log>>()));
    });
}

pub fn run() {
    // `/DEPENDENTLOADFLAG` covers only the exe's static imports; this covers every later load in the process too.
    #[cfg(windows)]
    // SAFETY: a process-wide setting with no pointers, made before any other thread or window exists.
    unsafe {
        use windows::Win32::System::LibraryLoader::{SetDefaultDllDirectories, LOAD_LIBRARY_SEARCH_SYSTEM32};
        let _ = SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
    }
    let args: Vec<String> = std::env::args().collect();
    let options = match parse_args(&args) {
        // A startup task passes no arguments, so a package asks Windows how it was started.
        Ok(v) => Options { background: v.background || packaging::started_at_sign_in(), ..v },
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(2);
        }
    };
    // `generate_context!` embeds the frontend assets, so it runs once for both modes.
    let context = tauri::generate_context!();
    // `--mcp`: an AI app's tool server on stdin and stdout, with no window; it reads the store and writes packages only.
    if args.iter().any(|a| a == "--mcp") {
        let dir = options.data_dir.clone().or_else(packaging::local_state).or_else(|| {
            std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join(&context.config().identifier))
        });
        match dir {
            Some(d) => mcp::serve(&d),
            None => std::process::exit(2),
        }
        return;
    }
    if args.iter().any(|a| a == draw::FLAG) {
        return draw::run(context);
    }
    #[cfg(windows)]
    {
        let release = !cfg!(debug_assertions);
        let at_install = args.len() > 1 || !release || setup::at_install_path(&context.config().identifier);
        match setup::mode_of(&args, packaging::current(), at_install, release) {
            setup::Mode::UninstallRelaunch => setup::relaunch_from_temp(&args, &context.config().identifier),
            mode @ (setup::Mode::Setup | setup::Mode::Uninstall) => return run_setup(&args, options, context, mode),
            setup::Mode::Quit => return run_app(options, context, true),
            setup::Mode::App => {}
        }
    }
    run_app(options, context, false)
}

#[cfg(windows)]
fn run_setup(args: &[String], options: Options, context: tauri::Context<tauri::Wry>, mode: setup::Mode) {
    let config = context.config();
    let made = setup::context(args, mode, &context.package_info().version.to_string(), &config.identifier, setup::PUBLISHER);
    let ctx = match made {
        Ok(c) => Arc::new(c),
        Err(e) => {
            setup_win::message_box(&e, "Postbell", false);
            std::process::exit(2);
        }
    };
    let app = tauri::Builder::default()
        .manage(options)
        .manage(ctx.clone())
        .setup(|app| {
            let ctx = app.state::<Arc<setup::Ctx>>();
            if let (Some(asset), Ok(mut slot)) = (app.asset_resolver().get(setup::NOTICES.into()), ctx.notices.lock()) {
                *slot = Some(asset.bytes);
            }
            let texts = language::messages(ctx.language);
            let title = if ctx.mode == setup::Mode::Uninstall { texts.uninstall_title } else { texts.setup_title };
            let built = tauri::WebviewWindowBuilder::new(app, "setup", tauri::WebviewUrl::App("index.html".into()))
                .title(title)
                .inner_size(560.0, 360.0)
                .resizable(false)
                .maximizable(false)
                .decorations(false)
                .shadow(true)
                .center()
                .visible(false)
                .background_color(tauri::window::Color(0x19, 0x19, 0x19, 0xff))
                .data_directory(ctx.webview_dir.clone())
                .on_navigation(|u| own_page(u, None))
                .build();
            if let Err(e) = built {
                setup::webview_missing(&e.to_string(), ctx.language);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_info,
            ready,
            self_test_options,
            setup::setup_state,
            setup::setup_install,
            setup::setup_uninstall,
            setup::setup_close_app,
            setup::setup_open_app
        ])
        .build(context)
        .expect("failed to start the setup window");
    app.run(move |_, event| {
        if let tauri::RunEvent::Exit = event {
            setup::cleanup_on_exit(&ctx);
        }
    });
}

/// With `quit`, the single-instance plugin hands `--quit` to a running instance and ends this process; with none running, setup exits at once.
fn run_app(options: Options, context: tauri::Context<tauri::Wry>, quit: bool) {
    let data_dir = options.data_dir.clone();
    let mut builder = tauri::Builder::default();
    // One instance per real data folder keeps a single store writer; a `--data-dir` copy owns its own folder.
    if data_dir.is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| second_instance(app, argv)));
    }
    builder
        .setup(move |app| {
            if quit {
                std::process::exit(0);
            }
            let dir = match data_dir {
                Some(d) => d,
                None => match packaging::local_state() {
                    Some(d) => d,
                    None => app.path().app_data_dir()?,
                },
            };
            store::cleanup(&dir)?;
            let log = Arc::new(log::Log::new(&dir));
            log.line(&format!("start {}", info(app.handle()).version));
            let service = alarms::Service::new(log::now_ms());
            if app.state::<Options>().self_test.is_none() {
                alarms::spawn(app.handle().clone(), service.clone(), log.clone());
            }
            app.manage(service);
            app.manage(log.clone());
            app.manage(tray::Tray::new(&dir));
            let test = app.state::<Options>().test_copy();
            app.manage(vault::Vault::open(if test { vault::TEST_SERVICE } else { vault::SERVICE }));
            app.manage(BackupPick::default());
            app.manage(DataDir(dir));
            open_main(app, &log)
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                if let (Some(tray), Some(log)) = (app.try_state::<tray::Tray>(), app.try_state::<Arc<log::Log>>()) {
                    if window.label() == "main" && tray::close_requested(window, &tray, &log) {
                        api.prevent_close();
                    }
                }
            }
        })
        .manage(options)
        .manage(session::Session::default())
        .manage(Registry(Mutex::new(packages::Registry::default())))
        .register_asynchronous_uri_scheme_protocol(media::SCHEME, |ctx, request, responder| serve_file(ctx.app_handle(), request, responder))
        .invoke_handler(tauri::generate_handler![app_info, ready, self_test_options, session::session_window, files_drag, files_copy, store_load, store_stamp, store_save, store_backup, board_read, board_write, board_remove, board_image_put, crops_find, crop_put, crop_remove, crop_reveal, packages_read, packages_hash, decision_write, post_begin, post_put, post_save, post_discard, post_remove, logo_save, fonts_list, dialog_pick_folder, file_reveal, file_restore, share_page_open, browser_profiles, post_open, alarms_set, tray_set, autostart_set, vault_status, vault_write, vault_password, vault_copy, vault_delete, vault_backup, backup_pick, vault_restore, data_save, data_open, data_keep, data_remove_all])
        .build(context)
        .expect("failed to start Postbell")
        // A password copied less than 30 seconds ago leaves with the app.
        .run(|_, event| {
            if let tauri::RunEvent::Exit = event {
                vault::clear_copy(None);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn app_info_serializes_to_contract() {
        // Must match `src/core/app-info.test.ts`.
        let v = serde_json::to_value(AppInfo { name: "Postbell".into(), version: "0.1.0".into(), packaged: false, mcp_path: None }).unwrap();
        assert_eq!(v, serde_json::json!({ "name": "Postbell", "version": "0.1.0", "packaged": false }));
    }

    #[test]
    fn port_error_serializes_to_contract() {
        // Must match `src/core/port.test.ts`.
        let v = serde_json::to_value(PortErr::new("STORE_NEWER_VERSION", "store on disk is version 2")).unwrap();
        assert_eq!(v, serde_json::json!({ "code": "STORE_NEWER_VERSION", "detail": "store on disk is version 2" }));
    }

    #[test]
    fn flags_need_their_values() {
        assert_eq!(parse_args(&args(&["postbell"])), Ok(Options::default()));
        assert_eq!(parse_args(&args(&["postbell", "--self-test", "C:/x.json"])).unwrap().self_test, Some(PathBuf::from("C:/x.json")));
        assert!(parse_args(&args(&["postbell", "--self-test"])).is_err());
        assert!(parse_args(&args(&["postbell", "--self-test", "--other"])).is_err());
        assert!(parse_args(&args(&["postbell", "--data-dir"])).is_err());
        assert!(parse_args(&args(&["postbell", "--self-test-stay"])).is_err());
        assert!(parse_args(&args(&["postbell", "--self-test", "r.json", "--self-test-add-record"])).is_err(), "never into the user's own store");
        let o = parse_args(&args(&["postbell", "--self-test", "r.json", "--self-test-add-record", "--self-test-stay", "--data-dir", "D:/v"])).unwrap();
        assert_eq!(o, Options { self_test: Some("r.json".into()), add_record: true, stay: true, data_dir: Some("D:/v".into()), background: false });
        assert!(parse_args(&args(&["postbell", "--background"])).unwrap().background);
    }
}
