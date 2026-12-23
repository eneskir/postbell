//! Gives a post's files to another program: dragged out of the window, or copied for Ctrl+V. Windows gets the files
//! themselves, as Explorer would give them, always as a copy.

use std::path::{Path, PathBuf};

use crate::open::{self, Shown};
use crate::packages::Registry;
use crate::store::PortErr;

/// A file to hand over: one of the package's, or the crop that stands in for an Instagram page.
#[derive(serde::Deserialize)]
#[serde(untagged)]
pub enum Handed {
    Crop { crop: String },
    File(Shown),
}

/// Every file, once each is still the one the window last read; one that is not stops them all.
pub fn paths(registry: &Registry, data: &Path, folder: &str, files: &[Handed]) -> Result<Vec<PathBuf>, PortErr> {
    if files.is_empty() {
        return Err(PortErr::new("FILE_MISSING", folder));
    }
    files
        .iter()
        .map(|f| match f {
            Handed::File(s) => open::still_shown(registry, folder, s),
            Handed::Crop { crop } => crate::crop::stored(data, crop).ok_or_else(|| PortErr::new("FILE_MISSING", crop)),
        })
        .collect()
}

#[cfg(windows)]
mod win {
    use std::path::PathBuf;
    use windows::core::{Result, HSTRING};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoTaskMemFree, IDataObject};
    use windows::Win32::System::Ole::{OleFlushClipboard, OleInitialize, OleSetClipboard, OleUninitialize, DROPEFFECT_COPY, DROPEFFECT_NONE};
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{BHID_DataObject, SHCreateShellItemArrayFromIDLists, SHDoDragDrop, SHParseDisplayName};

    struct IdList(*mut ITEMIDLIST);
    impl Drop for IdList {
        fn drop(&mut self) {
            // SAFETY: the Shell allocated the list, and nothing keeps it.
            unsafe { CoTaskMemFree(Some(self.0 as *const _)) }
        }
    }

    /// The Shell's own data object, so a program finds in it every format it finds in one from Explorer.
    pub fn data_object(files: &[PathBuf]) -> Result<IDataObject> {
        let mut lists = Vec::with_capacity(files.len());
        for f in files {
            let mut pidl = std::ptr::null_mut();
            // SAFETY: the out pointer is valid; the list is freed by `IdList`.
            unsafe { SHParseDisplayName(&HSTRING::from(f.as_os_str()), None, &mut pidl, 0, None)? };
            lists.push(IdList(pidl));
        }
        let raw: Vec<*const ITEMIDLIST> = lists.iter().map(|l| l.0 as *const _).collect();
        // SAFETY: the lists outlive the call, and the array copies them.
        unsafe { SHCreateShellItemArrayFromIDLists(&raw)?.BindToHandler(None, &BHID_DataObject) }
    }

    /// Dragging and the clipboard need OLE on the calling thread, which must be the window's own.
    pub fn ole<T>(f: impl FnOnce() -> Result<T>) -> Result<T> {
        // SAFETY: each successful initialization is undone once, after the interfaces made in `f` are dropped.
        unsafe {
            OleInitialize(None)?;
            let r = f();
            OleUninitialize();
            r
        }
    }

    /// Runs until the files are dropped or the drag is given up; true when a program took them.
    pub fn drag(window: HWND, files: &[PathBuf]) -> Result<bool> {
        // SAFETY: the window belongs to this thread; the Shell gives its own drop source and drag image.
        ole(|| unsafe { SHDoDragDrop(Some(window), &data_object(files)?, None, DROPEFFECT_COPY) }).map(|effect| effect != DROPEFFECT_NONE)
    }

    pub fn copy(files: &[PathBuf]) -> Result<()> {
        // SAFETY: flushing leaves the files on the clipboard after the object is gone.
        ole(|| unsafe {
            OleSetClipboard(&data_object(files)?)?;
            OleFlushClipboard()
        })
    }
}

#[cfg(windows)]
pub use win::{copy, drag};

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use windows::Win32::System::Com::{DVASPECT_CONTENT, FORMATETC, TYMED_HGLOBAL};
    use windows::Win32::System::Ole::{ReleaseStgMedium, CF_HDROP};
    use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};

    /// The paths a program reads from the files it is given.
    fn received(files: &[PathBuf]) -> Vec<PathBuf> {
        win::ole(|| unsafe {
            let object = win::data_object(files)?;
            let format = FORMATETC { cfFormat: CF_HDROP.0, ptd: std::ptr::null_mut(), dwAspect: DVASPECT_CONTENT.0, lindex: -1, tymed: TYMED_HGLOBAL.0 as u32 };
            let mut medium = object.GetData(&format)?;
            let drop = HDROP(medium.u.hGlobal.0);
            let paths = (0..DragQueryFileW(drop, u32::MAX, None))
                .map(|i| {
                    let mut name = vec![0; DragQueryFileW(drop, i, None) as usize + 1];
                    let n = DragQueryFileW(drop, i, Some(&mut name)) as usize;
                    PathBuf::from(String::from_utf16_lossy(&name[..n]))
                })
                .collect();
            ReleaseStgMedium(&mut medium);
            Ok(paths)
        })
        .unwrap()
    }

    #[test]
    fn a_program_receives_every_file_in_order() {
        let d = crate::test_dir::TestDir::new("hand");
        let other = d.join("another folder");
        std::fs::create_dir(&other).unwrap();
        let files = [d.join("02 ışık.png"), other.join("01.png"), d.join("a, b & c.mp4")];
        for f in &files {
            std::fs::write(f, b"x").unwrap();
        }
        // The Shell writes out a short name in the folder's path (`RUNNER~1`), so both sides are compared in full.
        let full = |l: &[PathBuf]| l.iter().map(|f| f.canonicalize().unwrap()).collect::<Vec<_>>();
        assert_eq!(full(&received(&files)), full(&files));
        assert_eq!(full(&received(&files[..1])), full(&files[..1]));
        assert!(win::ole(|| win::data_object(&[d.join("missing.png")])).is_err());
    }
}
