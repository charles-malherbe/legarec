//! « Rester connecté »: the cookies that the API gave a duration, in the Credential Manager of Windows or the Keychain of
//! macOS; the personal mailboxes of a colleague, under other names. Refused by the system, the session ends with the application: never a file instead.
use legarec_core::jar::Jar;

const SERVICE: &str = "fr.legarec.bureau";
const ACCOUNT: &str = "session";

#[cfg(any(windows, target_os = "macos"))]
pub fn read() -> Jar {
    keyring::Entry::new(SERVICE, ACCOUNT).and_then(|entry| entry.get_password()).ok().and_then(|kept| serde_json::from_str(&kept).ok()).unwrap_or_default()
}

#[cfg(any(windows, target_os = "macos"))]
pub fn write(jar: &Jar) {
    let Ok(entry) = keyring::Entry::new(SERVICE, ACCOUNT) else { return };
    let kept = if jar.is_empty() { None } else { serde_json::to_string(jar).ok() };
    // Not written, what was there must not come back at the next start either.
    if kept.is_none_or(|text| entry.set_password(&text).is_err()) {
        let _ = entry.delete_credential();
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn read() -> Jar {
    let _ = (SERVICE, ACCOUNT);
    Jar::default()
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn write(_: &Jar) {}

/// A text kept by the system under a name; none where the system has no vault.
#[cfg(any(windows, target_os = "macos"))]
pub fn text(name: &str) -> Option<String> {
    keyring::Entry::new(SERVICE, name).and_then(|entry| entry.get_password()).ok()
}

/// Keeps it, or forgets it.
#[cfg(any(windows, target_os = "macos"))]
pub fn keep(name: &str, text: Option<&str>) -> bool {
    let Ok(entry) = keyring::Entry::new(SERVICE, name) else { return false };
    match text {
        Some(text) => entry.set_password(text).is_ok(),
        None => matches!(entry.delete_credential(), Ok(()) | Err(keyring::Error::NoEntry)),
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn text(_: &str) -> Option<String> {
    None
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn keep(_: &str, _: Option<&str>) -> bool {
    false
}
