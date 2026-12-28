//! Legarec for Windows and macOS (24/12/2026): the screens of espace.legarec.fr in the windows of the mock-up, the session
//! and the network on the native side. See docs/application-bureau.md.
mod card;
mod commands;
mod mail;
mod menus;
mod net;
mod notices;
mod phone;
mod preferences;
mod presence;
mod shortcuts;
mod signals;
#[cfg(windows)]
mod snap;
mod state;
mod update;
mod vault;
mod windows;

use tauri::{Manager, RunEvent};
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_window_state::StateFlags;

/// Given by « Lancer au démarrage »: the application waits in the notification area.
const DISCREET: &str = "--discret";

const HOME: &str = "legarec:";
/// Legarec was chosen for the e-mail addresses of this computer.
const MAIL: &str = "mailto:";

/// The link that started the application: on Windows, the system gives it as an argument.
fn link_of(arguments: impl IntoIterator<Item = String>) -> Option<String> {
    arguments.into_iter().skip(1).find(|argument| argument.starts_with(HOME) || argument.starts_with(MAIL))
}

/// Starts the application and returns once it is closed.
///
/// # Panics
/// When the system cannot open a window at all: there is nothing to show an error in.
#[allow(clippy::expect_used)]
pub fn run() {
    // Ctrl + Alt + L, ⌥ ⌘ L on a Mac, from any application.
    let search = Shortcut::new(Some(Modifiers::ALT | if cfg!(target_os = "macos") { Modifiers::SUPER } else { Modifiers::CONTROL }), Code::KeyL);
    tauri::Builder::default()
        // First: a second start only brings the window of the first one back, on the page it shows; a link is followed.
        .plugin(tauri_plugin_single_instance::init(|app, arguments, _| match link_of(arguments) {
            Some(link) => windows::follow(app, &link),
            None => windows::show_main(app),
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![DISCREET])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::POSITION | StateFlags::SIZE | StateFlags::MAXIMIZED)
                .with_filter(|label| label == windows::MAIN)
                .build(),
        )
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if *shortcut == search && event.state() == ShortcutState::Pressed {
                        windows::toggle_search(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            commands::request,
            commands::leave,
            commands::about,
            commands::ready,
            commands::paint,
            commands::theme,
            commands::keep_identifier,
            commands::save_file,
            commands::open_file,
            commands::show_file,
            commands::print_page,
            commands::place_maximize,
            commands::open_external,
            commands::notify,
            notices::notice_act,
            notices::notice_try,
            notices::notice_allowed,
            notices::notice_settings,
            notices::notice_choices,
            notices::quiet,
            commands::open_case,
            commands::open_page,
            commands::take_page,
            commands::dismiss,
            commands::search,
            commands::write_to,
            commands::copy_secret,
            commands::fit,
            commands::tell,
            commands::current_call,
            commands::context_menu,
            commands::choose,
            commands::take_call,
            commands::end_call,
            commands::dial,
            mail::mail_accounts,
            mail::mail_add,
            mail::mail_change,
            mail::mail_test,
            mail::mail_unread,
            mail::mail_remove,
            mail::mail_page,
            mail::mail_message,
            mail::mail_piece,
            mail::mail_send,
            phone::phone,
            phone::try_call,
            phone::choose_phone_app,
            commands::lock_after,
            commands::locked_day,
            commands::widget,
            update::check_update,
            update::download_update,
            update::install_update,
        ])
        .setup(move |app| {
            let handle = app.handle();
            notices::identify(&app.config().identifier);
            let client = net::client(&app.package_info().version.to_string())?;
            app.manage(state::App::new(client, vault::read(), preferences::read(handle)));
            // Taken by another application: the search stays in the menus.
            let _ = app.global_shortcut().register(search);
            menus::build(handle)?;
            shortcuts::build(handle);
            windows::build(handle, std::env::args().any(|argument| argument == DISCREET))?;
            signals::watch(handle.clone());
            presence::watch(handle.clone());
            if let Some(link) = link_of(std::env::args()) {
                windows::follow(handle, &link);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the application starts")
        .run(|app, event| {
            // A click on the icon of the Dock, once the window is closed.
            #[cfg(target_os = "macos")]
            match &event {
                RunEvent::Reopen { .. } => windows::show_main(app),
                RunEvent::Opened { urls } => urls.iter().for_each(|url| windows::follow(app, url.as_str())),
                _ => {}
            }
            let _ = (app, &event as &RunEvent);
        });
}
