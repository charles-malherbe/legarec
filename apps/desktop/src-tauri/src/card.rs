//! The signature in two colours of a personal mailbox (26/12/2026, request of the user), kept by the vault beside the account.
//! The screens draw both the preview and what is sent.
use crate::vault;
use legarec_mail::Card;

fn name(entry: &str) -> String {
    format!("{entry}:carte")
}

pub fn of(entry: &str) -> Option<Card> {
    serde_json::from_str(&vault::text(&name(entry))?).ok()
}

pub fn keep(entry: &str, card: Option<&Card>) -> bool {
    vault::keep(&name(entry), card.and_then(|card| serde_json::to_string(card).ok()).as_deref())
}
