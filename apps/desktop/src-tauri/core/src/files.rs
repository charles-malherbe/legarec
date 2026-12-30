//! The names of the files written in « Téléchargements ».

/// What Windows keeps for itself, whatever the extension.
const RESERVED: [&str; 4] = ["CON", "PRN", "AUX", "NUL"];
/// What a double click would run or mount: a file of the API never is one, one received by e-mail may be.
const PROGRAMS: [&str; 34] = [
    "exe", "msi", "msix", "appx", "bat", "cmd", "com", "scr", "pif", "ps1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta", "msc", "cpl", "reg", "inf", "lnk",
    "url", "jar", "iso", "img", "vhd", "vhdx", "app", "command", "terminal", "webloc", "dmg", "pkg",
];

/// A name that every system accepts, without a folder: « facture-2026-0142.pdf ».
pub fn safe_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let kept: String = last.chars().map(|char| if char.is_control() || matches!(char, '<' | '>' | ':' | '"' | '|' | '?' | '*') { '-' } else { char }).collect();
    let kept = kept.trim_matches([' ', '.']);
    let mut kept: String = kept.chars().take(120).collect();
    let (stem, extension) = split(&kept);
    let device = |stem: &str| {
        let upper = stem.to_ascii_uppercase();
        RESERVED.contains(&upper.as_str())
            || (upper.len() == 4 && (upper.starts_with("COM") || upper.starts_with("LPT")) && upper.ends_with(|last: char| last.is_ascii_digit()))
    };
    if stem.is_empty() || device(stem) {
        kept = format!("document-{kept}").trim_end_matches('-').to_owned();
    } else if PROGRAMS.contains(&extension.to_ascii_lowercase().as_str()) {
        kept.push_str(".txt");
    }
    kept
}

/// The same name, numbered as a browser does: « facture (1).pdf ».
pub fn numbered(name: &str, number: u32) -> String {
    if number == 0 {
        return name.to_owned();
    }
    match split(name) {
        (stem, "") => format!("{stem} ({number})"),
        (stem, extension) => format!("{stem} ({number}).{extension}"),
    }
}

fn split(name: &str) -> (&str, &str) {
    name.rsplit_once('.').filter(|(stem, _)| !stem.is_empty()).unwrap_or((name, ""))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_only_a_name() {
        for (given, kept) in [
            ("facture-2026-0142.pdf", "facture-2026-0142.pdf"),
            ("../../.ssh/config", "config"),
            ("C:\\Windows\\a.pdf", "a.pdf"),
            ("a:b?.csv", "a-b-.csv"),
            ("", "document"),
            ("..", "document"),
            ("nul.pdf", "document-nul.pdf"),
            ("LPT1", "document-LPT1"),
            ("releve.exe", "releve.exe.txt"),
            ("facture.pdf.HTA", "facture.pdf.HTA.txt"),
            ("quittance. ", "quittance"),
        ] {
            assert_eq!(safe_name(given), kept, "{given}");
        }
        assert_eq!(safe_name(&"é".repeat(300)).chars().count(), 120);
    }

    #[test]
    fn never_writes_over_another_file() {
        assert_eq!(numbered("a.pdf", 0), "a.pdf");
        assert_eq!(numbered("a.pdf", 2), "a (2).pdf");
        assert_eq!(numbered("a", 1), "a (1)");
    }
}
