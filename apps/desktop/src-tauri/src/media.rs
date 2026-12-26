//! Serves files under registered brand folders to the webview; on Windows the URL is `http://postbell-file.localhost/<encoded path>`.
use crate::log::Log;
use crate::packages::Registry;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use tauri::http::{header, Method, Response, StatusCode};

pub const SCHEME: &str = "postbell-file";

const CHUNK: u64 = 4 * 1024 * 1024;
/// The largest file sent whole, to a request without a Range header (an image preview). The package author picks the
/// file, so without a limit one huge file would be read into this process's memory.
const WHOLE_MAX: u64 = 64 * 1024 * 1024;

pub fn resolve(registry: &Registry, uri_path: &str) -> Result<PathBuf, StatusCode> {
    let raw = decode(uri_path.strip_prefix('/').unwrap_or(uri_path)).ok_or(StatusCode::BAD_REQUEST)?;
    let path = Path::new(&raw);
    if !crate::packages::is_local(path) {
        return Err(StatusCode::BAD_REQUEST);
    }
    if registry.linked(path) {
        return Err(StatusCode::FORBIDDEN);
    }
    match std::fs::canonicalize(path) {
        Ok(c) if registry.contains(&c) => {
            if c.is_file() {
                Ok(c)
            } else {
                Err(StatusCode::NOT_FOUND)
            }
        }
        Ok(_) => Err(StatusCode::FORBIDDEN),
        Err(_) => Err(StatusCode::NOT_FOUND),
    }
}

/// Files Postbell keeps in its data folder: board images from `boards/files` as `board-image/<file>`, page crops from
/// `crops` as `crop/<file>`; None for any other path.
pub fn stored(data_dir: &Path, uri_path: &str) -> Option<Result<PathBuf, StatusCode>> {
    let raw = decode(uri_path.strip_prefix('/').unwrap_or(uri_path))?;
    if let Some(name) = raw.strip_prefix("crop/") {
        return Some(crate::crop::stored(data_dir, name).ok_or(if crate::crop::is_file_name(name) { StatusCode::NOT_FOUND } else { StatusCode::BAD_REQUEST }));
    }
    let name = raw.strip_prefix("board-image/")?;
    if !crate::board::is_file_name(name) {
        return Some(Err(StatusCode::BAD_REQUEST));
    }
    let path = data_dir.join(crate::board::DIR).join(crate::board::FILES).join(name);
    Some(if std::fs::symlink_metadata(&path).is_ok_and(|m| m.is_file()) { Ok(path) } else { Err(StatusCode::NOT_FOUND) })
}

/// The page Tauri serves the built app from on Windows (`http://tauri.localhost`, no `useHttpsScheme`).
pub const APP_ORIGIN: &str = "http://tauri.localhost";

/// The `Access-Control-Allow-Origin` a response carries: the request's own origin when it is one of the app's, so the
/// app's canvas can read a page's pixels to crop it; none for any other page.
pub fn allowed_origin<'a>(origin: Option<&'a str>, own: &[&str]) -> Option<&'a str> {
    origin.filter(|o| own.contains(o))
}

pub(crate) fn decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// Parses `bytes=a-b`, `bytes=a-` and `bytes=-n` (first range only); `Ok(None)` without a header.
fn range(value: Option<&str>, size: u64) -> Result<Option<(u64, u64)>, ()> {
    let Some(v) = value else { return Ok(None) };
    let spec = v.trim().strip_prefix("bytes=").ok_or(())?.split(',').next().ok_or(())?.trim();
    let (a, b) = spec.split_once('-').ok_or(())?;
    let (start, end) = match (a.trim(), b.trim()) {
        ("", n) => {
            let n: u64 = n.parse().map_err(|_| ())?;
            if n == 0 {
                return Err(());
            }
            (size.saturating_sub(n), size.saturating_sub(1))
        }
        (s, "") => (s.parse().map_err(|_| ())?, size.saturating_sub(1)),
        (s, e) => {
            let (s, e): (u64, u64) = (s.parse().map_err(|_| ())?, e.parse().map_err(|_| ())?);
            if e < s {
                return Err(());
            }
            (s, e.min(size.saturating_sub(1)))
        }
    };
    if size == 0 || start >= size {
        return Err(());
    }
    Ok(Some((start, end.min(start + CHUNK - 1))))
}

fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("mp4" | "m4v") => "video/mp4",
        Some("mov") => "video/quicktime",
        Some("webm") => "video/webm",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("svg") => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

fn status(code: StatusCode) -> Response<Vec<u8>> {
    Response::builder().status(code).body(Vec::new()).unwrap_or_default()
}

/// A read error is logged without the path, which names the user's folders. `cors`: the origin `allowed_origin` gave.
pub fn respond(path: Result<PathBuf, StatusCode>, method: &Method, range_header: Option<&str>, cors: Option<&str>, log: &Log) -> Response<Vec<u8>> {
    if method != Method::GET && method != Method::HEAD {
        return status(StatusCode::METHOD_NOT_ALLOWED);
    }
    let path = match path {
        Ok(p) => p,
        Err(code) => return status(code),
    };
    match serve(&path, method == Method::HEAD, range_header) {
        Ok(mut r) => {
            // The answer differs by origin, so a cached one is never reused for another.
            r.headers_mut().insert(header::VARY, header::HeaderValue::from_static("Origin"));
            if let Some(v) = cors.and_then(|o| header::HeaderValue::from_str(o).ok()) {
                r.headers_mut().insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, v);
            }
            r
        }
        Err(e) => {
            log.line(&format!("MEDIA_READ: {e}"));
            status(StatusCode::INTERNAL_SERVER_ERROR)
        }
    }
}

