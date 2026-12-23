use crate::decision::Stamp;
use crate::packages::{ms_since_epoch, Registry};
use crate::store::PortErr;
use std::path::{Path, PathBuf};

/// The X, Threads and Bluesky intent URLs are documented; Instagram and Facebook have no create URL that takes text, and the TikTok and Pinterest pages are undocumented and may change.
pub fn share_page(platform: &str) -> Option<&'static str> {
    Some(match platform {
        "x" => "https://x.com/intent/tweet",
        "instagram-reels" | "instagram-post" => "https://www.instagram.com/",
        "threads" => "https://www.threads.com/intent/post",
        "facebook" => "https://www.facebook.com/",
        "bluesky" => "https://bsky.app/intent/compose",
        "tiktok" => "https://www.tiktok.com/tiktokstudio/upload",
        "youtube-shorts" => "https://studio.youtube.com/",
        "pinterest" => "https://www.pinterest.com/pin-creation-tool/",
        _ => return None,
    })
}

/// Stays under WinINet's documented `INTERNET_MAX_URL_LENGTH` (2083), since which layer would cut a longer URL is unknown.
const URL_MAX: usize = 2048;

/// Returns the URL and whether the text was dropped; only the X, Threads and Bluesky intents take text, and only while it fits.
/// A Facebook Page opens at its own address, since Facebook has no create URL.
pub fn share_url(platform: &str, text: &str, page: Option<&str>) -> Option<(String, bool)> {
    let base = share_page(platform)?;
    if let Some(url) = page.filter(|_| platform == "facebook").and_then(page_url) {
        return Some((url, false));
    }
    if !matches!(platform, "x" | "threads" | "bluesky") || text.trim().is_empty() {
        return Some((base.to_string(), false));
    }
    let url = format!("{base}?text={}", encode(text));
    Some(if url.len() <= URL_MAX { (url, false) } else { (base.to_string(), true) })
}

/// The sites each network's posts live on, as `src/core/post-link.ts` lists them; a subdomain counts.
fn post_hosts(platform: &str) -> Option<&'static [&'static str]> {
    Some(match platform {
        "x" => &["x.com", "twitter.com"],
        "instagram-reels" | "instagram-post" => &["instagram.com"],
        "threads" => &["threads.com", "threads.net"],
        "facebook" => &["facebook.com"],
        "bluesky" => &["bsky.app"],
        "tiktok" => &["tiktok.com"],
        "youtube-shorts" => &["youtube.com", "youtu.be"],
        "pinterest" => &["pinterest.com", "pin.it"],
        _ => return None,
    })
}

/// Must stay equal to `LINK_MAX` in `src/core/post-link.ts`.
const LINK_MAX: usize = 500;

/// A post link the store holds, checked again before the browser gets it: https, no user or port, the platform's own
/// site, and only the printable ASCII a parsed URL keeps, so the URL handler gets nothing it could read as more.
pub fn post_url(platform: &str, url: &str) -> Option<String> {
    let hosts = post_hosts(platform)?;
    let rest = url.strip_prefix("https://")?;
    let safe = |b: u8| (0x21..=0x7e).contains(&b) && !matches!(b, b'"' | b'<' | b'>' | b'`' | b'{' | b'}' | b'\\');
    if url.len() > LINK_MAX || !url.bytes().all(safe) {
        return None;
    }
    let host = &rest[..rest.find(['/', '?', '#']).unwrap_or(rest.len())];
    let plain = !host.is_empty() && host.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'.' || b == b'-');
    let own = hosts.iter().any(|h| host == *h || host.strip_suffix(h).is_some_and(|sub| sub.ends_with('.')));
    (plain && own).then(|| url.to_string())
}

/// A Page's username or number holds only letters, digits and periods (facebook.com/help/105399436216001), so it needs no
/// encoding; anything else falls back to Facebook's home page.
fn page_url(page: &str) -> Option<String> {
    let handle = page.strip_prefix('@').unwrap_or(page);
    let plain = !handle.is_empty() && handle.len() <= 100 && handle.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.');
    plain.then(|| format!("https://www.facebook.com/{handle}"))
}

