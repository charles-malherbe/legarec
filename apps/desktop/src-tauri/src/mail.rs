//! « Boîtes personnelles » (26/12/2026, request of the user): the mailboxes of the person themself, beside that of the firm,
//! in this application only. The computer speaks to the provider directly: nothing goes through the API of Legarec, and
//! nothing but the accounts is kept, by the vault of the system. Closed with the session.
use crate::{
    commands::{Saved, store},
    state::{App, lock},
    vault,
};
use legarec_core::files::safe_name;
use legarec_mail::{Account, Inbox, Mailbox, Message, Outgoing, Secure, Trouble, check, open, send};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, WebviewWindow};

/// Whose mailbox is open, which one, and the line to its server, kept between two questions.
pub struct Line {
    owner: String,
    address: String,
    inbox: Inbox<Secure>,
}

/// What the screens know of the account: never its password.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    address: String,
    name: String,
    imap: String,
    smtp: String,
    #[serde(flatten)]
    signature: Signature,
}

/// What a person signs the messages of a mailbox with, set beside its account in the vault, under a name of its own: the
/// one of Windows takes 1 280 characters a name.
#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Signature {
    signature: String,
    /// In the answers too, above the message answered.
    sign_replies: bool,
}

/// `SIGNATURE` of the screens.
const SIGNATURE: usize = 800;

impl Signature {
    fn name(entry: &str) -> String {
        format!("{entry}:signature")
    }
    fn of(entry: &str) -> Self {
        vault::text(&Self::name(entry)).and_then(|kept| serde_json::from_str(&kept).ok()).unwrap_or_default()
    }
    fn is_valid(&self) -> bool {
        self.signature.encode_utf16().count() <= SIGNATURE && !self.signature.contains(|letter: char| letter.is_control() && letter != '\n')
    }
    fn keep(&self, entry: &str) -> bool {
        let text = if self.signature.is_empty() { None } else { serde_json::to_string(self).ok() };
        vault::keep(&Self::name(entry), text.as_deref())
    }
}

/// The settings of a mailbox, as the screen gives them: no password, the one kept stays.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    name: String,
    imap: String,
    smtp: String,
    password: Option<String>,
    #[serde(flatten)]
    signature: Signature,
}

/// How many mailboxes one person may add (`MOST` of the screens): the vault takes a short text under each name, not a list.
const MOST: usize = 8;

/// Each colleague has their own, on a computer they share: filed under who is signed in.
fn entries(owner: &str) -> Vec<String> {
    let plain = !owner.is_empty() && owner.len() <= 64 && owner.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-');
    if plain { (1..=MOST).map(|place| format!("courrier:{owner}:{place}")).collect() } else { Vec::new() }
}

fn accounts(owner: &str) -> impl Iterator<Item = (String, Account)> {
    entries(owner).into_iter().filter_map(|entry| {
        let account = serde_json::from_str(&vault::text(&entry)?).ok()?;
        Some((entry, account))
    })
}

fn account(owner: &str, address: &str) -> Result<Account, Trouble> {
    accounts(owner).map(|(_, account)| account).find(|account| account.address == address).ok_or(Trouble::Invalid)
}

/// The line to a mailbox, taken from those kept.
fn taken(app: &AppHandle, owner: &str, address: &str) -> Option<Line> {
    let state = app.state::<App>();
    let mut lines = lock(&state.mail);
    let at = lines.iter().position(|line| line.owner == owner && line.address == address)?;
    Some(lines.swap_remove(at))
}

fn hang_up(lines: Vec<Line>) {
    if !lines.is_empty() {
        std::thread::spawn(move || lines.into_iter().for_each(|line| line.inbox.close()));
    }
}

/// Off the thread of the windows: a server may take its time. Refused once the session is closed or locked.
async fn away<T: Send + 'static>(app: &AppHandle, work: impl FnOnce(&AppHandle) -> Result<T, Trouble> + Send + 'static) -> Result<T, Trouble> {
    let app = app.clone();
    let done = tauri::async_runtime::spawn_blocking(move || {
        let signed_in = || lock(&app.state::<App>().session).open;
        if !signed_in() {
            return Err(Trouble::Refused);
        }
        let done = work(&app);
        // Closed while the server answered: the line must not stay behind.
        if signed_in() { done } else { Err(close(&app)) }
    });
    done.await.unwrap_or(Err(Trouble::Failed))
}

pub fn close(app: &AppHandle) -> Trouble {
    hang_up(std::mem::take(&mut *lock(&app.state::<App>().mail)));
    Trouble::Refused
}

/// Asks the open line, else a new one: a server closes what stays silent for a few minutes.
fn ask<T>(app: &AppHandle, owner: &str, address: &str, question: impl Fn(&mut Inbox<Secure>) -> Result<T, Trouble>) -> Result<T, Trouble> {
    // Taken for the time of the question: signing out never waits for a server.
    let kept = taken(app, owner, address).and_then(|mut line| line.inbox.answers().then_some(line));
    let mut current = match kept {
        Some(line) => line,
        None => Line { owner: owner.to_owned(), address: address.to_owned(), inbox: open(&account(owner, address)?)? },
    };
    let answer = question(&mut current.inbox);
    if !matches!(answer, Err(Trouble::Unreachable)) {
        // Two questions at once each had their line: one is enough.
        hang_up(taken(app, owner, address).into_iter().collect());
        lock(&app.state::<App>().mail).push(current);
    }
    answer
}

