//! The menu of the notification area (the menu bar on macOS), and the menus of the application on macOS.
use crate::{
    commands, preferences,
    state::{App, lock},
    windows,
};
use legarec_core::{
    addresses::{PORTAL, is_case_key, is_phone},
    letters::is_email,
};
use tauri::{
    AppHandle, Emitter, Manager, WebviewWindow,
    menu::{CheckMenuItem, CheckMenuItemBuilder, Menu, MenuBuilder, MenuEvent, MenuItem, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_autostart::ManagerExt;

pub const TRAY: &str = "legarec";

/// A line of a menu asked by a screen; without an identifier, a separator.
#[derive(serde::Deserialize)]
pub struct Entry {
    id: String,
    label: String,
    #[serde(default)]
    off: bool,
}

/// The switches shown in the menus: the same ones everywhere.
pub struct Switches {
    quiet: CheckMenuItem<tauri::Wry>,
    sounds: CheckMenuItem<tauri::Wry>,
    startup: CheckMenuItem<tauri::Wry>,
    ask_where: CheckMenuItem<tauri::Wry>,
    widget: CheckMenuItem<tauri::Wry>,
}

fn entry(app: &AppHandle, id: &str, text: &str) -> tauri::Result<MenuItem<tauri::Wry>> {
    MenuItemBuilder::with_id(id, text).build(app)
}

/// Windows: the picture of the application drawn for the very size of the notification area, never a shrunk one.
#[cfg(windows)]
fn tray_picture() -> tauri::Result<tauri::image::Image<'static>> {
    use windows_api::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXSMICON};
    // SAFETY: reads one number of the system.
    let side = u32::try_from(unsafe { GetSystemMetrics(SM_CXSMICON) }).ok().filter(|side| *side > 0).unwrap_or(16);
    tauri::image::Image::from_icon_resource(tauri::utils::platform::WINDOWS_APP_ICON_RESOURCE_ID, side, side)
}
#[cfg(not(windows))]
fn tray_picture() -> tauri::Result<tauri::image::Image<'static>> {
    tauri::image::Image::from_bytes(include_bytes!("../icons/barre.png"))
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let quiet = CheckMenuItemBuilder::with_id("quiet", "Ne pas déranger").checked(lock(&app.state::<App>().preferences).quiet()).build(app)?;
    let sounds = CheckMenuItemBuilder::with_id("sounds", "Son des notifications").checked(lock(&app.state::<App>().preferences).notices.sound).build(app)?;
    let startup = CheckMenuItemBuilder::with_id("startup", "Lancer au démarrage").checked(app.autolaunch().is_enabled().unwrap_or(false)).build(app)?;
    let ask_where =
        CheckMenuItemBuilder::with_id("where", "Demander où enregistrer les fichiers").checked(lock(&app.state::<App>().preferences).ask_where).build(app)?;
    let widget = CheckMenuItemBuilder::with_id("widget", "Widget").checked(lock(&app.state::<App>().preferences).widget).build(app)?;
    let menu = MenuBuilder::new(app)
        .items(&[&entry(app, "open", "Ouvrir Legarec")?, &entry(app, "quick", "Recherche rapide")?])
        .separator()
        .items(&[&widget, &quiet, &sounds, &ask_where, &startup])
        .separator()
        .items(&[&entry(app, "do:lock", "Verrouiller")?, &entry(app, "do:update", "Rechercher une mise à jour…")?, &entry(app, "quit", "Quitter Legarec")?])
        .build()?;
    TrayIconBuilder::with_id(TRAY)
        .icon(tray_picture()?)
        .tooltip("Legarec")
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event
                && !cfg!(target_os = "macos")
            {
                windows::show_main(tray.app_handle());
            }
        })
        .build(app)?;
    app.on_menu_event(chosen);
    app.manage(Switches { quiet, sounds, startup, ask_where, widget });
    #[cfg(target_os = "macos")]
    app.set_menu(bar(app)?)?;
    Ok(())
}

