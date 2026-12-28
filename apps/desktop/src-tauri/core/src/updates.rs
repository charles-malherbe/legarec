//! The update that waits to be installed.

/// The file already downloaded for the version `held`, kept while a new look finds that same version: looking again must not
/// throw it away, or « Redémarrer » would have nothing left to install.
pub fn kept<File>(held: &str, file: Option<File>, found: Option<&str>) -> Option<File> {
    file.filter(|_| found == Some(held))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_what_was_downloaded_for_the_same_version() {
        assert_eq!(kept("1.0.11", Some(7), Some("1.0.11")), Some(7));
        assert_eq!(kept("1.0.11", None::<u8>, Some("1.0.11")), None);
    }

    #[test]
    fn drops_what_was_downloaded_for_another_version() {
        assert_eq!(kept("1.0.11", Some(7), Some("1.0.12")), None);
        assert_eq!(kept("1.0.11", Some(7), None), None);
    }
}
