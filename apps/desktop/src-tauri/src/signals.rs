//! What goes on while nobody looks: a ringing call, a payment received, the reminders of the day. Asked as the portal asks
//! it, marked as such: it keeps no session open.
use crate::{
    mail,
    net::{self, Ask},
    notices::{self, EMAILS},
    preferences,
    state::{App, lock, now},
    windows,
};
use legarec_core::{
    notices::{Kind, Moment, Notice, Way},
    signals::{Call, Day, Incoming, Mail, Shell, Source, badge},
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, image::Image};

/// As the portal does while it is in front (IncomingCall.tsx); the bell more often: a payment is told of within half a minute.
const CALLS_EVERY: Duration = Duration::from_secs(5);
const SHELL_EVERY: Duration = Duration::from_secs(30);
/// 3CX says that a number rings, never that it stopped: the window closes by itself.
const RINGS_FOR: Duration = Duration::from_secs(45);

pub fn watch(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut clock = tokio::time::interval(CALLS_EVERY);
        // After a sleep of the computer, one reading, not one for each minute missed.
        clock.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            clock.tick().await;
            preferences::expire(&app);
            let (open, no_calls) = {
                let state = app.state::<App>();
                let session = lock(&state.session);
                (session.open, session.no_calls)
            };
            if !open {
                continue;
            }
            if !no_calls {
                calls(&app).await;
            }
            let old = lock(&app.state::<App>().signals).read_at.is_none_or(|at| at.elapsed() >= SHELL_EVERY);
            if old {
                // Read by `net::follow`, as when a screen asks for it.
                let _ = net::ask(&app, background("/shell")).await;
            }
        }
    });
}

fn background(path: &str) -> Ask {
    Ask { method: "GET".into(), path: path.into(), background: true, ..Ask::default() }
}

async fn calls(app: &AppHandle) {
    let Ok((head, body)) = net::ask(app, background("/calls/incoming")).await else { return };
    if head.status == 403 || head.status == 404 {
        lock(&app.state::<App>().session).no_calls = true;
        return;
    }
    if let Ok(Incoming { call }) = serde_json::from_slice(&body)
        && head.status == 200
    {
        ring(app, call);
    }
}

fn ring(app: &AppHandle, call: Option<Call>) {
    let state = app.state::<App>();
    let quiet = lock(&state.preferences).quiet();
    let before = {
        let mut signals = lock(&state.signals);
        // The API of 3CX, silent without its licence, does not close a call that something else told of.
        let told = call.is_none() && signals.call.as_ref().is_some_and(|call| call.source != Source::Pbx);
        if signals.answered || told || signals.call == call {
            return;
        }
        std::mem::replace(&mut signals.call, call.clone())
    };
    match call {
        Some(call) if !quiet => {
            let _ = app.emit("call", Some(&call));
            windows::show_call(app);
        }
        Some(_) => {}
        None => {
            let _ = app.emit("call", None::<Call>);
            windows::hide(app, windows::CALL);
            // Not to be disturbed, it rang without a word: kept in the notification centre.
            if let (Some(missed), true) = (before, quiet) {
                trace(app, "Appel manqué", &missed.name, &missed);
            }
        }
    }
}

/// What came of a number told by the extension.
#[derive(Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Told {
    Case,
    Unknown,
    /// Signed out, locked, a role without calls, or an API that does not know the question yet.
    Refused,
}

/// The number that rings on the extension: 3CX starts Legarec with it (docs/application-bureau.md). Its case is asked to the
/// API, by the rights of whoever is signed in.
pub async fn told(app: &AppHandle, number: &str) -> Told {
    let state = app.state::<App>();
    if !lock(&state.session).open {
        return Told::Refused;
    }
    lock(&state.signals).told_at = Some(now());
    let _ = app.emit("told", ());
    let body = serde_json::json!({ "phone": number }).to_string().into_bytes();
    let ask = Ask { method: "POST".into(), path: "/calls/incoming".into(), kind: Some("application/json".into()), background: true, body, ..Ask::default() };
    let Ok((head, body)) = net::ask(app, ask).await else { return Told::Refused };
    let Some(Incoming { call }) = (head.status == 200).then(|| serde_json::from_slice(&body).ok()).flatten() else { return Told::Refused };
    // Signed out or locked while the API answered.
    if !lock(&state.session).open {
        return Told::Refused;
    }
    let known = call.is_some();
    let call = call.map_or_else(|| Call::unknown(number), |call| Call { source: Source::Extension, ..call });
    if known && lock(&state.preferences).quiet() {
        received(app, &call);
    } else if !lock(&state.signals).call.as_ref().is_some_and(|now| known && now.case_id == call.case_id) {
        ring(app, Some(call.clone()));
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(RINGS_FOR).await;
            let left = {
                let state = app.state::<App>();
                let signals = lock(&state.signals);
                !signals.answered && signals.call.as_ref() == Some(&call)
            };
            if left {
                over(&app);
                if known {
                    received(&app, &call);
                }
            }
        });
    }
    if known { Told::Case } else { Told::Unknown }
}

/// What is left of a call that nobody opened: by default in the notification centre, without a banner nor a sound.
fn trace(app: &AppHandle, title: &str, who: &str, call: &Call) {
    let page = Some(format!("/debiteurs/{}", call.case_id));
    let (id, body) = (format!("appel-{}", call.case_id), format!("{who} · {}", call.creditor));
    notices::say(app, Notice { id, kind: Kind::Call, title: title.into(), body, page, reads: Vec::new() });
}
fn received(app: &AppHandle, call: &Call) {
    trace(app, "Appel reçu", &call.company, call);
}