#[tauri::command]
pub async fn mail_accounts(owner: String) -> Vec<Shown> {
    let shown = |(entry, Account { address, name, imap, smtp, .. }): (String, Account)| Shown { address, name, imap, smtp, signature: Signature::of(&entry) };
    accounts(&owner).map(shown).collect()
}

/// Both servers are tried before anything is kept. An address already there takes the new password.
#[tauri::command]
pub async fn mail_add(app: AppHandle, owner: String, account: Account) -> Result<(), Trouble> {
    away(&app, move |app| {
        let same = accounts(&owner).find(|(_, known)| known.address == account.address).map(|(entry, _)| entry);
        let entry = same.or_else(|| entries(&owner).into_iter().find(|entry| vault::text(entry).is_none())).ok_or(Trouble::Invalid)?;
        let inbox = open(&account)?;
        check(&account)?;
        let text = serde_json::to_string(&account).map_err(|_| Trouble::Failed)?;
        if !vault::keep(&entry, Some(&text)) {
            return Err(Trouble::Failed);
        }
        hang_up(taken(app, &owner, &account.address).into_iter().collect());
        lock(&app.state::<App>().mail).push(Line { owner, address: account.address, inbox });
        Ok(())
    })
    .await
}

/// The servers are tried again only when they or the password change: a name or a signature is kept without a network.
#[tauri::command]
pub async fn mail_change(app: AppHandle, owner: String, address: String, change: Change) -> Result<(), Trouble> {
    away(&app, move |app| {
        let (entry, known) = accounts(&owner).find(|(_, known)| known.address == address).ok_or(Trouble::Invalid)?;
        let Change { name, imap, smtp, password, signature } = change;
        let moved = password.is_some() || imap != known.imap || smtp != known.smtp;
        let account = Account { name, imap, smtp, password: password.unwrap_or_else(|| known.password.clone()), address: known.address.clone() };
        if !account.is_valid() || !signature.is_valid() {
            return Err(Trouble::Invalid);
        }
        let inbox = if moved { Some(open(&account)?) } else { None };
        if moved {
            check(&account)?;
        }
        let text = serde_json::to_string(&account).map_err(|_| Trouble::Failed)?;
        if !signature.keep(&entry) || !vault::keep(&entry, Some(&text)) {
            return Err(Trouble::Failed);
        }
        if let Some(inbox) = inbox {
            hang_up(taken(app, &owner, &address).into_iter().collect());
            lock(&app.state::<App>().mail).push(Line { owner, address, inbox });
        }
        Ok(())
    })
    .await
}

/// Forgotten here; the messages stay with the provider.
#[tauri::command]
pub async fn mail_remove(app: AppHandle, owner: String, address: String) -> bool {
    hang_up(taken(&app, &owner, &address).into_iter().collect());
    accounts(&owner)
        .find(|(_, account)| account.address == address)
        .is_some_and(|(entry, _)| vault::keep(&Signature::name(&entry), None) && vault::keep(&entry, None))
}

#[tauri::command]
pub async fn mail_page(app: AppHandle, owner: String, address: String, page: u32) -> Result<Mailbox, Trouble> {
    away(&app, move |app| ask(app, &owner, &address, |inbox| inbox.page(page))).await
}

#[tauri::command]
pub async fn mail_message(app: AppHandle, owner: String, address: String, uid: u32) -> Result<Message, Trouble> {
    away(&app, move |app| ask(app, &owner, &address, |inbox| inbox.message(uid))).await
}

/// A file of a message, written as any other of the application.
#[tauri::command]
pub async fn mail_piece(app: AppHandle, window: WebviewWindow, owner: String, address: String, uid: u32, at: usize) -> Result<Option<Saved>, Trouble> {
    let (name, content) = away(&app, move |app| ask(app, &owner, &address, |inbox| inbox.piece(uid, at))).await?;
    let saved = store(&app, &window, &safe_name(&name), &content).await.map_err(|_| Trouble::Failed)?;
    if let Some(path) = saved.as_ref().and_then(|file| lock(&app.state::<App>().files).get(file.id).cloned()) {
        came_from_outside(&path);
    }
    Ok(saved)
}

/// As a browser marks what it downloads: the system checks it, and Office opens it protected.
#[cfg(windows)]
fn came_from_outside(path: &std::path::Path) {
    let mut mark = path.as_os_str().to_owned();
    mark.push(":Zone.Identifier");
    let _ = std::fs::write(mark, "[ZoneTransfer]\r\nZoneId=3\r\n");
}

#[cfg(target_os = "macos")]
fn came_from_outside(path: &std::path::Path) {
    let _ = std::process::Command::new("/usr/bin/xattr").args(["-w", "com.apple.quarantine", "0081;00000000;Legarec;"]).arg(path).status();
}

#[cfg(not(any(windows, target_os = "macos")))]
fn came_from_outside(_: &std::path::Path) {}

/// Sent after the confirmation of the screen. Gmail files what it sends by itself; the others are given a copy.
#[tauri::command]
pub async fn mail_send(app: AppHandle, owner: String, address: String, outgoing: Outgoing) -> Result<(), Trouble> {
    away(&app, move |app| {
        let account = account(&owner, &address)?;
        let sent = send(&account, &outgoing)?;
        if !account.smtp.ends_with(".gmail.com") {
            // It has left: a copy that cannot be filed is not a refusal.
            let _ = ask(app, &owner, &address, |inbox| inbox.file_sent(&sent));
        }
        Ok(())
    })
    .await
}