/// Percent-encodes per RFC 3986; a space is `%20`, not `+`.
fn encode(s: &str) -> String {
    use std::fmt::Write;
    let mut out = String::with_capacity(s.len() * 3);
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            out.push(b as char);
        } else {
            let _ = write!(out, "%{b:02X}");
        }
    }
    out
}

pub fn reveal_target(registry: &Registry, folder: &str, path: &str) -> Result<PathBuf, PortErr> {
    crate::packages::local_folder(folder)?;
    if !crate::packages::plain_relative(path) || crate::packages::through_link(Path::new(folder), Path::new(path)) {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", path));
    }
    let joined = Path::new(folder).join(path);
    let real = std::fs::canonicalize(&joined).map_err(|_| PortErr::new("FILE_MISSING", joined.display()))?;
    if !registry.contains(&real) {
        return Err(PortErr::new("FOLDER_NOT_REGISTERED", folder));
    }
    if !real.is_file() {
        return Err(PortErr::new("FILE_MISSING", joined.display()));
    }
    Ok(plain(real))
}

/// A file the window asks to show, as it last read it. None: the window did not find it.
#[derive(serde::Deserialize)]
pub struct Shown {
    path: String,
    stamp: Option<Stamp>,
}

/// The file's own path, once it is still the one the window last read.
pub fn still_shown(registry: &Registry, folder: &str, f: &Shown) -> Result<PathBuf, PortErr> {
    let target = reveal_target(registry, folder, &f.path)?;
    still(&target, f.stamp)?;
    Ok(target)
}

/// The file Explorer opens on, the first of `files`, once each of them is still the one the window last read: the designer
/// picks all of a post's files from the folder that opens.
pub fn shown(registry: &Registry, folder: &str, files: &[Shown]) -> Result<PathBuf, PortErr> {
    let mut first = None;
    for f in files {
        first.get_or_insert(still_shown(registry, folder, f)?);
    }
    first.ok_or_else(|| PortErr::new("FILE_MISSING", folder))
}

/// Refuses a file that is not the one the window last read: a content is shared only as it was approved, and the window
/// reads the folder again and says so.
fn still(file: &Path, seen: Option<Stamp>) -> Result<(), PortErr> {
    let meta = std::fs::metadata(file).map_err(|_| PortErr::new("FILE_MISSING", file.display()))?;
    let modified = meta.modified().map_err(|e| PortErr::new("OPEN_FAILED", e))?;
    if seen == Some(Stamp { size: meta.len(), modified_ms: ms_since_epoch(modified) }) {
        Ok(())
    } else {
        Err(PortErr::new("FILE_CHANGED", file.display()))
    }
}

/// Strips the `\\?\` prefix from `canonicalize`, because Explorer does not accept it.
fn plain(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        return PathBuf::from(rest);
    }
    p
}

/// Uses `SHOpenFolderAndSelectItems`, because `explorer.exe /select,` does not select the file in a newly opened folder and always opens a new window.
#[cfg(windows)]
pub fn reveal(file: &Path) -> Result<(), PortErr> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{SHOpenFolderAndSelectItems, SHParseDisplayName};
    let path = HSTRING::from(file.as_os_str());
    crate::setup_win::com(|| {
        // SAFETY: the Shell allocates the ID list, and it is freed with the same allocator after use.
        unsafe {
            let mut pidl: *mut ITEMIDLIST = std::ptr::null_mut();
            SHParseDisplayName(&path, None, &mut pidl, 0, None)?;
            let shown = SHOpenFolderAndSelectItems(pidl, None, 0);
            CoTaskMemFree(Some(pidl as *const _));
            shown
        }
    })
    .map_err(|e| PortErr::new("OPEN_FAILED", e))
}

