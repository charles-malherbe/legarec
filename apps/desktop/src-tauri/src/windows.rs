//! The windows: the portal, a case in its own window, two small ones above the others (search, call), and the widget.
use crate::{
    commands, notices, preferences, signals,
    state::{App, lock},
};
use legarec_core::{
    addresses::{Link, is_case_key, is_page, link},
    letters::Letter,
    notices::Notice,
    signals::Source,
    wire::Goal,
};
use std::{
    sync::{
        Arc,
        atomic::{AtomicU32, Ordering},
    },
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Url, UserAttentionType, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    webview::{NewWindowResponse, PageLoadEvent},
};

pub const MAIN: &str = "main";
pub const SEARCH: &str = "recherche";
pub const CALL: &str = "appel";
pub const WIDGET: &str = "widget";
const CASE: &str = "dossier-";
/// Between a small window and the edge of the screen.
const MARGIN: f64 = 16.0;
const LATE: Duration = Duration::from_secs(5);
/// The system has done moving a window.
const STILL: Duration = Duration::from_millis(150);

type Builder<'a> = WebviewWindowBuilder<'a, tauri::Wry, AppHandle>;

/// The screens are those of the application: a link to anywhere else goes to the browser, the phone or the mail.
fn is_ours(url: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost") || matches!(url.as_str(), "about:blank" | "about:srcdoc") || url.scheme() == "blob"
}

fn window<'a>(app: &'a AppHandle, label: &str, page: &str) -> Builder<'a> {
    let (inside, outside) = (app.clone(), app.clone());
    WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into()))
        .title("Legarec")
        .visible(false)
        // No reload, search nor print of a browser: the screens have their own keys. Ctrl + C and the like stay.
        .browser_accelerator_keys(false)
        // Edge would keep the names typed in a form, and offer them again.
        .general_autofill_enabled(false)
        // « Débiteurs · Legarec »: the name of the page in the taskbar, in Alt + Tab and in Mission Control.
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&title);
        })
        .disable_drag_drop_handler()
        .on_navigation(move |url| {
            let ours = is_ours(url);
            if !ours {
                commands::open_outside(&inside, url.as_str());
            }
            ours
        })
        .on_new_window(move |url, _| {
            if is_ours(&url) {
                match url.path().strip_prefix("/debiteurs/") {
                    Some(key) if is_case_key(key) => open_case(&outside, key),
                    _ => go(&outside, url.path()),
                }
            } else {
                commands::open_outside(&outside, url.as_str());
            }
            NewWindowResponse::Deny
        })
}

/// The title bar is drawn by the screens; macOS keeps its three buttons over it, Windows gives its own to the page.
fn framed(builder: Builder<'_>) -> Builder<'_> {
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(16.0, 22.0))
        .allow_link_preview(false);
    #[cfg(not(target_os = "macos"))]
    let builder = builder.decorations(false).shadow(true);
    builder
}

fn floating(builder: Builder<'_>, width: f64, height: f64) -> Builder<'_> {
    builder
        .inner_size(width, height)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
}

/// Only the main window at first: each window is an engine of its own, and the start waits for none of the others.
pub fn build(app: &AppHandle, discreet: bool) -> tauri::Result<()> {
    // Started with the computer, it waits in the notification area.
    app.state::<App>().main_awaited.store(!discreet, Ordering::Relaxed);
    let main = framed(window(app, MAIN, "/"))
        .inner_size(1280.0, 800.0)
        .center()
        .maximized(true)
        // On Windows it stays resizable for the system, or its frame would go over the taskbar: `whole` brings it back.
        .resizable(!cfg!(target_os = "macos"))
        .on_page_load(|window, load| {
            if load.event() != PageLoadEvent::Finished {
                return;
            }
            // Should its first screen never come, a window that says nothing is still better than none.
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(LATE).await;
                ready(&window);
            });
        })
        .build()?;
    let app = app.clone();
    let (window, moves) = (main.clone(), Arc::new(AtomicU32::new(0)));
    main.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            hide(&app, MAIN);
            still_active(&app);
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
            let (window, moves) = (window.clone(), Arc::clone(&moves));
            let this = moves.fetch_add(1, Ordering::Relaxed).wrapping_add(1);
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(STILL).await;
                if moves.load(Ordering::Relaxed) == this {
                    whole(&window);
                }
            });
        }
        _ => {}
    });
    Ok(())
}

