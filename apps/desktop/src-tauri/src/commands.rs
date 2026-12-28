//! What a screen may ask of the native side. Each command checks what it is given: a screen shows texts written by others.
use crate::{
    menus,
    net::{self, Ask, Refusal},
    notices, preferences, signals,
    state::{App, lock},
    windows,
};
use legarec_core::{
    addresses::{is_external, is_phone, portal_page},
    files::{numbered, safe_name},
    letters::{Letter, is_email},
    notices::Notice,
    readings::unless_left,
    signals::{Call, Source},
    wire::{About, Goal, Saved},
};
use std::{
    fs::OpenOptions,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, Manager, WebviewWindow,
    ipc::{InvokeBody, Request, Response},
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use tokio::sync::oneshot;

/// How long a copied password may be pasted.
const FORGOTTEN: Duration = Duration::from_secs(60);

fn header(request: &Request<'_>, name: &str) -> Option<String> {
    request.headers().get(name)?.to_str().ok().map(str::to_owned)
}
fn bytes(request: &Request<'_>) -> Vec<u8> {
    match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        // The way Tauri falls back on when its own protocol is refused: an array of numbers.
        InvokeBody::Json(value) => serde_json::from_value(value.clone()).unwrap_or_default(),
    }
}

/// A request to the API. The answer: the length of its head on four bytes, its head, then its body as it came.
#[tauri::command]
pub async fn request(app: AppHandle, window: WebviewWindow, request: Request<'_>) -> Result<Response, &'static str> {
    let ask = Ask {
        method: header(&request, "x-method").unwrap_or_else(|| "GET".into()),
        path: header(&request, "x-path").ok_or("ADDRESS")?,
        kind: header(&request, "x-kind"),
        key: header(&request, "x-key"),
        background: header(&request, "x-quiet").is_some(),
        body: bytes(&request),
    };
    // A reading alone can be given up: a change always goes to its end, and its answer is read.
    let number = header(&request, "x-id").and_then(|number| number.parse::<u32>().ok()).filter(|_| ask.method == "GET");
    let answer = match number {
        Some(number) => {
            let (leave, left) = oneshot::channel();
            let own = lock(&app.state::<App>().readings).start(window.label(), number, leave);
            let answer = unless_left(net::ask(&app, ask), left).await;
            lock(&app.state::<App>().readings).end(window.label(), number, own);
            answer.ok_or("LEFT")?
        }
        None => net::ask(&app, ask).await,
    };
    let (head, body) = answer.map_err(|refusal| match refusal {
        Refusal::Address => "ADDRESS",
        Refusal::Network => "NETWORK",
    })?;
    let head = serde_json::to_vec(&head).map_err(|_| "NETWORK")?;
    let mut answer = Vec::with_capacity(4 + head.len() + body.len());
    answer.extend(u32::try_from(head.len()).map_err(|_| "NETWORK")?.to_le_bytes());
    answer.extend(head);
    answer.extend(body);
    Ok(Response::new(answer))
}

/// A screen no longer waits for a reading (28/12/2026): a page left before its answer, a search typed further.
#[tauri::command]
pub fn leave(app: AppHandle, window: WebviewWindow, number: u32) {
    let asked = lock(&app.state::<App>().readings).leave(window.label(), number);
    if let Some(leave) = asked {
        let _ = leave.send(());
    }
}

#[tauri::command]
pub fn about(app: AppHandle) -> About {
    About {
        version: app.package_info().version.to_string(),
        mac: cfg!(target_os = "macos"),
        preferences: preferences::shown(&app),
        identifier: lock(&app.state::<App>().preferences).identifier.clone(),
        signed_in: lock(&app.state::<App>().session).jar.header(crate::state::now()).is_some(),
    }
}

/// The first screen of this window is drawn.
#[tauri::command]
pub fn ready(window: WebviewWindow) {
    windows::ready(&window);
}

/// Where the button « Agrandir » is drawn, in pixels of the screen: Windows 11 offers its arrangements of windows there.
#[tauri::command]
pub fn place_maximize(window: WebviewWindow, place: [i32; 4]) {
    #[cfg(windows)]
    crate::snap::place(&window, place);
    #[cfg(not(windows))]
    let _ = (window, place);
}

/// The colour of the page, seen for an instant while a window grows: that of the theme, never white.
#[tauri::command]
pub fn paint(window: WebviewWindow, red: u8, green: u8, blue: u8) {
    if !matches!(window.label(), windows::SEARCH | windows::CALL) {
        let _ = window.set_background_color(Some(tauri::webview::Color(red, green, blue, 255)));
    }
}

/// The theme chosen in the profile, for what the system draws: the menus, the file windows. « Système »: that of the system.
#[tauri::command]
pub fn theme(app: AppHandle, choice: String) {
    app.set_theme(match choice.as_str() {
        "light" => Some(tauri::Theme::Light),
        "dark" => Some(tauri::Theme::Dark),
        _ => None,
    });
}

/// « Rester connecté »: the « Identifiant » to propose at the next sign-in, never the password; none forgets it.
#[tauri::command]
pub fn keep_identifier(app: AppHandle, identifier: Option<String>) {
    preferences::keep_identifier(&app, identifier);
}

/// Writes a file of the API in « Téléchargements », never over another one, or where the person says; none when they give up.
#[tauri::command]
pub async fn save_file(app: AppHandle, window: WebviewWindow, request: Request<'_>) -> Result<Option<Saved>, &'static str> {
    let name = safe_name(&decoded(&header(&request, "x-name").unwrap_or_default()));
    let content = bytes(&request);
    store(&app, &window, &name, &content).await
}

/// Writes a file where the person wants it, and remembers it for « Ouvrir ».
pub async fn store(app: &AppHandle, window: &WebviewWindow, name: &str, content: &[u8]) -> Result<Option<Saved>, &'static str> {
    let folder = app.path().download_dir().map_err(|_| "FOLDER")?;
    let ask = lock(&app.state::<App>().preferences).ask_where;
    let path = if ask {
        let (answer, chosen) = tokio::sync::oneshot::channel();
        let mut dialog = app.dialog().file().set_parent(window).set_title("Enregistrer sous").set_directory(&folder).set_file_name(name);
        if let Some((_, extension)) = name.rsplit_once('.') {
            dialog = dialog.add_filter(extension.to_uppercase(), &[extension]);
        }
        dialog.save_file(move |path| drop(answer.send(path)));
        let Some(path) = chosen.await.ok().flatten().and_then(|path| path.into_path().ok()) else { return Ok(None) };
        // The system has asked before writing over another file.
        std::fs::write(&path, content).map_err(|_| "DISK")?;
        path
    } else {
        write_beside(&folder, name, content)?
    };
    let downloads = path.parent() == Some(folder.as_path());
    let state = app.state::<App>();
    let mut files = lock(&state.files);
    files.push(path);
    Ok(Some(Saved { id: files.len() - 1, downloads }))
}

fn write_beside(folder: &Path, name: &str, content: &[u8]) -> Result<PathBuf, &'static str> {
    for number in 0..1000 {
        let path = folder.join(numbered(name, number));
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => return file.write_all(content).map(|()| path).map_err(|_| "DISK"),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(_) => break,
        }
    }
    Err("DISK")
}

