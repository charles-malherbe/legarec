//! What goes on while nobody looks: a ringing call, a payment received, the reminders of the day. Asked as the portal asks
//! it, marked as such: it keeps no session open.
use crate::{
    net::{self, Ask},
    notices::{self, Notice},
    state::{App, lock},
    windows,
};
use legarec_core::signals::{Call, Incoming, News, Shell, badge};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, image::Image};

/// As the portal does while it is in front (IncomingCall.tsx, Shell.tsx).
const CALLS_EVERY: Duration = Duration::from_secs(5);
const SHELL_EVERY: Duration = Duration::from_secs(60);

pub fn watch(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut clock = tokio::time::interval(CALLS_EVERY);
        // After a sleep of the computer, one reading, not one for each minute missed.
        clock.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            clock.tick().await;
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
    let quiet = lock(&state.preferences).do_not_disturb;
    let before = {
        let mut signals = lock(&state.signals);
        if signals.answered || signals.call == call {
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
                let page = Some(format!("/debiteurs/{}", missed.case_id));
                notices::show(app, &Notice { title: "Appel manqué".into(), body: format!("{} · {}", missed.name, missed.creditor), page, silent: true });
            }
        }
    }
}

pub fn shell(app: &AppHandle, body: &[u8]) {
    let Ok(shell) = serde_json::from_slice::<Shell>(body) else { return };
    let state = app.state::<App>();
    let news = {
        let mut signals = lock(&state.signals);
        signals.read_at = Some(Instant::now());
        signals.seen.fresh(&shell.notifications)
    };
    count(app, shell.counts.reminders_today.unwrap_or_default());
    // Kept in the notification centre without a word while not to be disturbed.
    let silent = lock(&state.preferences).do_not_disturb;
    match news {
        None => {}
        Some(News::Each(fresh)) => {
            for item in fresh {
                notices::show(app, &Notice { title: item.text, body: item.meta, page: Some(item.href), silent });
            }
        }
        Some(News::Many(count)) => {
            let body = "Ouvrez Legarec pour les lire.".into();
            notices::show(app, &Notice { title: format!("{count} nouvelles notifications"), body, page: Some("/notifications".into()), silent });
        }
    }
}

/// Nobody is signed in any more, or the screen is locked: nothing of a debtor stays above the other windows.
pub fn close(app: &AppHandle) {
    let state = app.state::<App>();
    {
        let mut session = lock(&state.session);
        session.open = false;
        session.no_calls = false;
        let mut signals = lock(&state.signals);
        signals.seen.forget();
        signals.read_at = None;
        signals.call = None;
        signals.answered = false;
    }
    count(app, 0);
    let _ = app.emit("call", None::<Call>);
    notices::clear(app);
    for label in [windows::CALL, windows::SEARCH] {
        windows::hide(app, label);
    }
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
