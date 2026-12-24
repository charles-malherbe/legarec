//! The addresses the screens may ask for. A screen never chooses a server: it gives the end of an address of the API.

/// The end of an address of the API: « /cases/search?page=1 ». Nothing that could lead elsewhere.
pub fn is_api_path(path: &str) -> bool {
    let route = path.split('?').next().unwrap_or_default().to_ascii_lowercase();
    path.starts_with('/')
        && !path.starts_with("//")
        && path.len() <= 4096
        && path.bytes().all(|byte| byte.is_ascii_graphic() && !matches!(byte, b'\\' | b'#' | b'@' | b'"' | b'<' | b'>'))
        && !route.contains("%2f")
        && !route.contains("%5c")
        && !route.split('/').any(|part| matches!(part.replace("%2e", ".").as_str(), "." | ".."))
}

/// A page of the portal, opened from a menu, a notification or another window.
pub fn is_page(path: &str) -> bool {
    path.starts_with('/') && !path.starts_with("//") && path.len() <= 2048 && !path.contains(['\\', '\n', '\r']) && !path.contains("..")
}

/// The identifier of a case, in the address of its page: never a name nor a SIRET typed by someone.
pub fn is_case_key(key: &str) -> bool {
    !key.is_empty() && key.len() <= 64 && key.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-') && key != "nouveau" && key != "import"
}

/// What the system may open: a page of the web, the phone (3CX) or an e-mail. Never a file nor a program.
pub fn is_external(url: &str) -> bool {
    let printable = url.len() <= 4096 && url.bytes().all(|byte| byte.is_ascii_graphic());
    let phone = |number: &str| {
        !number.is_empty() && number.len() <= 20 && number.bytes().enumerate().all(|(at, byte)| byte.is_ascii_digit() || (at == 0 && byte == b'+'))
    };
    printable
        && (url.strip_prefix("https://").is_some_and(|rest| rest.starts_with(|first: char| first.is_ascii_alphanumeric()))
            || url.strip_prefix("tel:").is_some_and(phone)
            || url.strip_prefix("mailto:").is_some_and(|rest| rest.contains('@')))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_the_api_and_nothing_else() {
        for path in ["/shell", "/cases/search?creditor=all&page=1", "/cases/0197-ab/hangup", "/search?query=a%2Fb"] {
            assert!(is_api_path(path), "{path}");
        }
        for path in ["", "shell", "//evil.example", "/\\evil", "/../partner/cases", "/a/%2e%2E/b", "/a%2f..%2fb", "/a b", "/a\nHost: b", "/a#b", "/a@b", "/./a"]
        {
            assert!(!is_api_path(path), "{path}");
        }
    }

    #[test]
    fn opens_a_page_of_the_portal() {
        assert!(is_page("/debiteurs?onglet=en-retard"));
        assert!(!is_page("https://evil.example"));
        assert!(!is_page("//evil.example"));
    }

    #[test]
    fn opens_a_case_by_its_identifier() {
        assert!(is_case_key("0193b1f2-7c1a-7000-8000-000000000001"));
        assert!(is_case_key("51233487100088"));
        for key in ["", "nouveau", "../x", "a/b", "Bâtiplus"] {
            assert!(!is_case_key(key), "{key}");
        }
    }

    #[test]
    fn gives_the_system_only_links() {
        for url in ["https://www.bodacc.fr/a", "tel:+33187880298", "mailto:contact@legarec.fr?subject=a%20b"] {
            assert!(is_external(url), "{url}");
        }
        for url in ["http://a.fr", "file:///etc/passwd", "javascript:alert(1)", "https:///a", "tel:", "tel:01;ext=2", "ms-settings:", "C:\\a.exe", "mailto:"] {
            assert!(!is_external(url), "{url}");
        }
    }
}