/// The menu of a right click, in place of that of the browser.
pub fn context(window: &WebviewWindow, kind: &str, key: Option<&str>) -> tauri::Result<()> {
    let app = window.app_handle();
    let menu = match (kind, key) {
        ("case", Some(key)) if is_case_key(key) => MenuBuilder::new(app)
            .items(&[&entry(app, &format!("go:/debiteurs/{key}"), "Ouvrir le dossier")?, &entry(app, &format!("case:{key}"), "Ouvrir dans sa propre fenêtre")?])
            .separator()
            .item(&entry(app, &format!("copy:{key}"), "Copier le lien")?)
            .build()?,
        ("edit", _) => MenuBuilder::new(app)
            .cut_with_text("Couper")
            .copy_with_text("Copier")
            .paste_with_text("Coller")
            .separator()
            .select_all_with_text("Tout sélectionner")
            .build()?,
        ("phone", Some(number)) if is_phone(number) => {
            MenuBuilder::new(app).item(&entry(app, &format!("tel:{number}"), "Appeler ce numéro")?).separator().copy_with_text("Copier").build()?
        }
        ("email", Some(address)) if is_email(address) => {
            MenuBuilder::new(app).item(&entry(app, &format!("mailto:{address}"), "Écrire à cette adresse")?).separator().copy_with_text("Copier").build()?
        }
        ("text", _) => MenuBuilder::new(app).copy_with_text("Copier").build()?,
        _ => return Ok(()),
    };
    window.popup_menu(&menu)
}

/// The switches follow what is true, wherever it was changed.
pub fn refresh(app: &AppHandle) {
    let Some(switches) = app.try_state::<Switches>() else { return };
    let preferences = lock(&app.state::<App>().preferences).clone();
    let _ = switches.quiet.set_checked(preferences.quiet());
    let _ = switches.sounds.set_checked(preferences.notices.sound);
    let _ = switches.ask_where.set_checked(preferences.ask_where);
    let _ = switches.widget.set_checked(preferences.widget);
    let _ = switches.startup.set_checked(app.autolaunch().is_enabled().unwrap_or(false));
}

/// Pasted in an e-mail or a document, two links, the second for whoever has no application; pasted as a text, the address of
/// the portal. Neither says whose case it is.
fn copy_link(key: &str) {
    let address = format!("{PORTAL}/debiteurs/{key}");
    let links = format!("<a href=\"legarec://debiteurs/{key}\">Ouvrir le dossier dans Legarec</a> · <a href=\"{address}\">dans le navigateur</a>");
    let _ = arboard::Clipboard::new().and_then(|mut clipboard| clipboard.set_html(links, Some(address)));
}

fn chosen(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        "open" => windows::show_main(app),
        "quick" => windows::toggle_search(app),
        "quiet" => preferences::toggle_quiet(app),
        "sounds" => preferences::toggle_sounds(app),
        "where" => preferences::toggle_ask_where(app),
        "startup" => preferences::toggle_startup(app),
        "widget" => preferences::toggle_widget(app),
        "quit" => {
            windows::remember_widget(app);
            app.exit(0);
        }
        "site" => commands::open_outside(app, "https://espace.legarec.fr"),
        id => {
            if id.starts_with("legarec:") || id.starts_with("mailto:") {
                windows::follow(app, id);
            } else if id.starts_with("tel:") {
                commands::open_outside(app, id);
            } else if let Some(page) = id.strip_prefix("go:") {
                windows::go(app, page);
            } else if let Some(key) = id.strip_prefix("case:") {
                windows::open_case(app, key);
            } else if let Some(key) = id.strip_prefix("copy:") {
                copy_link(key);
            } else if let Some(picked) = id.strip_prefix("pick:") {
                if let Some(asked) = lock(&app.state::<App>().menu).take() {
                    let _ = asked.send(picked.to_owned());
                }
            } else if let Some(action) = id.strip_prefix("do:") {
                windows::show_main(app);
                let _ = app.emit_to(windows::MAIN, "do", action);
            }
        }
    }
}

/// A menu whose lines a screen gives, for what it shows: a document, a call. The answer goes back to it, and does nothing else.
pub fn choice(window: &WebviewWindow, entries: &[Entry]) -> tauri::Result<()> {
    let app = window.app_handle();
    let mut menu = MenuBuilder::new(app);
    for entry in entries {
        menu = if entry.id.is_empty() {
            menu.separator()
        } else {
            menu.item(&MenuItemBuilder::with_id(format!("pick:{}", entry.id), &entry.label).enabled(!entry.off).build(app)?)
        };
    }
    window.popup_menu(&menu.build()?)
}

