//! « Mes messageries » (26/12/2026, request of the user): the mailboxes of the person themself, beside that of the firm,
//! in this application only. The computer speaks to the provider directly: nothing goes through the API of Legarec, and
//! nothing but the accounts is kept, by the vault of the system. Closed with the session.
use crate::{
    card::{self, Card},
    commands::{Saved, store},
    notices::{self, Notice, OWN_EMAILS},
    signals,
    state::{App, lock},
    vault, windows,
};
use legarec_core::{
    files::safe_name,
    signals::{Mail, Unread},
};
use legarec_mail::{Account, Inbox, Mailbox, Message, Outgoing, Secure, Tried, Trouble, open, send, try_out};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, WebviewWindow};

/// Whose mailbox is open, which one, and the line to its server, kept between two questions.
pub struct Line {
    owner: String,
    address: String,
    inbox: Inbox<Secure>,
}

/// What is known of a mailbox while the session is open.
#[derive(Default)]
pub struct Watched {
    unread: Unread,
    /// Its password was refused: not tried again by itself, a provider blocks an account that insists.
    refused: bool,
}

/// What the screens know of the account: never its password.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    address: String,
    first_name: String,
    last_name: String,
    imap: String,
    smtp: String,
    #[serde(flatten)]
    signature: Signature,
    card: Option<Card>,
    /// As the screens show it: a text.
    logo: Option<String>,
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
    first_name: String,
    last_name: String,
    imap: String,
    smtp: String,
    password: Option<String>,
    #[serde(flatten)]
    signature: Signature,
    /// The signature with a logo and colours, whose words are those of `signature`; none, a plain one.
    card: Option<Card>,
    logo: Option<String>,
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
    let state = app.state::<App>();
    hang_up(std::mem::take(&mut *lock(&state.mail)));
    lock(&state.watched).clear();
    Trouble::Refused
}