/// A call placed from a case: its window follows it until its result. Another one under way keeps its own.
pub fn placed(app: &AppHandle, call: Call) {
    let call = Call { source: Source::Placed, ..call };
    {
        let state = app.state::<App>();
        let mut signals = lock(&state.signals);
        if signals.answered {
            return;
        }
        signals.answered = true;
        signals.call = Some(call.clone());
    }
    let _ = app.emit("call", Some(call));
    windows::show_call(app);
}

/// Nothing rings any more, and no result is awaited.
pub fn over(app: &AppHandle) {
    {
        let state = app.state::<App>();
        let mut signals = lock(&state.signals);
        signals.answered = false;
        signals.call = None;
    }
    let _ = app.emit("call", None::<Call>);
    windows::hide(app, windows::CALL);
}

/// Not to be disturbed, or on the phone; and whether Legarec itself is looked at.
pub fn moment(app: &AppHandle) -> Moment {
    let state = app.state::<App>();
    let quiet = lock(&state.preferences).quiet() || lock(&state.signals).answered;
    Moment { quiet, in_front: windows::in_front(app) }
}

pub fn shell(app: &AppHandle, body: &[u8]) {
    let Ok(shell) = serde_json::from_slice::<Shell>(body) else { return };
    let looking = windows::reads_emails(app, false);
    let state = app.state::<App>();
    let emails = {
        let mut signals = lock(&state.signals);
        signals.read_at = Some(Instant::now());
        signals.day = Some(Day::new(shell.counts, now()));
        signals.unread.count(shell.counts.unread_emails.unwrap_or_default(), looking)
    };
    count(app, shell.counts.reminders_today.unwrap_or_default());
    match emails {
        Mail::Came(count) => {
            // Neither who writes nor what: the notification centre shows it over the lock screen too.
            let title = if count == 1 { "Nouvel e-mail".into() } else { format!("{count} nouveaux e-mails") };
            let (body, page) = ("Dans la messagerie du cabinet.".into(), Some("/e-mails".into()));
            notices::say(app, Notice { id: EMAILS.into(), kind: Kind::Email, title, body, page, reads: Vec::new() });
        }
        Mail::Read => notices::withdraw(app, EMAILS),
        Mail::Same => {}
    }
    notices::read(app, &shell.notifications);
}

/// Windows is locked: what waits is said over its lock screen too, in numbers alone and without a sound.
pub fn away(app: &AppHandle) {
    let state = app.state::<App>();
    let wanted = {
        let preferences = lock(&state.preferences);
        preferences.lock_figures && !preferences.quiet() && preferences.notices.way(Kind::System) != Way::Off
    };
    let said = {
        let mut signals = lock(&state.signals);
        let said = signals.day.and_then(Day::told).filter(|_| wanted && !signals.answered);
        signals.away = said.is_some();
        said
    };
    if let Some(said) = said {
        notices::over_the_lock(app, said);
    }
}
/// Unlocked: it told of an absence that is over.
pub fn back(app: &AppHandle) {
    if std::mem::take(&mut lock(&app.state::<App>().signals).away) {
        notices::back(app);
    }
}

/// Nobody is signed in any more (`ended`), or the screen is locked: nothing of a debtor stays above the other windows.
pub fn close(app: &AppHandle, ended: bool) {
    let state = app.state::<App>();
    {
        let mut session = lock(&state.session);
        session.open = false;
        session.no_calls = false;
        let mut signals = lock(&state.signals);
        signals.unread.forget();
        signals.read_at = None;
        signals.call = None;
        signals.answered = false;
        if ended {
            signals.day = None;
            signals.away = false;
        }
    }
    mail::close(app);
    count(app, 0);
    let _ = app.emit("call", None::<Call>);
    notices::clear(app);
    // Taken away with the others when the API locked late.
    let said = lock(&state.signals).away;
    if said {
        away(app);
    }
    for label in [windows::CALL, windows::SEARCH] {
        windows::hide(app, label);
    }
    windows::close_widget(app);
}

/// The reminders of the day on the icon: the Dock and the menu bar of macOS, the taskbar of Windows.
fn count(app: &AppHandle, count: u32) {
    let text = badge(count);
    if let Some(main) = app.get_webview_window(windows::MAIN) {
        #[cfg(windows)]
        let _ = main.set_overlay_icon(overlay(count));
        #[cfg(not(windows))]
        let _ = main.set_badge_label(text.clone());
    }
    if let Some(tray) = app.tray_by_id(crate::menus::TRAY) {
        let _ = tray.set_title(text.as_deref());
        let _ = tray.set_tooltip(Some(match count {
            0 => "Legarec".to_owned(),
            1 => "Legarec · 1 relance aujourd’hui".to_owned(),
            _ => format!("Legarec · {count} relances aujourd’hui"),
        }));
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
fn overlay(count: u32) -> Option<Image<'static>> {
    const ICONS: [&[u8]; 10] = [
        include_bytes!("../icons/pastille-1.png"),
        include_bytes!("../icons/pastille-2.png"),
        include_bytes!("../icons/pastille-3.png"),
        include_bytes!("../icons/pastille-4.png"),
        include_bytes!("../icons/pastille-5.png"),
        include_bytes!("../icons/pastille-6.png"),
        include_bytes!("../icons/pastille-7.png"),
        include_bytes!("../icons/pastille-8.png"),
        include_bytes!("../icons/pastille-9.png"),
        include_bytes!("../icons/pastille-plus.png"),
    ];
    let at = usize::try_from(count).ok()?.checked_sub(1)?;
    Image::from_bytes(ICONS[at.min(ICONS.len() - 1)]).ok()
}
