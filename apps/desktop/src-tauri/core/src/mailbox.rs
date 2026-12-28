//! A personal mailbox as the screens and the native side tell of it: the account, its messages, what it signs with, and what
//! went wrong. Nothing here speaks to a server (legarec-mail does): tested on any computer, and held to `wire.json`.
use crate::letters::is_email;
use serde::{Deserialize, Serialize};

/// What went wrong, as the screens say it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Trouble {
    /// The server cannot be reached, or its certificate is not good.
    Unreachable,
    /// The address or the password is refused.
    Refused,
    /// It answered something else than expected.
    Failed,
    /// Too large to be read here.
    TooLarge,
    /// Not an address, a server nor a message.
    Invalid,
}

/// What each server answered: nothing when it takes the account.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Tried {
    pub imap: Option<Trouble>,
    pub smtp: Option<Trouble>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub address: String,
    pub first_name: String,
    pub last_name: String,
    pub password: String,
    pub imap: String,
    pub smtp: String,
}

impl Account {
    /// Who writes, as the correspondents see it: « Camille LAURENT ». Either part may be missing.
    pub fn name(&self) -> Option<String> {
        let name = format!("{} {}", self.first_name.trim(), self.last_name.trim()).trim().to_owned();
        Some(name).filter(|name| !name.is_empty())
    }

    /// The servers are names, never an address with a port or a path; the rest holds on one line.
    pub fn is_valid(&self) -> bool {
        let host = |name: &str| {
            name.len() <= 253
                && name.contains('.')
                && name
                    .split('.')
                    .all(|part| !part.is_empty() && !part.starts_with('-') && part.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-'))
        };
        let line = |text: &str, length: usize| text.chars().count() <= length && !text.contains(char::is_control);
        is_email(&self.address)
            && host(&self.imap)
            && host(&self.smtp)
            && line(&self.first_name, 60)
            && line(&self.last_name, 60)
            && line(&self.password, 256)
            && !self.password.is_empty()
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub uid: u32,
    pub from: String,
    pub address: String,
    pub subject: String,
    /// In seconds, as the message says it.
    pub date: Option<i64>,
    pub unread: bool,
}

/// A page of the inbox, the latest first.
#[derive(Debug, Serialize)]
pub struct Mailbox {
    pub total: u32,
    pub rows: Vec<Row>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Piece {
    pub name: String,
    pub size: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub uid: u32,
    pub from: String,
    pub address: String,
    /// Where an answer goes: « Répondre à » when the message asks for it.
    pub reply_to: String,
    pub to: String,
    pub subject: String,
    pub date: Option<i64>,
    pub text: String,
    pub pieces: Vec<Piece>,
    pub message_id: Option<String>,
}

/// A message to send, as the screen gives it after its confirmation.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outgoing {
    pub to: String,
    pub subject: String,
    pub text: String,
    /// The message answered: both are shown together.
    #[serde(default)]
    pub in_reply_to: Option<String>,
    /// The same words, drawn by the screens for a signature with colours; without it, a plain message.
    #[serde(default)]
    pub html: Option<String>,
}

/// `SIGNATURE` of the screens.
const SIGNATURE: usize = 800;

/// What a person signs the messages of a mailbox with.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Signature {
    pub signature: String,
    /// In the answers too, above the message answered.
    pub sign_replies: bool,
}

impl Signature {
    pub fn is_valid(&self) -> bool {
        self.signature.encode_utf16().count() <= SIGNATURE && !self.signature.contains(|letter: char| letter.is_control() && letter != '\n')
    }
}

/// The signature in two colours of a personal mailbox (26/12/2026, request of the user). The screens draw both the preview
/// and what is sent.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    pub role: String,
    pub phone: String,
    pub extension: String,
    pub postal: String,
    /// Nine digits when the signature shows it, else empty.
    #[serde(default)]
    pub siren: String,
    pub main: String,
    pub accent: String,
}

impl Card {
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

/// What the screens know of the account.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    pub address: String,
    pub first_name: String,
    pub last_name: String,
    pub imap: String,
    pub smtp: String,
    #[serde(flatten)]
    pub signature: Signature,
    pub card: Option<Card>,
}

/// The settings of a mailbox, as the screen gives them: no password, the one kept stays.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub first_name: String,
    pub last_name: String,
    pub imap: String,
    pub smtp: String,
    pub password: Option<String>,
    #[serde(flatten)]
    pub signature: Signature,
    /// The signature with colours, whose words are those of `signature`; none, a plain one.
    pub card: Option<Card>,
}

/// The messages not read of a mailbox.
#[derive(Debug, Serialize)]
pub struct Count {
    pub address: String,
    pub unread: u32,
}

/// The names a provider gives the folder of what was sent, when it does not say which one it is; as the server writes them,
/// accents included (modified UTF-7), and as they read.
const SENT: [&str; 10] = [
    "sent",
    "sent messages",
    "sent items",
    "envoyés",
    "envoy&aok-s",
    "messages envoyés",
    "messages envoy&aok-s",
    "éléments envoyés",
    "&amk-l&aok-ments envoy&aok-s",
    "objets envoy&aok-s",
];

/// Where a message just sent is filed: the folder the server marks as such, or the one named as such, under the inbox too
/// (`INBOX.Sent`, `INBOX/Sent`). None: no copy is kept, rather than one in a folder chosen at a guess.
pub fn sent_folder<'a>(folders: &[(&'a str, bool)]) -> Option<&'a str> {
    let marked = folders.iter().find(|(_, marked)| *marked);
    let named = || {
        folders.iter().find(|(name, _)| {
            let name = name.to_lowercase();
            let name = name.strip_prefix("inbox.").or_else(|| name.strip_prefix("inbox/")).unwrap_or(&name);
            SENT.contains(&name)
        })
    };
    marked.or_else(named).map(|(name, _)| *name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_what_was_sent_where_the_server_says() {
        assert_eq!(sent_folder(&[("INBOX", false), ("Sent", false), ("Courrier parti", true)]), Some("Courrier parti"));
    }

    #[test]
    fn files_what_was_sent_in_the_folder_named_so() {
        for name in ["Sent", "INBOX.Sent", "INBOX/Sent", "Sent Messages", "Envoy&AOk-s", "&AMk-l&AOk-ments envoy&AOk-s", "Éléments envoyés"] {
            assert_eq!(sent_folder(&[("INBOX", false), ("Drafts", false), (name, false)]), Some(name), "{name}");
        }
    }

    #[test]
    fn keeps_no_copy_rather_than_guess_a_folder() {
        assert_eq!(sent_folder(&[("INBOX", false), ("Drafts", false), ("Clients/Sent", false), ("Unsent", false)]), None);
        assert_eq!(sent_folder(&[]), None);
    }
}
