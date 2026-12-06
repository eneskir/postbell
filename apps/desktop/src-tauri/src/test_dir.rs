use std::ops::Deref;
use std::path::{Path, PathBuf};

/// A fresh folder under the system temp folder that is removed when the test ends.
/// A failing test keeps it, so what it wrote can be looked at.
pub struct TestDir(PathBuf);

impl TestDir {
    /// `name` must be unique among the tests; the process id keeps two runs apart.
    pub fn new(name: &str) -> Self {
        let d = std::env::temp_dir().join(format!("postbell-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        TestDir(d)
    }
}

impl Deref for TestDir {
    type Target = Path;
    fn deref(&self) -> &Path {
        &self.0
    }
}

impl Drop for TestDir {
    fn drop(&mut self) {
        if std::thread::panicking() {
            return;
        }
        // remove_dir_all removes a link or junction inside without following it.
        if let Err(e) = std::fs::remove_dir_all(&self.0) {
            panic!("test folder {} was not removed: {e}", self.0.display());
        }
    }
}
