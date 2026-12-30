//! The addresses the screens may ask for. A screen never chooses a server: it gives the end of an address of the API.
use crate::letters::{Letter, letter};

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

/// A telephone number as the system takes it: digits, after a « + » or not.
pub fn is_phone(number: &str) -> bool {
    let figures = number.strip_prefix('+').unwrap_or(number);
    !figures.is_empty() && number.len() <= 20 && figures.bytes().all(|byte| byte.is_ascii_digit())
}

/// What the system may open: a page of the web, the phone (3CX) or an e-mail. Never a file nor a program.
pub fn is_external(url: &str) -> bool {
    let printable = url.len() <= 4096 && url.bytes().all(|byte| byte.is_ascii_graphic());
    printable
        && (url.strip_prefix("https://").is_some_and(|rest| rest.starts_with(|first: char| first.is_ascii_alphanumeric()))
            || url.strip_prefix("tel:").is_some_and(is_phone)
            || url.strip_prefix("mailto:").is_some_and(|rest| rest.contains('@')))
}

/// The address of the portal, whose pages the application shows itself.
pub const PORTAL: &str = "https://espace.legarec.fr";
const SCHEME: &str = "legarec:";

/// The page behind an address of the portal: `https://espace.legarec.fr/debiteurs/…`, met in an e-mail or a note.
pub fn portal_page(url: &str) -> Option<&str> {
    url.strip_prefix(PORTAL).filter(|page| is_page(page))
}

/// The shortest number of a debtor: under it, the extension of a colleague.
const SHORTEST: usize = 6;

/// What a `legarec://` link asks for. Anyone may write one, in an e-mail or on a web page: it opens a page, or says which case
/// has a number, and does nothing.
#[derive(Debug, PartialEq, Eq)]
pub enum Link {
    Page(String),
    Search,
    /// A message to write.
    Letter(Letter),
    /// The number that rings on the extension, told by 3CX; none when it is hidden, or that of a colleague.
    Call(Option<String>),
}

/// `legarec://debiteurs/<identifier>`, `legarec://relances`. No parameter but the acknowledgment to show: a page filled in
/// beforehand by someone else would look like the work of whoever opens it.
pub fn link(url: &str) -> Option<Link> {
    if let Some(letter) = letter(url) {
        return Some(Link::Letter(letter));
    }
    let rest = url.get(..SCHEME.len()).filter(|scheme| scheme.eq_ignore_ascii_case(SCHEME)).and(url.get(SCHEME.len()..))?;
    if rest.len() > 200 {
        return None;
    }
    let (path, query) = rest.split_once('?').map_or((rest, None), |(path, query)| (path, Some(query)));
    let path = path.trim_matches('/');
    if path == "ecrire" && query.is_none() {
        return Some(Link::Letter(Letter::default()));
    }
    if let Some(number) = path.strip_prefix("appel").filter(|rest| query.is_none() && (rest.is_empty() || rest.starts_with('/'))) {
        // Written by 3CX in place of %CallerNumber%, whose « + » an address may hide.
        let number = number.trim_start_matches('/').replace("%2B", "+").replace("%2b", "+");
        return Some(Link::Call((is_phone(&number) && number.len() >= SHORTEST).then_some(number)));
    }
    let plain = |part: &str| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-');
    if !path.is_empty() && !path.split('/').all(plain) {
        return None;
    }
    match query {
        None if path == "rechercher" => Some(Link::Search),
        None => Some(Link::Page(format!("/{path}"))),
        Some(query) => query.strip_prefix("accuse=").filter(|key| plain(key)).map(|key| Link::Page(format!("/{path}?accuse={key}"))),
    }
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
    fn follows_a_link_to_a_page() {
        let page = |page: &str| Some(Link::Page(page.into()));
        assert_eq!(link("legarec://debiteurs/0193b1f2-7c1a"), page("/debiteurs/0193b1f2-7c1a"));
        assert_eq!(link("LEGAREC://relances/"), page("/relances"));
        assert_eq!(link("legarec://"), page("/"));
        assert_eq!(link("legarec://documents/courriers?accuse=0193b1f2"), page("/documents/courriers?accuse=0193b1f2"));
        assert_eq!(link("legarec://rechercher"), Some(Link::Search));
        assert_eq!(link("legarec://appels"), page("/appels"));
        assert_eq!(link("legarec://ecrire"), Some(Link::Letter(Letter::default())));
        assert!(matches!(link("mailto:a@b.fr"), Some(Link::Letter(letter)) if letter.to == "a@b.fr"));
        for url in [
            "https://a.fr",
            "legarec",
            "legarec://a/../b",
            "legarec://a//b",
            "legarec://documents/rediger?objet=x",
            "legarec://a%2fb",
            "legarec://é",
            "legarec://a#b",
        ] {
            assert_eq!(link(url), None, "{url}");
        }
    }

    #[test]
    fn takes_the_number_that_rings() {
        let call = |number: &str| Some(Link::Call(Some(number.into())));
        assert_eq!(link("legarec://appel/0612345678"), call("0612345678"));
        assert_eq!(link("legarec://appel/+33612345678"), call("+33612345678"));
        assert_eq!(link("legarec://appel/%2B33612345678/"), call("+33612345678"));
        for url in [
            "legarec://appel/",
            "legarec://appel",
            "legarec://appel/104",
            "legarec://appel/anonymous",
            "legarec://appel/%CallerNumber%",
            "legarec://appel/06;1",
        ] {
            assert_eq!(link(url), Some(Link::Call(None)), "{url}");
        }
    }

    #[test]
    fn keeps_the_pages_of_the_portal() {
        assert_eq!(portal_page("https://espace.legarec.fr/debiteurs/a?onglet=notes"), Some("/debiteurs/a?onglet=notes"));
        for url in ["https://espace.legarec.fr", "https://espace.legarec.fr.evil.example/a", "https://partenaires.legarec.fr/a", "http://espace.legarec.fr/a"] {
            assert_eq!(portal_page(url), None, "{url}");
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
