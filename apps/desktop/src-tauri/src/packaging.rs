/// How the running exe was installed: from an MSIX package (the Microsoft Store), or by Postbell's own setup.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Install {
    Packaged,
    Unpackaged,
}

/// Any answer other than "no package" counts as packaged, so a package never runs Postbell's own setup.
#[cfg(windows)]
pub fn current() -> Install {
    use windows::Win32::Foundation::APPMODEL_ERROR_NO_PACKAGE;
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;
    let mut len = 0u32;
    // SAFETY: with no buffer and a length of 0 the call only reports the length it needs.
    let result = unsafe { GetCurrentPackageFullName(&mut len, None) };
    if result == APPMODEL_ERROR_NO_PACKAGE {
        Install::Unpackaged
    } else {
        Install::Packaged
    }
}

#[cfg(not(windows))]
pub fn current() -> Install {
    Install::Unpackaged
}

/// The app id Windows gives a packaged app; a package cannot choose its own, so its toasts must use this one.
#[cfg(windows)]
pub fn package_app_id() -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::Storage::Packaging::Appx::GetCurrentApplicationUserModelId;
    let mut len = 0u32;
    // SAFETY: with no buffer the call only reports the length it needs, counting the final NUL.
    let _ = unsafe { GetCurrentApplicationUserModelId(&mut len, None) };
    if len == 0 {
        return None;
    }
    let mut buf = vec![0u16; len as usize];
    // SAFETY: the buffer holds `len` characters, as the first call asked for.
    let result = unsafe { GetCurrentApplicationUserModelId(&mut len, Some(PWSTR(buf.as_mut_ptr()))) };
    (result == ERROR_SUCCESS).then(|| String::from_utf16_lossy(&buf[..buf.iter().position(|&c| c == 0).unwrap_or(buf.len())]))
}

/// A packaged app's own data folder (`LocalState` in the package's folder under `%LOCALAPPDATA%\Packages`), or None unpackaged.
/// Windows redirects a package's writes to `%APPDATA%` into a copy where replacing a file by rename fails with error 17.
#[cfg(windows)]
pub fn local_state() -> Option<std::path::PathBuf> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFamilyName;
    let mut len = 0u32;
    // SAFETY: with no buffer the call only reports the length it needs, counting the final NUL.
    let _ = unsafe { GetCurrentPackageFamilyName(&mut len, None) };
    if len == 0 {
        return None;
    }
    let mut buf = vec![0u16; len as usize];
    // SAFETY: the buffer holds `len` characters, as the first call asked for.
    let result = unsafe { GetCurrentPackageFamilyName(&mut len, Some(PWSTR(buf.as_mut_ptr()))) };
    if result != ERROR_SUCCESS {
        return None;
    }
    let family = String::from_utf16_lossy(&buf[..buf.iter().position(|&c| c == 0).unwrap_or(buf.len())]);
    let local = std::env::var_os("LOCALAPPDATA")?;
    Some(std::path::PathBuf::from(local).join("Packages").join(family).join("LocalState"))
}

#[cfg(not(windows))]
pub fn local_state() -> Option<std::path::PathBuf> {
    None
}

/// True when Windows started a packaged Postbell through its startup task; false unpackaged or on any error.
#[cfg(windows)]
pub fn started_at_sign_in() -> bool {
    use windows::ApplicationModel::Activation::ActivationKind;
    use windows::ApplicationModel::AppInstance;
    if current() == Install::Unpackaged {
        return false;
    }
    // WinRT needs an initialized thread; the main thread is left for the window, which needs a single-threaded one.
    std::thread::spawn(|| {
        crate::alarms::init_thread();
        AppInstance::GetActivatedEventArgs().and_then(|a| a.Kind()).is_ok_and(|k| k == ActivationKind::StartupTask)
    })
    .join()
    .unwrap_or(false)
}

#[cfg(not(windows))]
pub fn started_at_sign_in() -> bool {
    false
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn a_test_run_has_no_package() {
        assert_eq!(current(), Install::Unpackaged);
        assert_eq!(package_app_id(), None);
        assert_eq!(local_state(), None);
        assert!(!started_at_sign_in());
    }
}
