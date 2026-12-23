//! The browser profiles on this computer, so that an account's page opens where that account is signed in.
//! Of a profile only its folder's name and the name the designer gave it are read (`Preferences`); never `Local State`,
//! which holds the key of the browser's passwords, nor any file with cookies, passwords or history.
use crate::store::PortErr;
use std::path::{Path, PathBuf};

struct Browser {
    id: &'static str,
    exe: &'static str,
    /// Under the user's local app data.
    data: &'static str,
}

/// Browsers that take `--profile-directory`. Must match `BROWSERS` in `src/core/browsers.ts`.
const BROWSERS: [Browser; 4] = [
    Browser { id: "chrome", exe: "chrome.exe", data: r"Google\Chrome\User Data" },
    Browser { id: "edge", exe: "msedge.exe", data: r"Microsoft\Edge\User Data" },
    Browser { id: "brave", exe: "brave.exe", data: r"BraveSoftware\Brave-Browser\User Data" },
    Browser { id: "vivaldi", exe: "vivaldi.exe", data: r"Vivaldi\User Data" },
];

const PREFERENCES_MAX: u64 = 32 * 1024 * 1024;
const PROFILES_MAX: usize = 100;

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Profile {
    browser: &'static str,
    /// The profile's folder, which stays the same when the designer renames the profile.
    profile: String,
    name: String,
}

/// The profile an account opens in, as the store holds it.
#[derive(serde::Deserialize)]
pub struct Place {
    browser: String,
    profile: String,
}

/// `Default` is 0, `Profile 12` is 12; any other folder is no profile.
fn number_of(folder: &str) -> Option<u32> {
    if folder == "Default" {
        return Some(0);
    }
    let digits = folder.strip_prefix("Profile ")?;
    let plain = (1..=4).contains(&digits.len()) && digits.bytes().all(|b| b.is_ascii_digit()) && !digits.starts_with('0');
    plain.then(|| digits.parse().ok()).flatten()
}

fn name_of(profile: &Path) -> Option<String> {
    #[derive(serde::Deserialize)]
    struct Preferences {
        profile: Named,
    }
    #[derive(serde::Deserialize)]
    struct Named {
        name: String,
    }
    let file = profile.join("Preferences");
    if std::fs::metadata(&file).ok()?.len() > PREFERENCES_MAX {
        return None;
    }
    let read: Preferences = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
    let name: String = read.profile.name.chars().filter(|c| !c.is_control()).take(80).collect();
    let name = name.trim();
    (!name.is_empty()).then(|| name.to_string())
}

/// The profiles in one browser's data folder, in the browser's order. One without a readable name goes by its folder's.
fn profiles_in(browser: &'static str, data: &Path) -> Vec<Profile> {
    let Ok(dir) = std::fs::read_dir(data) else { return Vec::new() };
    let mut found: Vec<(u32, String)> = dir
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter_map(|e| e.file_name().into_string().ok())
        .filter_map(|folder| number_of(&folder).map(|n| (n, folder)))
        .collect();
    found.sort();
    found.truncate(PROFILES_MAX);
    found
        .into_iter()
        .map(|(_, profile)| Profile { browser, name: name_of(&data.join(&profile)).unwrap_or_else(|| profile.clone()), profile })
        .collect()
}

pub fn list() -> Vec<Profile> {
    let Some(local) = local_app_data() else { return Vec::new() };
    BROWSERS.iter().filter(|b| program(b).is_some()).flat_map(|b| profiles_in(b.id, &local.join(b.data))).collect()
}