/// The main window has one size, all of the screen it is on but the taskbar or the Dock (26/12/2026, request of the user).
/// The keys of the system can still restore it, move it or put it aside: it comes back. It is reduced and closed as before.
fn whole(window: &WebviewWindow) {
    if window.is_minimized().unwrap_or(true) || window.is_fullscreen().unwrap_or(true) {
        return;
    }
    #[cfg(not(target_os = "macos"))]
    if !window.is_maximized().unwrap_or(true) {
        let _ = window.maximize();
    }
    // The zoom of macOS goes back and forth: the place is given instead.
    #[cfg(target_os = "macos")]
    {
        let Some(monitor) = window.current_monitor().ok().flatten().or_else(|| window.primary_monitor().ok().flatten()) else { return };
        let (Ok(at), Ok(size)) = (window.outer_position(), window.outer_size()) else { return };
        let area = monitor.work_area();
        let far =
            [at.x.abs_diff(area.position.x), at.y.abs_diff(area.position.y), size.width.abs_diff(area.size.width), size.height.abs_diff(area.size.height)];
        if far.into_iter().any(|gap| gap > 2) {
            let _ = window.set_size(area.size);
            let _ = window.set_position(area.position);
        }
    }
}

fn build_search(app: &AppHandle) {
    let Ok(search) = floating(window(app, SEARCH, "/"), 620.0, 440.0).center().build() else { return };
    let app = app.clone();
    search.on_window_event(move |event| {
        if matches!(event, WindowEvent::Focused(false)) {
            hide(&app, SEARCH);
        }
    });
}

/// The first screen of a window is drawn: it is shown now, never white first. A page read again changes nothing.
pub fn ready(window: &WebviewWindow) {
    let app = window.app_handle();
    let state = app.state::<App>();
    match window.label() {
        MAIN => {
            if state.main_awaited.swap(false, Ordering::Relaxed) {
                bring(window);
            }
            // The quick search answers at once: made ready once the main window no longer needs the computer.
            if app.get_webview_window(SEARCH).is_none() {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(LATE).await;
                    if app.get_webview_window(SEARCH).is_none() {
                        build_search(&app);
                    }
                });
            }
        }
        SEARCH => {
            if state.search_awaited.swap(false, Ordering::Relaxed) && lock(&state.session).open {
                bring(window);
            }
        }
        CALL => {
            if lock(&state.signals).call.is_some() {
                ring(window);
            }
        }
        // It takes the keyboard from nobody.
        WIDGET => {
            let _ = window.show();
        }
        _ => {
            if !window.is_visible().unwrap_or(false) {
                bring(window);
            }
        }
    }
}

pub fn hide(app: &AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.hide();
    }
}

fn bring(window: &WebviewWindow) {
    let _ = window.unminimize();
    if window.label() == MAIN {
        whole(window);
    }
    let _ = window.show();
    let _ = window.set_focus();
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        bring(&window);
    }
}

/// The main window has the keyboard: what comes is said in it.
pub fn in_front(app: &AppHandle) -> bool {
    app.get_webview_window(MAIN).is_some_and(|main| main.is_focused().unwrap_or_default())
}

/// Whether somebody looks at the e-mails now, `own`: at those of their personal mailboxes. What comes is seen there.
pub fn reads_emails(app: &AppHandle, own: bool) -> bool {
    let Some(main) = app.get_webview_window(MAIN).filter(|main| main.is_focused().unwrap_or_default()) else { return false };
    main.url().is_ok_and(|url| url.path() == "/e-mails" && url.query().is_some_and(|asked| asked.contains("messagerie=personnelle")) == own)
}

/// Opens a page of the portal in the main window, which takes it at once, or as soon as somebody is signed in.
pub fn go(app: &AppHandle, page: &str) {
    if is_page(page) {
        reach(app, Goal { page: page.to_owned(), letter: None });
    }
}

fn reach(app: &AppHandle, goal: Goal) {
    *lock(&app.state::<App>().page) = Some(goal);
    show_main(app);
    let _ = app.emit_to(MAIN, "go", ());
}