/// A header holds only ASCII: the name comes as `encodeURIComponent` writes it.
fn decoded(text: &str) -> String {
    let source = text.as_bytes();
    let mut out = Vec::with_capacity(source.len());
    let mut at = 0;
    while at < source.len() {
        let pair = (source[at] == b'%').then(|| text.get(at + 1..at + 3).and_then(|pair| u8::from_str_radix(pair, 16).ok())).flatten();
        out.push(pair.unwrap_or(source[at]));
        at += if pair.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Opens a file written since the start, and no other.
#[tauri::command]
pub fn open_file(app: AppHandle, id: usize) {
    let path = lock(&app.state::<App>().files).get(id).cloned();
    if let Some(path) = path.and_then(|path| path.to_str().map(str::to_owned)) {
        let _ = app.opener().open_path(path, None::<&str>);
    }
}

/// The same file, chosen in its folder: the Explorer, the Finder.
#[tauri::command]
pub async fn show_file(app: AppHandle, id: usize) {
    let path = lock(&app.state::<App>().files).get(id).cloned();
    if let Some(path) = path {
        let _ = app.opener().reveal_item_in_dir(path);
    }
}

/// The print window of the system, for the pages the screen has made ready.
#[tauri::command]
pub fn print_page(window: WebviewWindow) -> Result<(), &'static str> {
    window.print().map_err(|_| "FAILED")
}

pub fn open_outside(app: &AppHandle, url: &str) {
    if let Some(page) = portal_page(url) {
        windows::go(app, page);
    } else if is_external(url) {
        let _ = app.opener().open_url(url, None::<&str>);
    }
}
#[tauri::command]
pub fn open_external(app: AppHandle, url: String) {
    open_outside(&app, &url);
}

#[tauri::command]
pub fn notify(app: AppHandle, title: String, body: String) -> bool {
    let id = title.clone();
    notices::say(&app, Notice { id, title, body, ..Notice::default() })
}

#[tauri::command]
pub fn open_case(app: AppHandle, key: String) {
    // Built from another thread: on Windows, a window built inside a command would wait for itself.
    tauri::async_runtime::spawn(async move { windows::open_case(&app, &key) });
}

/// Opens a page in the main window, and leaves the small one that asked for it.
#[tauri::command]
pub fn open_page(app: AppHandle, window: WebviewWindow, page: String) {
    if window.label() == windows::SEARCH {
        let _ = window.hide();
    }
    windows::go(&app, &page);
}

/// The page asked for, once.
#[tauri::command]
pub fn take_page(app: AppHandle) -> Option<Goal> {
    lock(&app.state::<App>().page).take()
}

#[tauri::command]
pub fn dismiss(window: WebviewWindow) {
    if window.label() == windows::SEARCH {
        let _ = window.hide();
    }
}

/// « Écrire à … » of the quick search: the form opens in the main window, with the address.
#[tauri::command]
pub fn write_to(app: AppHandle, address: String) {
    if is_email(&address) {
        windows::write(&app, Letter { to: address, ..Letter::default() });
    }
}

/// Copied, never listed by the clipboard history of the system nor sent to its other devices, and gone after a minute unless
/// something else was copied since: a password, a key.
#[tauri::command]
pub fn copy_secret(value: String) -> bool {
    if value.is_empty() || value.len() > 4096 || !secret(value.clone()) {
        return false;
    }
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FORGOTTEN).await;
        if let Ok(mut clipboard) = arboard::Clipboard::new()
            && clipboard.get_text().is_ok_and(|now| now == value)
        {
            let _ = clipboard.clear();
        }
    });
    true
}

