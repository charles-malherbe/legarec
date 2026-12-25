//! « Ne pas déranger » and « Lancer au démarrage ».
use crate::{
    menus,
    state::{App, Preferences, lock},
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
}

pub fn shown(app: &AppHandle) -> Shown {
    Shown { do_not_disturb: lock(&app.state::<App>().preferences).do_not_disturb, startup: app.autolaunch().is_enabled().unwrap_or(false) }
}

fn changed(app: &AppHandle) {
    menus::refresh(app);
    let _ = app.emit("preferences", shown(app));
}

pub fn toggle_quiet(app: &AppHandle) {
    keep(app, |preferences| preferences.do_not_disturb = !preferences.do_not_disturb);
}
pub fn toggle_ask_where(app: &AppHandle) {
    keep(app, |preferences| preferences.ask_where = !preferences.ask_where);
}

/// Never longer than an address, nor anything but one line: it comes back in a field.
pub fn keep_identifier(app: &AppHandle, identifier: Option<String>) {
    let identifier = identifier.filter(|text| !text.is_empty() && text.len() <= 254 && !text.contains(char::is_control));
    keep(app, |preferences| preferences.identifier = identifier);
}

fn keep(app: &AppHandle, change: impl FnOnce(&mut Preferences)) {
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
    changed(app);
}

pub fn toggle_startup(app: &AppHandle) {
    let launcher = app.autolaunch();
    let _ = if launcher.is_enabled().unwrap_or(false) { launcher.disable() } else { launcher.enable() };
    changed(app);
}
