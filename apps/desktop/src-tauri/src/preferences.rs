//! « Ne pas déranger », « Lancer au démarrage », and when this computer locks Legarec.
use crate::{
    menus,
    state::{App, LONGEST, Preferences, lock},
    windows,
};
use serde::Serialize;
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt;

fn file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("preferences.json"))
}

pub fn read(app: &AppHandle) -> Preferences {
    file(app).and_then(|path| fs::read(path).ok()).and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default()
}

/// What the screens show of them.
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    pub do_not_disturb: bool,
    pub startup: bool,
    pub lock_after: u8,
    pub locks_with_computer: bool,
    pub widget: bool,
    pub widget_on_top: bool,
    pub widget_amounts: bool,
}

pub fn shown(app: &AppHandle) -> Shown {
    let startup = app.autolaunch().is_enabled().unwrap_or(false);
    let kept = lock(&app.state::<App>().preferences).clone();
    // A file changed by hand asks for nothing the screens do not offer.
    let lock_after = if DELAYS.contains(&kept.lock_after) { kept.lock_after } else { LONGEST };
    Shown {
        do_not_disturb: kept.do_not_disturb,
        startup,
        lock_after,
        locks_with_computer: kept.locks_with_computer,
        widget: kept.widget,
        widget_on_top: kept.widget_on_top,
        widget_amounts: kept.widget_amounts,
    }
}

fn changed(app: &AppHandle) {
    menus::refresh(app);
    let _ = app.emit("preferences", shown(app));
}

pub fn toggle_quiet(app: &AppHandle) {
    keep(app, |preferences| preferences.do_not_disturb = !preferences.do_not_disturb);
}
pub fn toggle_sounds(app: &AppHandle) {
    keep(app, |preferences| preferences.sounds = !preferences.sounds);
}
pub fn toggle_ask_where(app: &AppHandle) {
    keep(app, |preferences| preferences.ask_where = !preferences.ask_where);
}

pub fn widget(app: &AppHandle, shown: bool, on_top: bool, amounts: bool) {
    windows::remember_widget(app);
    keep(app, |preferences| (preferences.widget, preferences.widget_on_top, preferences.widget_amounts) = (shown, on_top, amounts));
    windows::widget(app);
}
pub fn toggle_widget(app: &AppHandle) {
    let kept = lock(&app.state::<App>().preferences).clone();
    widget(app, !kept.widget, kept.widget_on_top, kept.widget_amounts);
    // It opens once somebody is signed in: the main window asks for it.
    if !kept.widget && !lock(&app.state::<App>().session).open {
        windows::show_main(app);
    }
}
/// Where the widget is left: nothing to say to the screens.
pub fn widget_at(app: &AppHandle, at: (i32, i32)) {
    if lock(&app.state::<App>().preferences).widget_at != Some(at) {
        write(app, |preferences| preferences.widget_at = Some(at));
    }
}

/// The delays offered, in minutes: the last one is that of the site.
const DELAYS: [u8; 4] = [5, 10, 15, LONGEST];

pub fn lock_after(app: &AppHandle, minutes: u8, with_computer: bool) {
    if DELAYS.contains(&minutes) {
        keep(app, |preferences| (preferences.lock_after, preferences.locks_with_computer) = (minutes, with_computer));
    }
}

/// Never longer than an address, nor anything but one line: it comes back in a field.
pub fn keep_identifier(app: &AppHandle, identifier: Option<String>) {
    let identifier = identifier.filter(|text| !text.is_empty() && text.len() <= 254 && !text.contains(char::is_control));
    keep(app, |preferences| preferences.identifier = identifier);
}

fn keep(app: &AppHandle, change: impl FnOnce(&mut Preferences)) {
    write(app, change);
    changed(app);
}

fn write(app: &AppHandle, change: impl FnOnce(&mut Preferences)) {
    let kept = {
        let state = app.state::<App>();
        let mut preferences = lock(&state.preferences);
        change(&mut preferences);
        preferences.clone()
    };
    if let (Some(path), Ok(text)) = (file(app), serde_json::to_vec(&kept)) {
        if let Some(folder) = path.parent() {
            let _ = fs::create_dir_all(folder);
        }
        let _ = fs::write(path, text);
    }
}

pub fn toggle_startup(app: &AppHandle) {
    let launcher = app.autolaunch();
    let _ = if launcher.is_enabled().unwrap_or(false) { launcher.disable() } else { launcher.enable() };
    changed(app);
}