/// Asks the open line, else a new one: a server closes what stays silent for a few minutes.
fn ask<T>(app: &AppHandle, owner: &str, address: &str, question: impl Fn(&mut Inbox<Secure>) -> Result<T, Trouble>) -> Result<T, Trouble> {
    // Taken for the time of the question: signing out never waits for a server.
    let kept = taken(app, owner, address).and_then(|mut line| line.inbox.answers().then_some(line));
    let mut current = match kept {
        Some(line) => line,
        None => {
            let inbox = open(&account(owner, address)?);
            lock(&app.state::<App>().watched).entry(address.to_owned()).or_default().refused = matches!(inbox, Err(Trouble::Refused));
            Line { owner: owner.to_owned(), address: address.to_owned(), inbox: inbox? }
        }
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
pub async fn mail_accounts(app: AppHandle, owner: String) -> Vec<Shown> {
    let shown = |(entry, account): (String, Account)| Shown {
        address: account.address,
        first_name: account.first_name,
        last_name: account.last_name,
        imap: account.imap,
        smtp: account.smtp,
        signature: Signature::of(&entry),
        card: Card::of(&entry),
        logo: card::logo_text(&app, &entry),
    };
    accounts(&owner).map(shown).collect()
}

/// The line just opened takes the place of the one before, and its messages are counted afresh.
fn hold(app: &AppHandle, owner: String, address: String, inbox: Inbox<Secure>) {
    hang_up(taken(app, &owner, &address).into_iter().collect());
    let state = app.state::<App>();
    lock(&state.watched).remove(&address);
    lock(&state.mail).push(Line { owner, address, inbox });
}

/// « Tester la connexion »: both servers, and nothing kept. Without a password, the one kept for this address.
#[tauri::command]
pub async fn mail_test(app: AppHandle, owner: String, account: Account) -> Result<Tried, Trouble> {
    away(&app, move |_| {
        let password = if account.password.is_empty() { self::account(&owner, &account.address)?.password } else { account.password.clone() };
        let (tried, inbox) = try_out(&Account { password, ..account })?;
        if let Some(inbox) = inbox {
            inbox.close();
        }
        Ok(tried)
    })
    .await
}

/// Both servers are tried before anything is kept: it is only when both take the account. An address already there takes the
/// new password.
#[tauri::command]
pub async fn mail_add(app: AppHandle, owner: String, account: Account) -> Result<Tried, Trouble> {
    away(&app, move |app| {
        let same = accounts(&owner).find(|(_, known)| known.address == account.address).map(|(entry, _)| entry);
        let entry = same.or_else(|| entries(&owner).into_iter().find(|entry| vault::text(entry).is_none())).ok_or(Trouble::Invalid)?;
        let (tried, inbox) = try_out(&account)?;
        let (Some(inbox), None) = (inbox, tried.smtp) else { return Ok(tried) };
        let text = serde_json::to_string(&account).map_err(|_| Trouble::Failed)?;
        if !vault::keep(&entry, Some(&text)) {
            return Err(Trouble::Failed);
        }
        hold(app, owner, account.address, inbox);
        Ok(tried)
    })
    .await
}

/// The servers are tried again only when they or the password change: a name or a signature is kept without a network.
#[tauri::command]
pub async fn mail_change(app: AppHandle, owner: String, address: String, change: Change) -> Result<Tried, Trouble> {
    away(&app, move |app| {
        let (entry, known) = accounts(&owner).find(|(_, known)| known.address == address).ok_or(Trouble::Invalid)?;
        let Change { first_name, last_name, imap, smtp, password, signature, card, logo } = change;
        let moved = password.is_some() || imap != known.imap || smtp != known.smtp;
        let account =
            Account { first_name, last_name, imap, smtp, password: password.unwrap_or_else(|| known.password.clone()), address: known.address.clone() };
        let picture = logo.as_deref().filter(|_| card.is_some()).map(card::picture);
        if !account.is_valid() || !signature.is_valid() || !card.as_ref().is_none_or(Card::is_valid) || picture == Some(None) {
            return Err(Trouble::Invalid);
        }
        let (tried, inbox) = if moved { try_out(&account)? } else { Default::default() };
        if tried != Tried::default() {
            return Ok(tried);
        }
        let text = serde_json::to_string(&account).map_err(|_| Trouble::Failed)?;
        let signed = signature.keep(&entry) && card::keep(&entry, card.as_ref()) && card::keep_logo(app, &entry, picture.flatten().as_deref());
        if !signed || !vault::keep(&entry, Some(&text)) {
            return Err(Trouble::Failed);
        }
        if let Some(inbox) = inbox {
            hold(app, owner, address, inbox);
        }
        Ok(tried)
    })
    .await
}

/// Forgotten here; the messages stay with the provider.
#[tauri::command]
pub async fn mail_remove(app: AppHandle, owner: String, address: String) -> bool {
    hang_up(taken(&app, &owner, &address).into_iter().collect());
    lock(&app.state::<App>().watched).remove(&address);
    accounts(&owner).find(|(_, account)| account.address == address).is_some_and(|(entry, _)| {
        let unsigned = vault::keep(&Signature::name(&entry), None) && card::keep(&entry, None) && card::keep_logo(&app, &entry, None);
        unsigned && vault::keep(&entry, None)
    })
}

#[derive(Serialize)]
pub struct Count {
    address: String,
    unread: u32,
}

/// The messages not read of each mailbox that answers, asked by the main window from time to time. Those that came are told
/// of once, by one notification for all of them.
#[tauri::command]
pub async fn mail_unread(app: AppHandle, owner: String) -> Result<Vec<Count>, Trouble> {
    let (counts, came, waiting) = away(&app, move |app| {
        let looking = windows::reads_emails(app, true);
        let state = app.state::<App>();
        let (mut counts, mut came, mut read) = (Vec::new(), false, false);
        for (_, Account { address, .. }) in accounts(&owner) {
            if !lock(&state.session).open || lock(&state.watched).get(&address).is_some_and(|known| known.refused) {
                continue;
            }
            let Ok(unread) = ask(app, &owner, &address, Inbox::unread) else { continue };
            match lock(&state.watched).entry(address.clone()).or_default().unread.count(unread, looking) {
                Mail::Came(_) => came = true,
                Mail::Read => read = true,
                Mail::Same => {}
            }
            counts.push(Count { address, unread });
        }
        let waiting: u32 = lock(&state.watched).values().map(|known| known.unread.waiting()).sum();
        Ok((counts, came, (came || read).then_some(waiting)))
    })
    .await?;
    match waiting {
        Some(count) if came => {
            // Neither who writes nor to which address: it shows over the lock screen too.
            let title = if count == 1 { "Nouveau message".into() } else { format!("{count} nouveaux messages") };
            let page = Some("/e-mails?messagerie=personnelle".into());
            let silent = signals::silent(&app);
            notices::show(&app, &Notice { title, body: "Dans « Mes messageries ».".into(), page, silent, tag: Some(OWN_EMAILS) });
        }
        Some(0) => notices::withdraw(&app, OWN_EMAILS),
        _ => {}
    }
    Ok(counts)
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
pub async fn mail_send(app: AppHandle, owner: String, address: String, mut outgoing: Outgoing) -> Result<(), Trouble> {
    away(&app, move |app| {
        let (entry, account) = accounts(&owner).find(|(_, account)| account.address == address).ok_or(Trouble::Invalid)?;
        if outgoing.shows_logo() {
            outgoing.logo = card::logo(app, &entry);
        }
        let sent = send(&account, &outgoing)?;
        if !account.smtp.ends_with(".gmail.com") {
            // It has left: a copy that cannot be filed is not a refusal.
            let _ = ask(app, &owner, &address, |inbox| inbox.file_sent(&sent));
        }
        Ok(())
    })
    .await
}
