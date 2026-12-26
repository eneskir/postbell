//! The names of the fonts on this computer, for a brand's pages. The window leaves out those it cannot draw with.

#[cfg(windows)]
pub fn list() -> Vec<String> {
    use std::collections::BTreeSet;
    use windows::Win32::Foundation::LPARAM;
    use windows::Win32::Graphics::Gdi::{EnumFontFamiliesExW, GetDC, ReleaseDC, DEFAULT_CHARSET, LOGFONTW, RASTER_FONTTYPE, SYMBOL_CHARSET, TEXTMETRICW};

    unsafe extern "system" fn found(font: *const LOGFONTW, _: *const TEXTMETRICW, kind: u32, names: LPARAM) -> i32 {
        // SAFETY: Windows calls this only inside `EnumFontFamiliesExW` below, with a valid font and the set it was given.
        let (font, names) = unsafe { (&*font, &mut *(names.0 as *mut BTreeSet<String>)) };
        let length = font.lfFaceName.iter().position(|c| *c == 0).unwrap_or(font.lfFaceName.len());
        let name = String::from_utf16_lossy(&font.lfFaceName[..length]);
        // A name with «@» is the same font turned for vertical text.
        if kind & RASTER_FONTTYPE == 0 && font.lfCharSet != SYMBOL_CHARSET && !name.starts_with('@') {
            names.insert(name);
        }
        1
    }

    let all = LOGFONTW { lfCharSet: DEFAULT_CHARSET, ..Default::default() };
    let mut names = BTreeSet::new();
    // SAFETY: the screen's device context is released on this thread, and `names` outlives the call that fills it.
    unsafe {
        let screen = GetDC(None);
        EnumFontFamiliesExW(screen, &all, Some(found), LPARAM(&raw mut names as isize), 0);
        ReleaseDC(None, screen);
    }
    names.into_iter().collect()
}

#[cfg(not(windows))]
pub fn list() -> Vec<String> {
    Vec::new()
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn lists_each_font_once_without_symbol_and_vertical_ones() {
        let names = super::list();
        assert!(names.iter().any(|n| n == "Arial"), "{names:?}");
        assert!(!names.iter().any(|n| n.starts_with('@') || n == "Wingdings"), "{names:?}");
        assert!(names.windows(2).all(|w| w[0] < w[1]));
    }
}
