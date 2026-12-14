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

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn a_test_run_has_no_package() {
        assert_eq!(current(), Install::Unpackaged);
    }
}
