//! « Ne pas déranger », « Lancer au démarrage », and when this computer locks Legarec.
use crate::{
    menus,
    state::{App, LONGEST, Preferences, lock, now},
    windows,
};
use legarec_core::{notices::Choices, wire::Shown};
use std::{fs, path::PathBuf};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt;

fn file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_config_dir().ok()?.join("preferences.json"))
}

pub fn read(app: &AppHandle) -> Preferences {
    let mut kept: Preferences = file(app).and_then(|path| fs::read(path).ok()).and_then(|text| serde_json::from_slice(&text).ok()).unwrap_or_default();
    if let Some(sound) = kept.sounds.take() {
        kept.notices.sound = sound;
    }
    kept.notices = kept.notices.sound_of_mind();
    kept
}

/// What the screens show of them.
pub fn shown(app: &AppHandle) -> Shown {
    let startup = app.autolaunch().is_enabled().unwrap_or(false);
    let kept = lock(&app.state::<App>().preferences).clone();
    // A file changed by hand asks for nothing the screens do not offer.
    let lock_after = if DELAYS.contains(&kept.lock_after) { kept.lock_after } else { LONGEST };
    Shown {
        do_not_disturb: kept.quiet(),
        quiet_until: kept.quiet_until.filter(|until| !kept.do_not_disturb && *until > now()),
        notices: kept.notices,
        startup,
        lock_after,
        locks_with_computer: kept.locks_with_computer,
        lock_figures: kept.lock_figures,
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
    let on = lock(&app.state::<App>().preferences).quiet();
    quiet(app, !on, None);
}
/// `until`: in seconds; none, until it is turned off.
pub fn quiet(app: &AppHandle, on: bool, until: Option<u64>) {
    keep(app, |preferences| (preferences.do_not_disturb, preferences.quiet_until) = (on && until.is_none(), until.filter(|_| on)));
}
/// Its hour has passed: the menus and the screens say so.
pub fn expire(app: &AppHandle) {
    let over = lock(&app.state::<App>().preferences).quiet_until.is_some_and(|until| until <= now());
    if over {
        keep(app, |preferences| preferences.quiet_until = None);
    }
}
pub fn notices(app: &AppHandle, choices: Choices) {
    keep(app, |preferences| preferences.notices = choices.sound_of_mind());
}
pub fn toggle_sounds(app: &AppHandle) {
    keep(app, |preferences| preferences.notices.sound = !preferences.notices.sound);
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

pub fn lock_after(app: &AppHandle, minutes: u8, with_computer: bool, figures: bool) {
    if DELAYS.contains(&minutes) {
        keep(app, |preferences| {
            (preferences.lock_after, preferences.locks_with_computer, preferences.lock_figures) = (minutes, with_computer, figures);
        });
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
    let state = app.state::<App>();
    // One write at a time, in the order of the changes: the lock is held until the file is there.
    let mut preferences = lock(&state.preferences);
    change(&mut preferences);
    if let (Some(path), Ok(text)) = (file(app), serde_json::to_vec(&*preferences)) {
        if let Some(folder) = path.parent() {
            let _ = fs::create_dir_all(folder);
        }
        // Written beside, then put in its place (28/12/2026): a computer turned off meanwhile keeps the choices of before,
        // never half a file, which would be read as no choice at all.
        let beside = path.with_extension("json.part");
        if fs::write(&beside, text).is_err() || fs::rename(&beside, &path).is_err() {
            let _ = fs::remove_file(&beside);
        }
    }
}

pub fn toggle_startup(app: &AppHandle) {
    let launcher = app.autolaunch();
    let _ = if launcher.is_enabled().unwrap_or(false) { launcher.disable() } else { launcher.enable() };
    changed(app);
}
