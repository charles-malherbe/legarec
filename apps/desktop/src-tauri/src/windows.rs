//! The windows: the portal, a case in its own window, and two small ones above the others (search, call).
use crate::{
    commands,
    notices::{self, Notice},
    state::{App, lock},
};
use legarec_core::addresses::{is_case_key, is_page};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
    webview::{NewWindowResponse, PageLoadEvent},
};

pub const MAIN: &str = "main";
pub const SEARCH: &str = "recherche";
pub const CALL: &str = "appel";
const CASE: &str = "dossier-";
/// Between a small window and the edge of the screen.
const MARGIN: f64 = 16.0;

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
    let builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true).traffic_light_position(tauri::LogicalPosition::new(16.0, 22.0));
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

pub fn build(app: &AppHandle, discreet: bool) -> tauri::Result<()> {
    let main = framed(window(app, MAIN, "/"))
        .inner_size(1280.0, 800.0)
        .min_inner_size(1040.0, 640.0)
        .center()
        .on_page_load(move |window, load| {
            // Shown once drawn: never a white window first. Started with the computer, it waits in the notification area.
            if !discreet && load.event() == PageLoadEvent::Finished && !window.is_visible().unwrap_or(false) {
                let _ = window.show();
            }
        })
        .build()?;
    let app_ = app.clone();
    main.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            hide(&app_, MAIN);
            still_active(&app_);
        }
    });
    let search = floating(window(app, SEARCH, "/"), 620.0, 440.0).center().build()?;
    let app_ = app.clone();
    search.on_window_event(move |event| {
        if matches!(event, WindowEvent::Focused(false)) {
            hide(&app_, SEARCH);
        }
    });
    // It does not take the keyboard from what is being typed elsewhere.
    floating(window(app, CALL, "/"), 380.0, 340.0).focused(false).build()?;
    Ok(())
}

pub fn hide(app: &AppHandle, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.hide();
    }
}

fn bring(window: &WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        bring(&window);
    }
}

/// Opens a page of the portal in the main window.
pub fn go(app: &AppHandle, page: &str) {
    if is_page(page) {
        show_main(app);
        let _ = app.emit_to(MAIN, "go", page);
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
    let _ = builder
        .on_page_load(|window, load| {
            if load.event() == PageLoadEvent::Finished {
                bring(&window);
            }
        })
        .build();
}

pub fn close_cases(app: &AppHandle) {
    for (label, window) in app.webview_windows() {
        if label.starts_with(CASE) {
            let _ = window.destroy();
        }
    }
}

pub fn toggle_search(app: &AppHandle) {
    let Some(window) = app.get_webview_window(SEARCH) else { return };
    if window.is_visible().unwrap_or(false) {
        return hide(app, SEARCH);
    }
    // Nobody is signed in, or the screen is locked: the main window says so.
    if !lock(&app.state::<App>().session).open {
        return show_main(app);
    }
    let _ = window.center();
    let _ = app.emit_to(SEARCH, "shown", ());
    bring(&window);
}

/// At the bottom right of the screen, above the taskbar.
fn corner(window: &WebviewWindow) {
    let Ok(Some(monitor)) = window.primary_monitor() else { return };
    let Ok(size) = window.outer_size() else { return };
    let area = monitor.work_area();
    #[allow(clippy::cast_possible_truncation)]
    let margin = (MARGIN * monitor.scale_factor()) as i32;
    let right = |start: i32, whole: u32, own: u32| start + i32::try_from(whole).unwrap_or(0) - i32::try_from(own).unwrap_or(0) - margin;
    let _ =
        window.set_position(PhysicalPosition::new(right(area.position.x, area.size.width, size.width), right(area.position.y, area.size.height, size.height)));
}

pub fn show_call(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(CALL) {
        corner(&window);
        let _ = window.show();
    }
}

/// A small window takes the height of what it says: nothing invisible stays over the desktop.
pub fn fit(window: &WebviewWindow, height: f64) {
    if matches!(window.label(), CALL | SEARCH) && height.is_finite() {
        let width = window.inner_size().ok().zip(window.scale_factor().ok()).map_or(380.0, |(size, scale)| size.to_logical::<f64>(scale).width);
        let _ = window.set_size(LogicalSize::new(width, height.clamp(60.0, 700.0)));
        if window.label() != SEARCH {
            corner(window);
        }
    }
}

/// Said once, the first time the window is closed.
fn still_active(app: &AppHandle) {
    let state = app.state::<App>();
    if std::mem::replace(&mut *lock(&state.told_still_active), true) {
        return;
    }
    let body = "Les appels et les paiements continuent de vous être signalés.".into();
    notices::show(app, &Notice { title: "Legarec reste actif".into(), body, page: None, silent: false });
}
