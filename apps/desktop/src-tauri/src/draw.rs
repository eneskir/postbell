//! `postbell --draw`: draws one job's pages in a window that is never shown, and ends. The job comes as JSON on stdin and
//! the answer goes to stdout as one line (`core/draw-job.ts`). The tool server starts it, as it has no window of its own.
//! It knows no post, no brand and no store: it reads the pictures in the job's folder and writes the pages there. Its
//! window has only the commands below, so it cannot reach the password vault.

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::State;

use crate::store::PortErr;
use crate::{log, media, packages, Registry};

pub const FLAG: &str = "--draw";
const MAX_JOB: u64 = 4 << 20;
const MAX_PAGE: usize = 20 << 20;
pub const MAX_PAGES: u32 = 20;
/// Ten pages take a few seconds, the first time on a computer included; a window that hangs must not stay behind.
pub const LIMIT: Duration = Duration::from_secs(60);

struct Job {
    text: Value,
    folder: PathBuf,
}

fn read_job(input: impl Read) -> Result<Job, String> {
    let mut text = String::new();
    input.take(MAX_JOB + 1).read_to_string(&mut text).map_err(|e| e.to_string())?;
    if text.len() as u64 > MAX_JOB {
        return Err(format!("the job is larger than {} MiB", MAX_JOB >> 20));
    }
    let text: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let folder = text.get("folder").and_then(Value::as_str).map(PathBuf::from).filter(|f| packages::is_local(f) && f.is_dir());
    let folder = folder.ok_or("folder: an existing folder on a drive of this computer")?;
    Ok(Job { text, folder })
}

/// The first answer counts: the time limit may run out while the last page is being written.
fn answer(value: &Value) {
    static GIVEN: AtomicBool = AtomicBool::new(false);
    if GIVEN.swap(true, Ordering::SeqCst) {
        return;
    }
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{value}");
    let _ = out.flush();
}

fn failed(detail: impl std::fmt::Display) -> Value {
    json!({"error": {"code": "draw-failed", "detail": detail.to_string()}})
}

fn write_page(folder: &Path, n: u32, bytes: &[u8]) -> Result<String, PortErr> {
    if !(1..=MAX_PAGES).contains(&n) {
        return Err(PortErr::new("DRAW_PAGE", format!("page {n}")));
    }
    if bytes.len() > MAX_PAGE || !bytes.starts_with(&[0xff, 0xd8]) {
        return Err(PortErr::new("DRAW_PAGE", format!("page {n}: {} bytes, not a JPEG of at most {} MiB", bytes.len(), MAX_PAGE >> 20)));
    }
    // The name comes from the content, so a changed page is another file and an approval of the old one ends.
    let hash: String = Sha256::digest(bytes).iter().take(8).map(|b| format!("{b:02x}")).collect();
    let name = format!("page-{n}-{hash}.jpg");
    std::fs::write(folder.join(&name), bytes).map_err(|e| PortErr::new("DRAW_PAGE", e))?;
    Ok(name)
}

fn sent<'a>(request: &'a tauri::ipc::Request<'_>) -> Result<&'a [u8], PortErr> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes),
        _ => Err(PortErr::new("DRAW_PAGE", "a page must come as raw bytes")),
    }
}

#[tauri::command]
fn draw_job(job: State<Job>) -> Value {
    job.text.clone()
}

#[tauri::command]
fn draw_page(request: tauri::ipc::Request<'_>, job: State<Job>) -> Result<String, PortErr> {
    let n = request.headers().get("postbell-page").and_then(|v| v.to_str().ok()?.parse().ok()).unwrap_or(0);
    write_page(&job.folder, n, sent(&request)?)
}

#[tauri::command]
fn draw_done(app: tauri::AppHandle, answer: Value) {
    self::answer(&answer);
    app.exit(0);
}

pub fn run(context: tauri::Context<tauri::Wry>) {
    let job = match read_job(std::io::stdin().lock()) {
        Ok(j) => j,
        Err(e) => return answer(&failed(e)),
    };
    std::thread::spawn(|| {
        std::thread::sleep(LIMIT);
        answer(&failed(format!("the pages were not drawn within {} s", LIMIT.as_secs())));
        std::process::exit(1);
    });
    let mut registry = packages::Registry::default();
    registry.set(vec![job.folder.display().to_string()]);
    let built = tauri::Builder::default()
        .manage(Arc::new(log::Log::new(&job.folder)))
        .manage(Registry(Mutex::new(registry)))
        .manage(job)
        .register_asynchronous_uri_scheme_protocol(media::SCHEME, |ctx, request, responder| crate::serve_file(ctx.app_handle(), request, responder))
        .invoke_handler(tauri::generate_handler![draw_job, draw_page, draw_done])
        .setup(|app| {
            let dev = crate::dev_url(app.handle());
            crate::when_free(|| {
                let dev = dev.clone();
                tauri::WebviewWindowBuilder::new(app, "draw", tauri::WebviewUrl::App("index.html".into()))
                    .visible(false)
                    .focused(false)
                    .skip_taskbar(true)
                    .on_navigation(move |u| crate::own_page(u, dev.as_ref()))
                    .build()
            })?;
            Ok(())
        })
        .build(context);
    match built {
        Ok(app) => app.run(|_, _| {}),
        Err(e) => answer(&failed(e)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    #[test]
    fn a_job_needs_a_folder_of_this_computer() {
        let dir = TestDir::new("draw-job");
        let job = |folder: &str| read_job(json!({"folder": folder, "pages": []}).to_string().as_bytes());
        assert_eq!(job(&dir.display().to_string()).ok().map(|j| j.folder), Some(dir.to_path_buf()));
        for folder in ["", "pages", r"\\server\share", &dir.join("none").display().to_string()] {
            assert!(job(folder).is_err(), "{folder}");
        }
        for text in ["", "{", "[]", "null"] {
            assert!(read_job(text.as_bytes()).is_err(), "{text}");
        }
        assert!(read_job(std::io::repeat(b' ')).is_err_and(|e| e.contains("larger")));
    }

    /// The window draws what an AI app sent, so it may call nothing but the commands registered for it above.
    #[test]
    fn no_permission_is_given_to_the_drawing_window() {
        for f in std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/capabilities")).unwrap().flatten() {
            let given: Value = serde_json::from_str(&std::fs::read_to_string(f.path()).unwrap()).unwrap();
            let windows: Vec<&str> = given["windows"].as_array().unwrap().iter().map(|w| w.as_str().unwrap()).collect();
            assert!(!windows.is_empty() && windows.iter().all(|w| ["main", "setup"].contains(w)), "{}: {windows:?}", f.path().display());
            assert!(given.get("webviews").is_none(), "{}", f.path().display());
        }
    }

    #[test]
    fn a_page_is_named_after_its_content_and_stays_in_the_folder() {
        let dir = TestDir::new("draw-page");
        let page = |n: u32, body: &[u8]| write_page(&dir, n, &[&[0xff, 0xd8], body].concat());
        let first = page(1, b"a").unwrap();
        assert!(first.starts_with("page-1-") && crate::mcp_pages::is_page(&first) && dir.join(&first).is_file());
        assert_eq!(page(1, b"a").unwrap(), first);
        assert_ne!(page(1, b"b").unwrap(), first);
        assert!(page(0, b"a").is_err() && page(21, b"a").is_err());
        assert!(write_page(&dir, 1, b"<svg/>").is_err());
        assert!(write_page(&dir, 1, &[&[0xff, 0xd8][..], &vec![0; MAX_PAGE]].concat()).is_err());
    }
}
