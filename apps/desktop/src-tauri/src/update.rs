//! The updates: published on GitHub, signed by the firm, checked here before anything is installed. The private key is on
//! the computer of the firm only; without its public half (`update-key.pub`), nothing is looked for.
use crate::{
    state::{App, lock},
    windows,
};
use legarec_core::{
    updates::kept,
    wire::{Found, Progress},
};
use tauri::{
    AppHandle, Emitter, Manager,
    window::{ProgressBarState, ProgressBarStatus},
};
use tauri_plugin_updater::UpdaterExt;

const KEY: &str = include_str!("../update-key.pub");
const LATEST: &str = "https://github.com/charles-malherbe/legarec/releases/download/bureau/latest.json";

type Outcome<T> = Result<T, &'static str>;

/// The version to install, or none. `OFF`: this copy has no key to check one with.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Outcome<Option<Found>> {
    if KEY.trim().is_empty() {
        return Err("OFF");
    }
    let address = LATEST.parse().map_err(|_| "OFF")?;
    let updater = app.updater_builder().pubkey(KEY.trim()).endpoints(vec![address]).and_then(|builder| builder.build()).map_err(|_| "FAILED")?;
    let found = updater.check().await.map_err(|_| "FAILED")?;
    let version = found.as_ref().map(|update| Found { version: update.version.clone() });
    let state = app.state::<App>();
    let mut held = lock(&state.update);
    // Looked for again while one waits (every few seconds once the API refuses this version): what was downloaded stays.
    let file = held.take().and_then(|(update, file)| kept(&update.version, file, version.as_ref().map(|found| found.version.as_str())));
    *held = found.map(|update| (update, file));
    Ok(version)
}

#[tauri::command]
pub async fn download_update(app: AppHandle) -> Outcome<()> {
    let update = lock(&app.state::<App>().update).as_ref().map(|(update, _)| update.clone()).ok_or("FAILED")?;
    let mut received = 0;
    let told = app.clone();
    // The signature is checked at the end: refused, nothing is kept.
    let file = update
        .download(
            move |chunk, total| {
                received += chunk;
                let _ = told.emit("update", Progress { received, total });
                on_the_icon(&told, total.and_then(|total| (received as u64 * 100).checked_div(total)));
            },
            || {},
        )
        .await;
    on_the_icon(&app, None);
    let file = file.map_err(|_| "FAILED")?;
    *lock(&app.state::<App>().update) = Some((update, Some(file)));
    Ok(())
}

/// How far the download is, on the icon of the taskbar or of the Dock.
fn on_the_icon(app: &AppHandle, percent: Option<u64>) {
    if let Some(main) = app.get_webview_window(windows::MAIN) {
        let status = if percent.is_some() { ProgressBarStatus::Normal } else { ProgressBarStatus::None };
        let _ = main.set_progress_bar(ProgressBarState { status: Some(status), progress: percent });
    }
}

/// Windows closes the application itself to install it; macOS replaces it, then starts it again.
#[tauri::command]
pub fn install_update(app: AppHandle) -> Outcome<()> {
    let Some((update, Some(file))) = lock(&app.state::<App>().update).take() else { return Err("FAILED") };
    if update.install(&file).is_err() {
        // Refused by the system, or by whoever was asked: « Réessayer » installs the same file.
        *lock(&app.state::<App>().update) = Some((update, Some(file)));
        return Err("FAILED");
    }
    app.restart()
}