/// The command line after the program's name. After `--` the browser reads an address, never a switch.
fn arguments(profile: &str, url: &str) -> Option<String> {
    let safe = number_of(profile).is_some() && url.starts_with("https://") && url.bytes().all(|b| b.is_ascii_graphic() && b != b'"');
    safe.then(|| format!(r#"--profile-directory="{profile}" -- "{url}""#))
}

/// Opens the address in that profile. A profile or a browser that is gone is an error, never another profile: the page
/// would open with another account signed in.
pub fn open(Place { browser, profile }: &Place, url: &str) -> Result<(), PortErr> {
    let missing = || PortErr::new("PROFILE_MISSING", format!("{browser} {profile}"));
    let b = BROWSERS.iter().find(|b| b.id == *browser).ok_or_else(missing)?;
    let args = arguments(profile, url).ok_or_else(missing)?;
    let there = local_app_data().is_some_and(|l| l.join(b.data).join(profile).is_dir());
    let exe = program(b).filter(|_| there).ok_or_else(missing)?;
    run(&exe, &args)
}

#[cfg(windows)]
fn local_app_data() -> Option<PathBuf> {
    crate::setup_win::known_folder(&windows::Win32::UI::Shell::FOLDERID_LocalAppData)
}

/// The browser's program as Windows registers it, for every user or for this one.
#[cfg(windows)]
fn program(b: &Browser) -> Option<PathBuf> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
    let key = HSTRING::from(format!(r"Software\Microsoft\Windows\CurrentVersion\App Paths\{}", b.exe));
    [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER].into_iter().find_map(|root| {
        let mut text = [0u16; 1024];
        let mut size = std::mem::size_of_val(&text) as u32;
        // SAFETY: `size` holds the buffer's length in bytes, and the API writes no more than that.
        let read = unsafe { RegGetValueW(root, &key, None, RRF_RT_REG_SZ, None, Some(text.as_mut_ptr().cast()), Some(&mut size)) };
        if read != ERROR_SUCCESS {
            return None;
        }
        let end = text.iter().position(|c| *c == 0).unwrap_or(text.len());
        let path = PathBuf::from(String::from_utf16_lossy(&text[..end]).trim_matches('"'));
        let own = path.is_absolute() && path.file_name().is_some_and(|n| n.eq_ignore_ascii_case(b.exe));
        (own && path.is_file()).then_some(path)
    })
}

#[cfg(windows)]
fn run(exe: &Path, args: &str) -> Result<(), PortErr> {
    use windows::core::{w, HSTRING};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let (exe, args) = (HSTRING::from(exe.as_os_str()), HSTRING::from(args));
    crate::setup_win::com(|| {
        // SAFETY: the strings outlive the call, and no window handle is passed.
        let code = unsafe { ShellExecuteW(None, w!("open"), &exe, &args, None, SW_SHOWNORMAL) }.0 as isize;
        // ShellExecute reports success as a value above 32.
        if code > 32 { Ok(()) } else { Err(windows::core::Error::from_thread()) }
    })
    .map_err(|e| PortErr::new("OPEN_FAILED", e))
}

#[cfg(not(windows))]
fn local_app_data() -> Option<PathBuf> {
    None
}

#[cfg(not(windows))]
fn program(_b: &Browser) -> Option<PathBuf> {
    None
}

#[cfg(not(windows))]
fn run(_exe: &Path, _args: &str) -> Result<(), PortErr> {
    Err(PortErr::new("OPEN_FAILED", "Windows-only"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;
    use std::fs;

    #[test]
    fn only_the_folders_a_browser_makes_for_profiles_count() {
        assert_eq!(["Default", "Profile 1", "Profile 12"].map(number_of), [Some(0), Some(1), Some(12)]);
        for no in ["default", "Profile", "Profile ", "Profile 0", "Profile 01", "Profile 1x", "Profile 12345", "Profile -1", "System Profile", "Guest Profile", r"Profile 1\..", r#"Profile 1" --x"#, ""] {
            assert_eq!(number_of(no), None, "{no}");
        }
    }

    #[test]
    fn profiles_come_in_order_with_the_name_the_designer_gave() {
        let dir = TestDir::new("browser-profiles");
        for (folder, preferences) in [
            ("Profile 10", r#"{"profile":{"name":" Globex\n "},"account_info":[{"email":"name@example.com"}]}"#),
            ("Default", r#"{"profile":{"name":"Initech"}}"#),
            ("Profile 2", "not JSON"),
            ("Profile 3", r#"{"profile":{"name":"  "}}"#),
            ("System Profile", r#"{"profile":{"name":"Hidden"}}"#),
        ] {
            fs::create_dir_all(dir.join(folder)).unwrap();
            fs::write(dir.join(folder).join("Preferences"), preferences).unwrap();
        }
        fs::write(dir.join("Profile 4"), "a file").unwrap();
        let found: Vec<(String, String)> = profiles_in("edge", &dir).into_iter().map(|p| (p.profile, p.name)).collect();
        let want = [("Default", "Initech"), ("Profile 2", "Profile 2"), ("Profile 3", "Profile 3"), ("Profile 10", "Globex")];
        assert_eq!(found, want.map(|(p, n)| (p.to_string(), n.to_string())));
        assert_eq!(profiles_in("edge", &dir.join("none")), []);
    }

    #[test]
    fn an_address_or_a_profile_never_becomes_a_switch() {
        assert_eq!(arguments("Profile 1", "https://x.com/intent/tweet?text=a%20b").unwrap(), r#"--profile-directory="Profile 1" -- "https://x.com/intent/tweet?text=a%20b""#);
        for (profile, url) in [("Profile 1", r#"https://x.com/" --app="x"#), ("Profile 1", "https://x.com/a b"), ("Profile 1", "http://x.com/"), ("Profile 1", "--incognito"), (r#"Default" --x""#, "https://x.com/")] {
            assert_eq!(arguments(profile, url), None, "{profile} {url}");
        }
    }

    /// Prints no name: they are the names of the person whose computer runs it.
    #[test]
    #[ignore = "reads this computer's browsers"]
    fn real_profiles_are_found() {
        let found = list();
        for p in &found {
            println!("{} {} named: {}", p.browser, p.profile, p.name != p.profile);
        }
        assert!(!found.is_empty());
    }

    #[test]
    fn a_profile_that_is_gone_opens_nothing() {
        for (browser, profile) in [("netscape", "Default"), ("edge", "Profile 9999"), ("edge", "Guest Profile")] {
            let place = Place { browser: browser.into(), profile: profile.into() };
            assert_eq!(open(&place, "https://x.com/").unwrap_err().code, "PROFILE_MISSING", "{browser} {profile}");
        }
    }
}
