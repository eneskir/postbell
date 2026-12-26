//! The logo a brand's pages carry: one file in the brand's folder, as `core/page-look.ts` names it. The window sends the
//! file's bytes, never a path to copy.

use serde::Deserialize;
use std::fs;
use std::io::Write;

use crate::decision::pin;
use crate::packages::{package_root, Registry};
use crate::store::PortErr;

const EXTENSIONS: [&str; 3] = ["png", "jpg", "webp"];
pub const MAX: usize = 5 * 1024 * 1024;

fn file_name(extension: &str) -> String {
    format!("postbell-logo.{extension}")
}

pub fn is_file_name(name: &str) -> bool {
    EXTENSIONS.iter().any(|e| name == file_name(e))
}

#[derive(Deserialize)]
pub struct Logo {
    folder: String,
    extension: String,
}

/// Writes the logo in place of the brand's earlier one and returns its name.
pub fn save(registry: &Registry, logo: &Logo, bytes: &[u8]) -> Result<String, PortErr> {
    if !EXTENSIONS.contains(&logo.extension.as_str()) || bytes.is_empty() || bytes.len() > MAX {
        return Err(PortErr::new("LOGO_INVALID", format!("{} bytes, {}", bytes.len(), logo.extension)));
    }
    let root = package_root(registry, &logo.folder, "")?;
    let _pinned = pin(&root)?;
    let name = file_name(&logo.extension);
    crate::mcp::put(&root, &name, |to| to.write_all(bytes)).map_err(crate::posts::failed)?;
    for other in EXTENSIONS.iter().filter(|e| **e != logo.extension) {
        let _ = fs::remove_file(root.join(file_name(other)));
    }
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    #[test]
    fn a_new_logo_replaces_the_earlier_one_and_touches_nothing_else() {
        let root = TestDir::new("logo");
        let folder = root.display().to_string();
        let mut registry = Registry::default();
        registry.set(vec![folder.clone()]);
        fs::write(root.join("logo.png"), b"mine").unwrap();
        let put = |extension: &str, bytes: &[u8]| save(&registry, &Logo { folder: folder.clone(), extension: extension.into() }, bytes);
        assert_eq!(put("png", b"one").unwrap(), "postbell-logo.png");
        assert_eq!(put("png", b"two").unwrap(), "postbell-logo.png");
        assert_eq!(fs::read(root.join("postbell-logo.png")).unwrap(), b"two");
        assert_eq!(put("webp", b"three").unwrap(), "postbell-logo.webp");
        assert!(!root.join("postbell-logo.png").exists());
        assert_eq!(fs::read(root.join("logo.png")).unwrap(), b"mine");
        for (extension, bytes) in [("exe", &b"x"[..]), ("svg", b"<svg/>"), ("../a.png", b"x"), ("png", b""), ("png", &vec![0; MAX + 1])] {
            assert_eq!(put(extension, bytes).unwrap_err().code, "LOGO_INVALID");
        }
        let elsewhere = Logo { folder: std::env::temp_dir().display().to_string(), extension: "png".into() };
        assert_eq!(save(&registry, &elsewhere, b"x").unwrap_err().code, "FOLDER_NOT_REGISTERED");
        assert_eq!(fs::read_dir(&*root).unwrap().count(), 2);
    }
}