/// Legarec, Fichier, Édition, Dossier, Appel, Présentation, Fenêtre, Aide: those of the mock-up.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn bar(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    use tauri::menu::{AboutMetadata, SubmenuBuilder};
    let keyed = |id: &str, text: &str, keys: &str| MenuItemBuilder::with_id(id, text).accelerator(keys).build(app);
    let legarec = SubmenuBuilder::new(app, "Legarec")
        .about_with_text(
            "À propos de Legarec",
            Some(AboutMetadata { name: Some("Legarec".into()), version: Some(app.package_info().version.to_string()), ..AboutMetadata::default() }),
        )
        .item(&entry(app, "do:update", "Rechercher une mise à jour…")?)
        .separator()
        .item(&keyed("go:/compte?onglet=preferences", "Préférences…", "Cmd+,")?)
        .item(&keyed("do:lock", "Verrouiller", "Cmd+L")?)
        .separator()
        .hide_with_text("Masquer Legarec")
        .hide_others_with_text("Masquer les autres")
        .show_all_with_text("Tout afficher")
        .separator()
        .item(&keyed("quit", "Quitter Legarec", "Cmd+Q")?)
        .build()?;
    let file = SubmenuBuilder::new(app, "Fichier")
        .items(&[
            &entry(app, "go:/debiteurs/nouveau", "Nouveau débiteur")?,
            &entry(app, "go:/creanciers/nouveau", "Nouveau créancier")?,
            &entry(app, "go:/debiteurs/import", "Importer des factures…")?,
            &entry(app, "go:/documents/rediger", "Rédiger un courrier")?,
            &entry(app, "legarec://ecrire", "Écrire un e-mail")?,
        ])
        .separator()
        .close_window_with_text("Fermer la fenêtre")
        .build()?;
    let edit = SubmenuBuilder::new(app, "Édition")
        .undo_with_text("Annuler")
        .redo_with_text("Rétablir")
        .separator()
        .cut_with_text("Couper")
        .copy_with_text("Copier")
        .paste_with_text("Coller")
        .select_all_with_text("Tout sélectionner")
        .separator()
        .item(&keyed("do:search", "Rechercher…", "Cmd+K")?)
        .item(&entry(app, "quick", "Recherche rapide")?)
        .build()?;
    let case = SubmenuBuilder::new(app, "Dossier")
        .items(&[
            &entry(app, "go:/debiteurs", "Débiteurs")?,
            &entry(app, "go:/creanciers", "Créanciers")?,
            &entry(app, "go:/relances", "Relances")?,
            &entry(app, "go:/echeanciers", "Échéanciers")?,
            &entry(app, "go:/contentieux", "Contentieux")?,
            &entry(app, "go:/documents", "Tous les documents")?,
        ])
        .separator()
        .item(&entry(app, "do:window", "Ouvrir le dossier dans sa propre fenêtre")?)
        .build()?;
    let call =
        SubmenuBuilder::new(app, "Appel").item(&entry(app, "go:/appels", "File d’appels")?).item(&entry(app, "do:phone", "Réglages des appels…")?).build()?;
    let view = SubmenuBuilder::new(app, "Présentation")
        .items(&[
            &entry(app, "go:/", "Tableau de bord")?,
            &entry(app, "go:/rapports", "Rapports")?,
            &entry(app, "go:/e-mails", "E-mails")?,
            &entry(app, "go:/sms", "Conversations SMS")?,
            &entry(app, "go:/facturation", "Facturation")?,
            &entry(app, "go:/tresorerie", "Trésorerie")?,
            &entry(app, "go:/parametres", "Paramètres")?,
        ])
        .separator()
        .item(&keyed("do:back", "Page précédente", "Cmd+[")?)
        .item(&keyed("do:forward", "Page suivante", "Cmd+]")?)
        .item(&keyed("do:reload", "Actualiser", "Cmd+R")?)
        .fullscreen_with_text("Plein écran")
        .build()?;
    let window = SubmenuBuilder::new(app, "Fenêtre")
        .minimize_with_text("Réduire")
        .maximize_with_text("Agrandir")
        .item(&entry(app, "open", "Fenêtre principale")?)
        .build()?;
    let help = SubmenuBuilder::new(app, "Aide")
        .items(&[&entry(app, "go:/aide", "Centre d’aide")?, &entry(app, "do:keys", "Raccourcis clavier")?, &entry(app, "site", "Ouvrir espace.legarec.fr")?])
        .build()?;
    MenuBuilder::new(app).items(&[&legarec, &file, &edit, &case, &call, &view, &window, &help]).build()
}