/// Opens the form of a message. It leaves only by the button of the form, and its confirmation.
pub fn write(app: &AppHandle, letter: Letter) {
    reach(app, Goal { page: "/e-mails".into(), letter: Some(letter) });
}

/// A `legarec://` link, from another application, the taskbar or the Dock.
pub fn follow(app: &AppHandle, url: &str) {
    match link(url) {
        Some(Link::Page(page)) => go(app, &page),
        Some(Link::Search) => toggle_search(app),
        Some(Link::Letter(letter)) => write(app, letter),
        // Nothing moves but the window of the call: whoever is on the phone keeps the screen they had.
        Some(Link::Call(number)) => {
            if let Some(number) = number {
                let app = app.clone();
                tauri::async_runtime::spawn(async move { signals::told(&app, &number).await });
            }
        }
        None => show_main(app),
    }
}

/// A case in its own window: one for each case, brought back when it is already open.
pub fn open_case(app: &AppHandle, key: &str) {
    if !is_case_key(key) {
        return;
    }
    let label = format!("{CASE}{key}");
    if let Some(window) = app.get_webview_window(&label) {
        return bring(&window);
    }
    let open = app.webview_windows().keys().filter(|label| label.starts_with(CASE)).count();
    // Each one beside the last, so that none hides another.
    let shift = 28.0 * f64::from(u8::try_from(open % 8).unwrap_or_default());
    let mut builder = framed(window(app, &label, &format!("/debiteurs/{key}"))).inner_size(1080.0, 760.0).min_inner_size(800.0, 560.0);
    let origin = app.get_webview_window(MAIN).and_then(|main| Some(main.outer_position().ok()?.to_logical::<f64>(main.scale_factor().ok()?)));
    builder = match origin {
        Some(at) => builder.position(at.x + 60.0 + shift, at.y + 50.0 + shift),
        None => builder.center(),
    };
    let _ = builder.build();
}

pub fn close_cases(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with(CASE) {
            let _ = window.destroy();
        }
    }
}

pub fn toggle_search(app: &AppHandle) {
    let search = app.get_webview_window(SEARCH);
    if search.as_ref().is_some_and(|window| window.is_visible().unwrap_or(false)) {
        return hide(app, SEARCH);
    }
    // Nobody is signed in, or the screen is locked: the main window says so.
    if !lock(&app.state::<App>().session).open {
        return show_main(app);
    }
    let Some(window) = search else {
        app.state::<App>().search_awaited.store(true, Ordering::Relaxed);
        let app = app.clone();
        // From another thread: on Windows, a window built on the one of the events would wait for itself.
        tauri::async_runtime::spawn(async move { build_search(&app) });
        return;
    };
    let _ = window.center();
    let _ = app.emit_to(SEARCH, "shown", ());
    bring(&window);
}

/// At the bottom right of the screen, above the taskbar; at the top when 3CX is on this computer, whose own window, with its
/// button to answer, comes at the bottom.
fn corner(window: &WebviewWindow) {
    let Ok(Some(monitor)) = window.primary_monitor() else { return };
    let Ok(size) = window.outer_size() else { return };
    let area = monitor.work_area();
    #[allow(clippy::cast_possible_truncation)]
    let margin = (MARGIN * monitor.scale_factor()) as i32;
    let right = |start: i32, whole: u32, own: u32| start + i32::try_from(whole).unwrap_or(0) - i32::try_from(own).unwrap_or(0) - margin;
    let top = lock(&window.state::<App>().signals).call.as_ref().is_some_and(|call| call.source != Source::Pbx);
    let y = if top { area.position.y + margin } else { right(area.position.y, area.size.height, size.height) };
    let _ = window.set_position(PhysicalPosition::new(right(area.position.x, area.size.width, size.width), y));
}

fn ring(window: &WebviewWindow) {
    corner(window);
    let _ = window.show();
}

/// Made at the first call: most of the extensions never ring here.
pub fn show_call(app: &AppHandle) {
    if let Some(main) = app.get_webview_window(MAIN) {
        // The taskbar, or the Dock, calls too.
        let _ = main.request_user_attention(Some(UserAttentionType::Informational));
    }
    if let Some(window) = app.get_webview_window(CALL) {
        return ring(&window);
    }
    // It does not take the keyboard from what is being typed elsewhere.
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = floating(window(&app, CALL, "/"), 380.0, 340.0).focused(false).build();
    });
}