/// Opens the default browser through the Shell, in-process: no helper program starts (Windows in S mode blocks some), and `&` is not interpreted as it is by `cmd /c start`.
#[cfg(windows)]
pub fn open_url(url: &str) -> Result<(), PortErr> {
    use windows::core::{w, HSTRING};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let url = HSTRING::from(url);
    crate::setup_win::com(|| {
        // SAFETY: both strings outlive the call, and no window handle is passed.
        let code = unsafe { ShellExecuteW(None, w!("open"), &url, None, None, SW_SHOWNORMAL) }.0 as isize;
        // ShellExecute reports success as a value above 32.
        if code > 32 { Ok(()) } else { Err(windows::core::Error::from_thread()) }
    })
    .map_err(|e| PortErr::new("OPEN_FAILED", e))
}

#[cfg(not(windows))]
pub fn reveal(_file: &Path) -> Result<(), PortErr> {
    Err(PortErr::new("OPEN_FAILED", "Windows-only"))
}

#[cfg(not(windows))]
pub fn open_url(_url: &str) -> Result<(), PortErr> {
    Err(PortErr::new("OPEN_FAILED", "Windows-only"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn share_pages_are_https_and_cover_every_platform() {
        for p in ["x", "instagram-reels", "instagram-post", "threads", "facebook", "bluesky", "tiktok", "youtube-shorts", "pinterest"] {
            let url = share_page(p).unwrap_or_else(|| panic!("{p}"));
            assert!(url.starts_with("https://") && !url.contains(['"', ' ', '&']), "{url}");
        }
        assert_eq!(share_page("youtube"), None);
        assert_eq!(share_page("https://bad.example"), None);
    }

    #[test]
    fn intents_open_with_the_text_others_without() {
        let (url, dropped) = share_url("x", "Köpek 🐶 here\n#postbell & ?=+%", None).unwrap();
        assert_eq!(url, "https://x.com/intent/tweet?text=K%C3%B6pek%20%F0%9F%90%B6%20here%0A%23postbell%20%26%20%3F%3D%2B%25");
        assert!(!dropped);
        assert_eq!(share_url("x", "a-b_c.d~e", None).unwrap().0, "https://x.com/intent/tweet?text=a-b_c.d~e");
        assert_eq!(share_url("x", "  \n", None).unwrap(), ("https://x.com/intent/tweet".to_string(), false));
        assert_eq!(share_url("tiktok", "text", None).unwrap(), ("https://www.tiktok.com/tiktokstudio/upload".to_string(), false));
        assert_eq!(share_url("threads", "a b", None).unwrap(), ("https://www.threads.com/intent/post?text=a%20b".to_string(), false));
        assert_eq!(share_url("bluesky", "a b", None).unwrap(), ("https://bsky.app/intent/compose?text=a%20b".to_string(), false));
        assert_eq!(share_url("bluesky", " ", None).unwrap(), ("https://bsky.app/intent/compose".to_string(), false));
        assert_eq!(share_url("facebook", "text", None).unwrap(), ("https://www.facebook.com/".to_string(), false));
        assert_eq!(share_url("facebook", "text", Some("@initech.page")).unwrap(), ("https://www.facebook.com/initech.page".to_string(), false));
        assert_eq!(share_url("facebook", "text", Some("61550000000001")).unwrap().0, "https://www.facebook.com/61550000000001");
        for bad in ["", "@", "a/b", "a?b=c", "x y", "ş", "a#b", &"a".repeat(101)] {
            assert_eq!(share_url("facebook", "text", Some(bad)).unwrap().0, "https://www.facebook.com/", "{bad}");
        }
        assert_eq!(share_url("x", "a", Some("initech")).unwrap().0, "https://x.com/intent/tweet?text=a", "only a Page takes a page");
        assert_eq!(share_url("youtube", "text", None), None);
    }

    #[test]
    fn post_links_open_only_on_the_platform_s_own_site() {
        for (p, url) in [
            ("x", "https://x.com/initech/status/1"),
            ("x", "https://mobile.twitter.com/initech/status/1"),
            ("instagram-post", "https://www.instagram.com/p/ABC123/"),
            ("threads", "https://www.threads.net/@initech/post/ABC"),
            ("facebook", "https://m.facebook.com/story.php?id=1&x=%C3%B6"),
            ("bluesky", "https://bsky.app/profile/initech.bsky.social/post/3k"),
            ("youtube-shorts", "https://youtu.be/abc"),
            ("pinterest", "https://pin.it/abc"),
        ] {
            assert_eq!(post_url(p, url).as_deref(), Some(url), "{p} {url}");
        }
        for (p, url) in [
            ("x", "https://instagram.com/p/1"),
            ("x", "https://evilx.com/a"),
            ("x", "https://x.com.example.com/a"),
            ("x", "http://x.com/a"),
            ("x", "https://name:@x.com/a"),
            ("x", "https://x.com:8443/a"),
            ("x", "https://X.com/a"),
            ("x", "https://x.com/a b"),
            ("x", "https://x.com/a?q={1}"),
            ("x", "https://x.com/a\"b"),
            ("x", "https://x.com/ş"),
            ("x", "https://"),
            ("youtube", "https://youtube.com/a"),
        ] {
            assert_eq!(post_url(p, url), None, "{p} {url}");
        }
        let at = format!("https://x.com/{}", "a".repeat(LINK_MAX - "https://x.com/".len()));
        assert!(post_url("x", &at).is_some());
        assert_eq!(post_url("x", &format!("{at}a")), None);
    }

    /// `src/core/post-link.ts` checks a link when it is typed; both must take the same sites and length.
    #[test]
    fn post_hosts_match_the_typescript_check() {
        let ts = include_str!("../../src/core/post-link.ts");
        let list = |hosts: &[&str]| format!("[{}]", hosts.iter().map(|h| format!("\"{h}\"")).collect::<Vec<_>>().join(", "));
        let platforms = ["x", "instagram-reels", "instagram-post", "threads", "facebook", "bluesky", "tiktok", "youtube-shorts", "pinterest"];
        let mut lists: Vec<String> = platforms.iter().map(|p| list(post_hosts(p).unwrap_or_else(|| panic!("{p}")))).collect();
        lists.dedup();
        for l in &lists {
            assert!(ts.contains(&format!(": {l},")), "{l} is not in post-link.ts");
        }
        let start = ts.find("const HOSTS").unwrap();
        let table = &ts[start..start + ts[start..].find("};").unwrap()];
        assert_eq!(table.matches(": [").count(), lists.len(), "post-link.ts lists another site");
        assert!(ts.contains(&format!("export const LINK_MAX = {LINK_MAX};")));
    }

    #[test]
    fn text_that_does_not_fit_opens_the_page_without_it() {
        // A 280-character post fits even if every letter is Turkish (6 bytes encoded) or half are emoji (12).
        assert!(!share_url("x", &"ğ".repeat(280), None).unwrap().1);
        assert!(!share_url("x", &"🐶".repeat(140), None).unwrap().1);
        let (url, dropped) = share_url("x", &"ğ".repeat(5000), None).unwrap();
        assert_eq!((url.as_str(), dropped), ("https://x.com/intent/tweet", true));
        let edge = "a".repeat(URL_MAX - "https://x.com/intent/tweet?text=".len());
        assert_eq!(share_url("x", &edge, None).unwrap().0.len(), URL_MAX);
        assert!(share_url("x", &format!("{edge}a"), None).unwrap().1);
    }

    #[cfg(windows)]
    #[test]
    fn helpers_start_from_the_system_folder() {
        let delete = crate::setup_win::delete_command(&[], &[]).unwrap();
        let in_system32 = |d: Option<&Path>| d.and_then(|d| d.file_name()).is_some_and(|n| n.eq_ignore_ascii_case("system32"));
        let p = Path::new(delete.get_program());
        assert!(p.is_absolute() && p.is_file() && in_system32(p.parent()), "{}", p.display());
        // The cleanup line runs `ping`, which cmd looks for in its working folder first.
        let dir = delete.get_current_dir().unwrap();
        assert!(dir.is_absolute() && in_system32(Some(dir)) && dir.join("PING.EXE").is_file(), "{}", dir.display());
    }

    #[test]
    fn only_the_file_last_read_is_shown() {
        let d = crate::test_dir::TestDir::new("open-still");
        let f = d.join("a.png");
        fs::write(&f, "approved").unwrap();
        let meta = fs::metadata(&f).unwrap();
        let seen = Stamp { size: meta.len(), modified_ms: ms_since_epoch(meta.modified().unwrap()) };
        assert!(still(&f, Some(seen)).is_ok());
        assert_eq!(still(&f, None).unwrap_err().code, "FILE_CHANGED", "the window did not find it");
        assert_eq!(still(&f, Some(Stamp { size: 1, ..seen })).unwrap_err().code, "FILE_CHANGED");
        // Same size, written later: what `update_post` leaves behind.
        fs::write(&f, "replaced").unwrap();
        fs::File::options().write(true).open(&f).unwrap().set_modified(meta.modified().unwrap() + std::time::Duration::from_millis(2)).unwrap();
        assert_eq!(still(&f, Some(seen)).unwrap_err().code, "FILE_CHANGED");
        fs::remove_file(&f).unwrap();
        assert_eq!(still(&f, Some(seen)).unwrap_err().code, "FILE_MISSING");
    }

    #[test]
    fn every_file_of_a_post_is_checked_before_its_folder_opens() {
        let d = crate::test_dir::TestDir::new("open-shown");
        let folder = d.join("brand");
        fs::create_dir_all(folder.join("p")).unwrap();
        let mut r = Registry::default();
        let named = folder.to_string_lossy().to_string();
        r.set(vec![named.clone()]);
        let seen: Vec<Shown> = ["one.png", "two.png"]
            .map(|n| {
                let f = folder.join("p").join(n);
                fs::write(&f, "approved").unwrap();
                let meta = fs::metadata(&f).unwrap();
                Shown { path: format!("p/{n}"), stamp: Some(Stamp { size: meta.len(), modified_ms: ms_since_epoch(meta.modified().unwrap()) }) }
            })
            .into();
        assert!(shown(&r, &named, &seen).unwrap().ends_with("one.png"));
        fs::write(folder.join("p").join("two.png"), "another picture").unwrap();
        assert_eq!(shown(&r, &named, &seen).unwrap_err().code, "FILE_CHANGED");
        assert_eq!(shown(&r, &named, &[]).unwrap_err().code, "FILE_MISSING");
    }

    #[test]
    fn reveal_target_stays_inside_registered_folder() {
        let d = crate::test_dir::TestDir::new("open");
        fs::create_dir_all(d.join("brand").join("package")).unwrap();
        fs::write(d.join("brand").join("package").join("main.mp4"), "0").unwrap();
        fs::write(d.join("secret.txt"), "x").unwrap();
        let folder = d.join("brand").to_string_lossy().to_string();
        let mut r = Registry::default();
        r.set(vec![folder.clone()]);
        let ok = reveal_target(&r, &folder, "package/main.mp4").unwrap();
        assert!(!ok.to_string_lossy().starts_with(r"\\?\"), "{}", ok.display());
        assert!(ok.ends_with(Path::new("package").join("main.mp4")));
        assert_eq!(reveal_target(&r, &folder, "../secret.txt").unwrap_err().code, "FOLDER_NOT_REGISTERED");
        assert_eq!(reveal_target(&r, &folder, "package/missing.mp4").unwrap_err().code, "FILE_MISSING");
        assert_eq!(reveal_target(&r, &folder, "package").unwrap_err().code, "FILE_MISSING");
        assert_eq!(reveal_target(&r, &folder, &d.join("secret.txt").display().to_string()).unwrap_err().code, "FOLDER_NOT_REGISTERED");
        assert_eq!(reveal_target(&Registry::default(), &folder, "package/main.mp4").unwrap_err().code, "FOLDER_NOT_REGISTERED");
    }

    #[test]
    fn plain_drops_verbatim_prefix() {
        assert_eq!(plain(PathBuf::from(r"\\?\C:\a\b.mp4")), PathBuf::from(r"C:\a\b.mp4"));
        assert_eq!(plain(PathBuf::from(r"\\?\UNC\server\share\b.mp4")), PathBuf::from(r"\\server\share\b.mp4"));
        assert_eq!(plain(PathBuf::from(r"C:\a")), PathBuf::from(r"C:\a"));
    }
}