fn secret(value: String) -> bool {
    #[cfg(target_os = "macos")]
    use arboard::SetExtApple;
    #[cfg(windows)]
    use arboard::SetExtWindows;
    let Ok(mut clipboard) = arboard::Clipboard::new() else { return false };
    let set = clipboard.set();
    #[cfg(windows)]
    let set = set.exclude_from_monitoring();
    #[cfg(target_os = "macos")]
    let set = set.exclude_from_history();
    set.text(value).is_ok()
}

/// The quick search, for a number that no case has.
#[tauri::command]
pub fn search(app: AppHandle) {
    windows::toggle_search(&app);
}

#[tauri::command]
pub fn fit(window: WebviewWindow, height: f64) {
    windows::fit(&window, height);
}

/// Says something to the other windows of the application: the session closed, someone still there (BroadcastChannel).
#[tauri::command]
pub fn tell(app: AppHandle, window: WebviewWindow, channel: String) {
    let _ = app.emit("channel", (window.label(), channel));
}

#[tauri::command]
pub fn current_call(app: AppHandle) -> Option<Call> {
    lock(&app.state::<App>().signals).call.clone()
}

/// « Décrocher » keeps the window until the result of the call; « Refuser » closes it. A call told by the extension is answered
/// in 3CX: the API only notes it on its case.
#[tauri::command]
pub async fn take_call(app: AppHandle, answered: bool) -> Result<(), &'static str> {
    let call = {
        let state = app.state::<App>();
        let mut signals = lock(&state.signals);
        signals.answered = answered;
        signals.call.clone()
    };
    if !answered {
        signals::over(&app);
    }
    let told = call.filter(|call| call.source != Source::Pbx);
    let body = match told {
        Some(call) if answered && !call.case_id.is_empty() => serde_json::json!({ "answered": true, "caseId": call.case_id }),
        Some(_) => return Ok(()),
        None => serde_json::json!({ "answered": answered }),
    };
    let body = body.to_string().into_bytes();
    let ask = Ask { method: "PUT".into(), path: "/calls/incoming".into(), kind: Some("application/json".into()), body, ..Ask::default() };
    match net::ask(&app, ask).await {
        Ok((head, _)) if head.status < 400 => Ok(()),
        _ => Err("FAILED"),
    }
}
#[tauri::command]
pub fn end_call(app: AppHandle) {
    signals::over(&app);
}

/// Gives a number to the telephone of this computer. From a case, the window of the call follows it.
#[tauri::command]
pub fn dial(app: AppHandle, phone: String, call: Option<Call>) {
    if !is_phone(&phone) {
        return;
    }
    let _ = app.opener().open_url(format!("tel:{phone}"), None::<&str>);
    if let Some(call) = call {
        signals::placed(&app, call);
    }
}

/// When this computer locks Legarec: after so many minutes without activity, and with the computer itself; with the numbers of
/// the day or not.
#[tauri::command]
pub fn lock_after(app: AppHandle, minutes: u8, with_computer: bool, figures: bool) {
    preferences::lock_after(&app, minutes, with_computer, figures);
}

/// What waits, for the lock screen.
#[tauri::command]
pub fn locked_day(app: AppHandle) -> Option<legarec_core::signals::Day> {
    let state = app.state::<App>();
    let wanted = lock(&state.preferences).lock_figures;
    let day = lock(&state.signals).day;
    day.filter(|_| wanted)
}

/// The widget: open or not, in front of the other windows or not, with its amounts or not.
#[tauri::command]
pub fn widget(app: AppHandle, shown: bool, on_top: bool, amounts: bool) {
    preferences::widget(&app, shown, on_top, amounts);
}

/// The menu of a right click, that of the system: on a text, in a field, or on a case.
#[tauri::command]
pub fn context_menu(window: WebviewWindow, kind: String, key: Option<String>) {
    let _ = menus::context(&window, &kind, key.as_deref());
}

/// The menu of what a screen shows, that of the system: the line chosen, or nothing.
#[tauri::command]
pub async fn choose(app: AppHandle, window: WebviewWindow, entries: Vec<menus::Entry>) -> Option<String> {
    let (answer, chosen) = tokio::sync::oneshot::channel();
    *lock(&app.state::<App>().menu) = Some(answer);
    menus::choice(&window, &entries).ok()?;
    chosen.await.ok()
}
