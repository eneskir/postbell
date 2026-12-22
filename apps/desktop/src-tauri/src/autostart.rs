//! «Bilgisayar açılınca başlat»: starts the app at sign-in, hidden in the tray. Postbell's own install writes a "Postbell"
//! value in the user's Run key; a Store package has no Run key of its own and uses its manifest's startup task instead.
use crate::store::PortErr;
use std::path::Path;

pub const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
pub const VALUE: &str = "Postbell";
/// A test copy writes here instead, so it never starts at a real sign-in.
pub const TEST_PREFIX: &str = r"Software\Postbell autostart test\";
/// The Run value passes this flag; the app then starts without showing its window.
pub const BACKGROUND: &str = "--background";
/// The startup task's id in the package manifest (`msix/AppxManifest.template.xml`).
pub const TASK_ID: &str = "PostbellStartup";

pub fn key(test: bool) -> String {
    format!("{}{RUN_KEY}", if test { TEST_PREFIX } else { "" })
}

/// Quoted, since the install folder may hold spaces.
pub fn command(exe: &Path) -> String {
    format!("\"{}\" {BACKGROUND}", exe.display())
}

#[cfg(windows)]
pub fn set(on: bool, test: bool, exe: &Path) -> Result<(), PortErr> {
    use crate::setup_win::{reg_delete_value, reg_write, RegValue};
    let key = key(test);
    let r = if on { reg_write(&key, &[(VALUE, RegValue::Str(command(exe)))]) } else { reg_delete_value(&key, VALUE) };
    r.map_err(|e| PortErr::new("AUTOSTART_FAILED", e))
}

#[cfg(windows)]
fn enabled(state: windows::ApplicationModel::StartupTaskState) -> Result<(), PortErr> {
    use windows::ApplicationModel::StartupTaskState;
    match state {
        StartupTaskState::Enabled | StartupTaskState::EnabledByPolicy => Ok(()),
        state => Err(PortErr::new("AUTOSTART_BLOCKED", format!("startup task state {}", state.0))),
    }
}

/// Windows does not let an app turn on a startup task the user or a policy turned off; that is `AUTOSTART_BLOCKED`.
#[cfg(windows)]
pub fn set_task(on: bool) -> Result<(), PortErr> {
    use windows::ApplicationModel::StartupTask;
    use windows::core::HSTRING;
    // WinRT calls need an initialized thread, and the window thread is single-threaded, so a short worker thread runs them.
    std::thread::spawn(move || {
        crate::alarms::init_thread();
        let fail = |e: windows::core::Error| PortErr::new("AUTOSTART_FAILED", e.message());
        let task = StartupTask::GetAsync(&HSTRING::from(TASK_ID)).and_then(|a| a.join()).map_err(fail)?;
        if !on {
            return task.Disable().map_err(fail);
        }
        enabled(task.RequestEnableAsync().and_then(|a| a.join()).map_err(fail)?)
    })
    .join()
    .unwrap_or_else(|_| Err(PortErr::new("AUTOSTART_FAILED", "startup task thread panicked")))
}

#[cfg(not(windows))]
pub fn set_task(_on: bool) -> Result<(), PortErr> {
    Err(PortErr::new("AUTOSTART_FAILED", "Windows only"))
}

#[cfg(not(windows))]
pub fn set(_on: bool, _test: bool, _exe: &Path) -> Result<(), PortErr> {
    Err(PortErr::new("AUTOSTART_FAILED", "Windows only"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_quotes_the_exe_and_adds_the_flag() {
        assert_eq!(command(Path::new(r"D:\My Apps\Postbell\postbell.exe")), r#""D:\My Apps\Postbell\postbell.exe" --background"#);
    }

    #[cfg(windows)]
    #[test]
    fn a_task_windows_keeps_off_is_blocked_not_on() {
        use windows::ApplicationModel::StartupTaskState as S;
        assert!([S::Enabled, S::EnabledByPolicy].into_iter().all(|s| enabled(s).is_ok()));
        assert!([S::Disabled, S::DisabledByUser, S::DisabledByPolicy].into_iter().all(|s| enabled(s).unwrap_err().code == "AUTOSTART_BLOCKED"));
    }

    #[test]
    fn a_test_copy_never_touches_the_real_run_key() {
        assert_eq!(key(false), RUN_KEY);
        assert!(key(true).starts_with(TEST_PREFIX) && key(true).ends_with(RUN_KEY));
    }
}