/// A small window takes the height of what it says: nothing invisible stays over the desktop.
pub fn fit(window: &WebviewWindow, height: f64) {
    if matches!(window.label(), CALL | SEARCH | WIDGET) && height.is_finite() {
        let width = window.inner_size().ok().zip(window.scale_factor().ok()).map_or(380.0, |(size, scale)| size.to_logical::<f64>(scale).width);
        let _ = window.set_size(LogicalSize::new(width, height.clamp(60.0, 700.0)));
        match window.label() {
            CALL => corner(window),
            WIDGET => {
                let moved = lock(&window.state::<App>().preferences).widget_at.is_some();
                place(window, window.outer_position().ok().filter(|_| moved).map(|at| (at.x, at.y)));
            }
            _ => {}
        }
    }
}

/// Asked for on this computer, and somebody is signed in: the figures are theirs.
fn wants_widget(app: &AppHandle) -> bool {
    let state = app.state::<App>();
    let wanted = lock(&state.preferences).widget;
    wanted && lock(&state.session).open
}

/// The widget follows the session and the choices of this computer: opened, put in front or not, or closed.
pub fn widget(app: &AppHandle) {
    if !wants_widget(app) {
        return close_widget(app);
    }
    if let Some(window) = app.get_webview_window(WIDGET) {
        let _ = window.set_always_on_top(lock(&app.state::<App>().preferences).widget_on_top);
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let (on_top, at) = {
            let state = app.state::<App>();
            let preferences = lock(&state.preferences);
            (preferences.widget_on_top, preferences.widget_at)
        };
        let Ok(window) = floating(window(&app, WIDGET, "/"), 360.0, 440.0).always_on_top(on_top).focused(false).build() else { return };
        place(&window, at);
        window.on_window_event({
            let app = app.clone();
            move |event| {
                // Moved with the mouse, it is left by a click elsewhere.
                if matches!(event, WindowEvent::Focused(false)) {
                    remember_widget(&app);
                }
            }
        });
        // Signed out while it was being made.
        if !wants_widget(&app) {
            close_widget(&app);
        }
    });
}

/// Destroyed, not hidden: none of its figures stays in memory once the session is closed or locked.
pub fn close_widget(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(WIDGET) {
        remember_widget(app);
        let _ = window.destroy();
    }
}

pub fn remember_widget(app: &AppHandle) {
    if let Some(at) = app.get_webview_window(WIDGET).and_then(|window| window.outer_position().ok()) {
        preferences::widget_at(app, (at.x, at.y));
    }
}

/// Where it was left, or at the bottom right. Wholly on a screen that is there: the second one may have been unplugged.
fn place(window: &WebviewWindow, at: Option<(i32, i32)>) {
    let Ok(size) = window.outer_size() else { return };
    let known = at.and_then(|(x, y)| window.monitor_from_point(f64::from(x), f64::from(y)).ok().flatten());
    let at = at.filter(|_| known.is_some());
    let Some(monitor) = known.or_else(|| window.primary_monitor().ok().flatten()) else { return };
    let area = monitor.work_area();
    #[allow(clippy::cast_possible_truncation)]
    let margin = (MARGIN * monitor.scale_factor()) as i32;
    let last = |start: i32, whole: u32, own: u32| start.max(start + i32::try_from(whole).unwrap_or(0) - i32::try_from(own).unwrap_or(0));
    let (right, bottom) = (last(area.position.x, area.size.width, size.width), last(area.position.y, area.size.height, size.height));
    let (x, y) = at.unwrap_or((right - margin, bottom - margin));
    let _ = window.set_position(PhysicalPosition::new(x.clamp(area.position.x, right), y.clamp(area.position.y, bottom)));
}

/// Said once, the first time the window is closed.
fn still_active(app: &AppHandle) {
    let state = app.state::<App>();
    if std::mem::replace(&mut *lock(&state.told_still_active), true) {
        return;
    }
    let body = "Les appels et les paiements continuent de vous être signalés.".into();
    notices::say(app, Notice { id: "actif".into(), title: "Legarec reste actif".into(), body, ..Notice::default() });
}