fn serve(path: &Path, head: bool, range_header: Option<&str>) -> std::io::Result<Response<Vec<u8>>> {
    let mut f = File::open(path)?;
    let size = f.metadata()?.len();
    let builder = Response::builder()
        .header(header::CONTENT_TYPE, mime(path))
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-cache");
    let (builder, start, len) = match range(range_header, size) {
        Err(()) => {
            let r = Response::builder().status(StatusCode::RANGE_NOT_SATISFIABLE).header(header::CONTENT_RANGE, format!("bytes */{size}"));
            return Ok(r.body(Vec::new()).unwrap_or_default());
        }
        Ok(None) if size > WHOLE_MAX => return Ok(status(StatusCode::PAYLOAD_TOO_LARGE)),
        // A small file can hold an image of gigabytes once it is drawn; a package's author picks the file and its name.
        // Only an image element asks for a file whole, a video element asks for ranges, so a file whose image size
        // cannot be read is not sent either, whatever its name.
        Ok(None) if crate::mcp::image_size(&mut f).is_none_or(|(w, h)| w.saturating_mul(h) > crate::board::MAX_PIXELS) => {
            return Ok(status(StatusCode::PAYLOAD_TOO_LARGE));
        }
        Ok(None) => (builder.status(StatusCode::OK), 0, size),
        Ok(Some((s, e))) => (builder.status(StatusCode::PARTIAL_CONTENT).header(header::CONTENT_RANGE, format!("bytes {s}-{e}/{size}")), s, e - s + 1),
    };
    let builder = builder.header(header::CONTENT_LENGTH, len);
    if head {
        return Ok(builder.body(Vec::new()).unwrap_or_default());
    }
    f.seek(SeekFrom::Start(start))?;
    let mut body = Vec::with_capacity(len as usize);
    f.take(len).read_to_end(&mut body)?;
    Ok(builder.body(body).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;
    use std::fs;

    // brand/package/main.mp4 (10 bytes), and secret.txt outside.
    fn tree(name: &str) -> (TestDir, Registry) {
        let d = TestDir::new(&format!("media-{name}"));
        fs::create_dir_all(d.join("brand").join("package")).unwrap();
        fs::write(d.join("brand").join("package").join("main.mp4"), b"0123456789").unwrap();
        fs::write(d.join("secret.txt"), b"outside").unwrap();
        let mut r = Registry::default();
        r.set(vec![d.join("brand").to_string_lossy().to_string()]);
        (d, r)
    }

    // Encodes like the UI's `convertFileSrc` (`encodeURIComponent`).
    fn uri(p: &Path) -> String {
        let mut s = String::from("/");
        for b in p.to_string_lossy().bytes() {
            if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
                s.push(b as char);
            } else {
                s.push_str(&format!("%{b:02X}"));
            }
        }
        s
    }

    #[test]
    fn serves_registered_file_in_ranges() {
        let (d, r) = tree("range");
        let log = Log::new(&d);
        let p = resolve(&r, &uri(&d.join("brand").join("package").join("main.mp4"))).unwrap();
        let full = respond(Ok(p.clone()), &Method::GET, Some("bytes=0-"), None, &log);
        assert_eq!((full.status(), full.body().as_slice()), (StatusCode::PARTIAL_CONTENT, b"0123456789".as_slice()));
        assert_eq!(full.headers()[header::CONTENT_TYPE], "video/mp4");
        let part = respond(Ok(p.clone()), &Method::GET, Some("bytes=2-5"), None, &log);
        assert_eq!((part.status(), part.body().as_slice()), (StatusCode::PARTIAL_CONTENT, b"2345".as_slice()));
        assert_eq!(part.headers()[header::CONTENT_RANGE], "bytes 2-5/10");
        let open = respond(Ok(p.clone()), &Method::GET, Some("bytes=7-"), None, &log);
        assert_eq!(open.body().as_slice(), b"789");
        let tail = respond(Ok(p.clone()), &Method::GET, Some("bytes=-3"), None, &log);
        assert_eq!(tail.headers()[header::CONTENT_RANGE], "bytes 7-9/10");
        let head = respond(Ok(p.clone()), &Method::HEAD, Some("bytes=0-0"), None, &log);
        assert_eq!((head.status(), head.body().len()), (StatusCode::PARTIAL_CONTENT, 0));
        assert_eq!(head.headers()[header::CONTENT_RANGE], "bytes 0-0/10");
        assert_eq!(respond(Ok(p.clone()), &Method::GET, Some("bytes=10-"), None, &log).status(), StatusCode::RANGE_NOT_SATISFIABLE);
        assert_eq!(respond(Ok(p), &Method::POST, None, None, &log).status(), StatusCode::METHOD_NOT_ALLOWED);
    }

    #[test]
    fn an_image_too_big_to_draw_is_not_sent() {
        let (d, _) = tree("pixels");
        let log = Log::new(&d);
        let png = |w: u32, h: u32| [&b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"[..], &w.to_be_bytes(), &h.to_be_bytes(), &[8, 6, 0, 0, 0]].concat();
        let p = d.join("p.png");
        for (w, h, code) in [(15_000, 10_000, StatusCode::OK), (15_001, 10_000, StatusCode::PAYLOAD_TOO_LARGE), (u32::MAX, u32::MAX, StatusCode::PAYLOAD_TOO_LARGE)] {
            fs::write(&p, png(w, h)).unwrap();
            let r = respond(Ok(p.clone()), &Method::GET, None, None, &log);
            assert_eq!(r.status(), code, "{w} x {h}");
            assert_eq!(r.body().len(), if code == StatusCode::OK { png(w, h).len() } else { 0 }, "sent whole, from its first byte");
        }
    }

    #[test]
    fn a_file_without_a_readable_image_size_is_only_sent_in_ranges() {
        let (d, _) = tree("unknown");
        let log = Log::new(&d);
        let png = [&b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"[..], &15_001_u32.to_be_bytes(), &10_000_u32.to_be_bytes(), &[8, 6, 0, 0, 0]].concat();
        let bmp = [&b"BM"[..], &[0; 16], &15_001_u32.to_le_bytes(), &10_000_u32.to_le_bytes()].concat();
        for (name, bytes) in [("no-extension", &png), ("a.mp4", &png), ("b.png", &bmp), ("c.mp4", &b"0123456789".to_vec())] {
            fs::write(d.join(name), bytes).unwrap();
            let r = respond(Ok(d.join(name)), &Method::GET, None, None, &log);
            assert_eq!((r.status(), r.body().len()), (StatusCode::PAYLOAD_TOO_LARGE, 0), "{name}");
            assert_eq!(respond(Ok(d.join(name)), &Method::GET, Some("bytes=0-"), None, &log).status(), StatusCode::PARTIAL_CONTENT, "{name}");
        }
    }

    #[test]
    fn a_file_too_big_to_send_whole_is_only_sent_in_ranges() {
        let (d, _) = tree("big");
        let log = Log::new(&d);
        let big = d.join("big.png");
        // set_len extends without writing, so the test does not fill the disk.
        File::create(&big).unwrap().set_len(WHOLE_MAX + 1).unwrap();
        let r = respond(Ok(big.clone()), &Method::GET, None, None, &log);
        assert_eq!((r.status(), r.body().len()), (StatusCode::PAYLOAD_TOO_LARGE, 0));
        assert_eq!(respond(Ok(big.clone()), &Method::HEAD, None, None, &log).status(), StatusCode::PAYLOAD_TOO_LARGE);
        let r = respond(Ok(big), &Method::GET, Some("bytes=0-"), None, &log);
        assert_eq!((r.status(), r.body().len() as u64), (StatusCode::PARTIAL_CONTENT, CHUNK));
    }

    #[test]
    fn a_read_error_is_a_500_with_a_log_line() {
        let (d, _) = tree("unreadable");
        let log = Log::new(&d);
        // A folder passes for a file here: opening or reading it fails on every system.
        let r = respond(Ok(d.join("brand")), &Method::GET, None, None, &log);
        assert_eq!((r.status(), r.body().len()), (StatusCode::INTERNAL_SERVER_ERROR, 0));
        let text = fs::read_to_string(d.join("logs").join("postbell.log")).unwrap();
        assert!(text.contains(" MEDIA_READ: ") && !text.contains("brand"), "{text}");
    }

    #[test]
    fn board_images_and_crops_are_only_stored_files() {
        let d = TestDir::new("media-board");
        let files = d.join("boards").join("files");
        std::fs::create_dir_all(&files).unwrap();
        std::fs::write(files.join("0123456789abcdef.png"), "x").unwrap();
        assert_eq!(stored(&d, "/board-image%2F0123456789abcdef.png"), Some(Ok(files.join("0123456789abcdef.png"))));
        assert_eq!(stored(&d, "/board-image%2Ffedcba9876543210.png"), Some(Err(StatusCode::NOT_FOUND)));
        for bad in ["/board-image%2F..%2Fstore.json", "/board-image%2F0123456789abcdef.exe", "/board-image%2F..%5C..%5Cx.png"] {
            assert_eq!(stored(&d, bad), Some(Err(StatusCode::BAD_REQUEST)), "{bad}");
        }
        assert_eq!(stored(&d, "/C%3A%2Fa.png"), None);
        let crops = d.join("crops");
        std::fs::create_dir_all(&crops).unwrap();
        std::fs::write(crops.join("0123456789abcdef.jpg"), "x").unwrap();
        std::fs::write(crops.join("index.json"), "{}").unwrap();
        assert_eq!(stored(&d, "/crop%2F0123456789abcdef.jpg"), Some(Ok(crops.join("0123456789abcdef.jpg"))));
        assert_eq!(stored(&d, "/crop%2Ffedcba9876543210.jpg"), Some(Err(StatusCode::NOT_FOUND)));
        // A crop is served from `crops` only: not the index, not a board image, not a file a step up.
        for bad in ["/crop%2Findex.json", "/crop%2F..%2Fboards%2Ffiles%2F0123456789abcdef.png", "/crop%2F..%5Cstore.json", "/crop%2F0123456789abcdef.png%2F..%2Findex.json"] {
            assert_eq!(stored(&d, bad), Some(Err(StatusCode::BAD_REQUEST)), "{bad}");
        }
    }

    #[test]
    fn only_the_apps_own_origin_may_read_pixels() {
        let (d, _) = tree("cors");
        let log = Log::new(&d);
        let own = [APP_ORIGIN];
        assert_eq!(allowed_origin(Some("http://tauri.localhost"), &own), Some("http://tauri.localhost"));
        for other in ["https://tauri.localhost", "http://evil.example", "http://tauri.localhost.evil.example", "null", ""] {
            assert_eq!(allowed_origin(Some(other), &own), None, "{other}");
        }
        assert_eq!(allowed_origin(None, &own), None);
        let p = d.join("brand").join("package").join("main.mp4");
        let read = respond(Ok(p.clone()), &Method::GET, None, allowed_origin(Some(APP_ORIGIN), &own), &log);
        assert_eq!(read.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], APP_ORIGIN);
        assert_eq!(read.headers()[header::VARY], "Origin");
        let other = respond(Ok(p), &Method::GET, None, allowed_origin(Some("http://evil.example"), &own), &log);
        assert!(other.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN).is_none());
    }

    #[test]
    fn refuses_paths_outside_registered_folders() {
        let (d, r) = tree("outside");
        assert_eq!(resolve(&r, &uri(&d.join("secret.txt"))), Err(StatusCode::FORBIDDEN));
        assert_eq!(resolve(&r, &uri(&d.join("brand").join("..").join("secret.txt"))), Err(StatusCode::FORBIDDEN));
        assert_eq!(resolve(&r, &uri(&d.join("brand").join("package").join("missing.mp4"))), Err(StatusCode::NOT_FOUND));
        assert_eq!(resolve(&r, &uri(&d.join("brand").join("package"))), Err(StatusCode::NOT_FOUND));
        assert_eq!(resolve(&r, "/brand%2Fpackage%2Fmain.mp4"), Err(StatusCode::BAD_REQUEST));
        assert_eq!(resolve(&r, "/C%3"), Err(StatusCode::BAD_REQUEST));
        assert_eq!(resolve(&Registry::default(), &uri(&d.join("brand").join("package").join("main.mp4"))), Err(StatusCode::FORBIDDEN));
    }

    /// A link in a brand folder is refused as named, before anything follows it.
    #[test]
    #[cfg(windows)]
    fn a_link_in_the_brand_folder_is_never_followed() {
        let (d, r) = tree("linked");
        let link = d.join("brand").join("link");
        let made = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(&link).arg(d.join("brand").join("package")).output().unwrap();
        assert!(made.status.success());
        assert_eq!(resolve(&r, &uri(&link.join("main.mp4"))), Err(StatusCode::FORBIDDEN));
        assert!(resolve(&r, &uri(&d.join("brand").join("package").join("main.mp4"))).is_ok());
        fs::remove_dir(&link).unwrap();
    }

    #[test]
    fn range_rules() {
        assert_eq!(range(None, 10), Ok(None));
        assert_eq!(range(Some("bytes=0-0"), 10), Ok(Some((0, 0))));
        assert_eq!(range(Some("bytes=5-100"), 10), Ok(Some((5, 9))));
        assert_eq!(range(Some("bytes=-20"), 10), Ok(Some((0, 9))));
        assert_eq!(range(Some("bytes=0-"), 0), Err(()));
        assert_eq!(range(Some("bytes=5-2"), 10), Err(()));
        assert_eq!(range(Some("bytes=-0"), 10), Err(()));
        assert_eq!(range(Some("items=0-1"), 10), Err(()));
        assert_eq!(range(Some("bytes=0-"), 10 * CHUNK), Ok(Some((0, CHUNK - 1))));
    }
}
