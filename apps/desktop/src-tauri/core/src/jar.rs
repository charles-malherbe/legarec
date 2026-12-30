//! The cookies of the session. They never reach the screens: only the native side sends them, and only to the API.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// The longest session kept after the application is closed, whatever the API says.
const LONGEST: u64 = 90 * 24 * 3600;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Cookie {
    value: String,
    /// Seconds since 1970; none, it ends with the application, as with a browser.
    until: Option<u64>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Jar(BTreeMap<String, Cookie>);

impl Jar {
    /// Reads one `Set-Cookie` of the API. Anything but a `__Host-` cookie is ignored: the API sends no other.
    pub fn receive(&mut self, header: &str, now: u64) {
        let mut parts = header.split(';').map(str::trim);
        let Some((name, value)) = parts.next().and_then(|pair| pair.split_once('=')) else { return };
        let clean = |text: &str| text.bytes().all(|byte| byte.is_ascii_graphic() && byte != b';' && byte != b',');
        if !name.starts_with("__Host-") || !clean(name) || !clean(value) {
            return;
        }
        let age = parts.find_map(|part| {
            let (key, seconds) = part.split_once('=')?;
            key.eq_ignore_ascii_case("max-age").then(|| seconds.parse::<i64>().unwrap_or(0))
        });
        if value.is_empty() || age.is_some_and(|seconds| seconds <= 0) {
            self.0.remove(name);
            return;
        }
        let until = age.map(|seconds| now + u64::try_from(seconds).unwrap_or(0).min(LONGEST));
        self.0.insert(name.to_owned(), Cookie { value: value.to_owned(), until });
    }

    /// The `Cookie` header, or nothing without a session.
    pub fn header(&self, now: u64) -> Option<String> {
        let sent: Vec<String> =
            self.0.iter().filter(|(_, cookie)| cookie.until.is_none_or(|until| until > now)).map(|(name, cookie)| format!("{name}={}", cookie.value)).collect();
        (!sent.is_empty()).then(|| sent.join("; "))
    }

    /// What is kept once the application is closed: the cookies the API gave a duration (« Rester connecté »), and no other.
    pub fn lasting(&self, now: u64) -> Self {
        Self(self.0.iter().filter(|(_, cookie)| cookie.until.is_some_and(|until| until > now)).map(|(name, cookie)| (name.clone(), cookie.clone())).collect())
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn clear(&mut self) {
        self.0.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const ATTRIBUTES: &str = "Path=/; Secure; HttpOnly; SameSite=Strict";

    #[test]
    fn keeps_and_sends_what_the_api_gives() {
        let mut jar = Jar::default();
        assert_eq!(jar.header(0), None);
        jar.receive(&format!("__Host-staff=abc.def; {ATTRIBUTES}"), 0);
        jar.receive(&format!("__Host-device=xyz; {ATTRIBUTES}; Max-Age=60"), 100);
        assert_eq!(jar.header(120).as_deref(), Some("__Host-device=xyz; __Host-staff=abc.def"));
        assert_eq!(jar.header(160).as_deref(), Some("__Host-staff=abc.def"));
    }

    #[test]
    fn forgets_what_the_api_takes_back() {
        let mut jar = Jar::default();
        jar.receive("__Host-staff=abc", 0);
        jar.receive(&format!("__Host-staff=; {ATTRIBUTES}; Max-Age=0"), 0);
        assert!(jar.is_empty());
    }

    #[test]
    fn only_a_session_meant_to_last_is_kept() {
        let mut jar = Jar::default();
        jar.receive("__Host-staff=short", 0);
        assert!(jar.lasting(0).is_empty());
        jar.receive("__Host-staff=long; Max-Age=100", 0);
        assert_eq!(jar.lasting(50).header(50).as_deref(), Some("__Host-staff=long"));
        assert!(jar.lasting(100).is_empty());
        jar.receive("__Host-staff=long; Max-Age=99999999999", 0);
        assert!(jar.lasting(LONGEST).is_empty());
    }

    #[test]
    fn refuses_what_is_not_a_cookie_of_the_api() {
        let mut jar = Jar::default();
        for header in ["", "staff=abc", "__Host-staff", "__Host-staff=a b", "__Host-staff=a\r\nX: 1", "=abc"] {
            jar.receive(header, 0);
        }
        assert!(jar.is_empty());
    }
}
