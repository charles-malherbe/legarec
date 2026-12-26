//! The signature with a logo and two colours of a personal mailbox (26/12/2026, request of the user). What it says is kept by
//! the vault, beside the account; its logo, too heavy for it, is a picture in the folder of the application. The screens draw
//! both the preview and what is sent.
use crate::vault;
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Manager};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n";
const AS_TEXT: &str = "data:image/png;base64,";
/// The screens draw it again, no larger than it shows.
const HEAVIEST: usize = 300_000;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    role: String,
    phone: String,
    extension: String,
    postal: String,
    site: String,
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
        let colour = |text: &str| text.strip_prefix('#').is_some_and(|hex| hex.len() == 6 && hex.bytes().all(|byte| byte.is_ascii_hexdigit()));
        line(&self.role, 80)
            && line(&self.phone, 30)
            && line(&self.extension, 6)
            && line(&self.postal, 160)
            && line(&self.site, 120)
            && colour(&self.main)
            && colour(&self.accent)
    }
}

pub fn keep(entry: &str, card: Option<&Card>) -> bool {
    vault::keep(&name(entry), card.and_then(|card| serde_json::to_string(card).ok()).as_deref())
}

/// The entry is made of letters, digits, « - » and « : » only (`entries` of mail.rs).
fn file(app: &AppHandle, entry: &str) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("signatures").join(format!("{}.png", entry.replace(':', "-"))))
}

pub fn logo(app: &AppHandle, entry: &str) -> Option<Vec<u8>> {
    fs::read(file(app, entry)?).ok().filter(|picture| picture.starts_with(PNG))
}

pub fn logo_text(app: &AppHandle, entry: &str) -> Option<String> {
    logo(app, entry).map(|picture| format!("{AS_TEXT}{}", STANDARD.encode(picture)))
}

/// A picture as the screens give it; nothing when it is not one.
pub fn picture(text: &str) -> Option<Vec<u8>> {
    let text = text.strip_prefix(AS_TEXT).filter(|text| text.len() <= HEAVIEST / 3 * 4 + 4)?;
    STANDARD.decode(text).ok().filter(|picture| picture.starts_with(PNG))
}

pub fn keep_logo(app: &AppHandle, entry: &str, picture: Option<&[u8]>) -> bool {
    let Some(path) = file(app, entry) else { return picture.is_none() };
    match picture {
        Some(picture) => path.parent().is_some_and(|folder| fs::create_dir_all(folder).is_ok()) && fs::write(path, picture).is_ok(),
        None => !path.exists() || fs::remove_file(path).is_ok(),
    }
}
