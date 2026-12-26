//! The signature in two colours of a personal mailbox (26/12/2026, request of the user), kept by the vault beside the account.
//! The screens draw both the preview and what is sent.
use crate::vault;
use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    role: String,
    phone: String,
    extension: String,
    postal: String,
    /// Nine digits when the signature shows it, else empty.
    #[serde(default)]
    siren: String,
    main: String,
    accent: String,
}

fn name(entry: &str) -> String {
    format!("{entry}:carte")
}

impl Card {
    pub fn of(entry: &str) -> Option<Self> {
        serde_json::from_str(&vault::text(&name(entry))?).ok()
    }
    pub fn is_valid(&self) -> bool {
        let line = |text: &str, length: usize| text.chars().count() <= length && !text.contains(char::is_control);
        let siren = self.siren.is_empty() || (self.siren.len() == 9 && self.siren.bytes().all(|byte| byte.is_ascii_digit()));
        let colour = |text: &str| text.strip_prefix('#').is_some_and(|hex| hex.len() == 6 && hex.bytes().all(|byte| byte.is_ascii_hexdigit()));
        line(&self.role, 80)
            && line(&self.phone, 30)
            && line(&self.extension, 6)
            && line(&self.postal, 160)
            && siren
            && colour(&self.main)
            && colour(&self.accent)
    }
}

pub fn keep(entry: &str, card: Option<&Card>) -> bool {
    vault::keep(&name(entry), card.and_then(|card| serde_json::to_string(card).ok()).as_deref())
}
