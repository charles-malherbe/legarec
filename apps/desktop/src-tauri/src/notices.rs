//! The notifications (rewritten on 26/12/2026). One door, `say`: the rules of `legarec_core::notices` choose between a banner
//! of the system, its notification centre and the window of Legarec. What is done with one, there or here, comes back by `act`.
use crate::{
    net::{self, Ask},
    preferences, signals,
    state::{App, lock},
    windows,
};
use legarec_core::notices::{Act, Item, Kind, Notice, Place, place};
use std::{fs, path::PathBuf, time::Duration};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

/// Those that count: the next one takes the place of the one before.
pub const EMAILS: &str = "emails";
pub const OWN_EMAILS: &str = "boites";
const TRY: &str = "essai";
const AWAY: &str = "absence";

/// Says it once, where it is seen. False when nothing shows it but the bell.
pub fn say(app: &AppHandle, notice: Notice) -> bool {
    let state = app.state::<App>();
    let choices = lock(&state.preferences).notices.clone();
    let moment = signals::moment(app);
    let place = place(choices.way(notice.kind), moment);
    let drawn = if choices.details { notice.clone() } else { notice.clone().hidden() };
    let id = notice.id.clone();
    if place != Place::Bell {
        // Before it shows: a click may come at once.
        lock(&state.desk).said(notice);
    }
    let said = match place {
        Place::Bell => return false,
        Place::Window => app.emit_to(windows::MAIN, "notice", &drawn).is_ok(),
        Place::Banner | Place::Centre => system::show(app, &drawn, place == Place::Centre, choices.sound.then(|| sound(drawn.kind))),
    };
    if !said {
        lock(&state.desk).take(&id);
    }
    said
}

/// The bell, as the API just gave it.
pub fn read(app: &AppHandle, items: &[Item]) {
    let step = lock(&app.state::<App>().desk).read(items);
    for id in &step.withdraw {
        system::withdraw(app, id);
        let _ = app.emit_to(windows::MAIN, "notice-gone", id);
    }
    for notice in step.say {
        say(app, notice);
    }
}

/// What it told of was seen elsewhere.
pub fn withdraw(app: &AppHandle, id: &str) {
    if lock(&app.state::<App>().desk).take(id).is_some() {
        system::withdraw(app, id);
        let _ = app.emit_to(windows::MAIN, "notice-gone", id);
    }
}

/// What waits, once Windows is locked: whatever the way of the others, since nobody looks.
pub fn over_the_lock(app: &AppHandle, body: String) {
    system::show(app, &Notice { id: AWAY.into(), title: "À traiter à votre retour".into(), body, ..Notice::default() }, false, None);
}
pub fn back(app: &AppHandle) {
    system::withdraw(app, AWAY);
}

/// Signed out or locked: nothing of a debtor stays for whoever comes next, nor is said again later.
pub fn clear(app: &AppHandle) {
    lock(&app.state::<App>().desk).forget();
    system::clear(app);
}

/// A button, or a click beside them. Unknown since the session closed, a click still opens Legarec.
pub fn act(app: &AppHandle, id: &str, act: Act) {
    let state = app.state::<App>();
    if act == Act::Later {
        let minutes = lock(&state.preferences).notices.later;
        if lock(&state.desk).put_off(id) {
            system::withdraw(app, id);
            let (app, id) = (app.clone(), id.to_owned());
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_secs(u64::from(minutes) * 60)).await;
                let due = lock(&app.state::<App>().desk).due(&id);
                if let Some(notice) = due {
                    say(&app, notice);
                }
            });
        }
        return;
    }
    let notice = lock(&state.desk).take(id);
    system::withdraw(app, id);
    if act == Act::Open {
        match notice.as_ref().and_then(|notice| notice.page.as_deref()) {
            Some(page) => windows::go(app, page),
            None => windows::show_main(app),
        }
    }
    // Opening the list of several reads none of them.
    if let Some(Notice { reads, .. }) = notice
        && (reads.len() == 1 || (act == Act::Read && !reads.is_empty()))
    {
        mark(app, reads);
    }
}

/// Read in the bell too, on every device.
fn mark(app: &AppHandle, ids: Vec<String>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let body = serde_json::json!({ "ids": ids }).to_string().into_bytes();
        let ask =
            Ask { method: "POST".into(), path: "/notifications/read".into(), kind: Some("application/json".into()), background: true, body, ..Ask::default() };
        if net::ask(&app, ask).await.is_ok_and(|(head, _)| head.status < 300) {
            let _ = app.emit("notices-read", ());
        }
    });
}

/// The names each system gives to its sounds: e-mails apart from the rest.
fn sound(kind: Kind) -> &'static str {
    match (cfg!(target_os = "macos"), matches!(kind, Kind::Email | Kind::OwnEmail)) {
        (true, true) => "Glass",
        (false, true) => "Mail",
        (_, false) => "Default",
    }
}

/// The icon of a subject, as a file: the systems read no picture from the memory of a program.
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
fn icon(app: &AppHandle, kind: Kind) -> Option<PathBuf> {
    let picture: &[u8] = match kind {
        Kind::Payment => include_bytes!("../icons/avis/paiement.png"),
        Kind::Message => include_bytes!("../icons/avis/message.png"),
        Kind::Deadline => include_bytes!("../icons/avis/echeance.png"),
        Kind::Creditor => include_bytes!("../icons/avis/creancier.png"),
        Kind::Email => include_bytes!("../icons/avis/email.png"),
        Kind::OwnEmail => include_bytes!("../icons/avis/boite.png"),
        Kind::Call => include_bytes!("../icons/avis/appel.png"),
        Kind::System => include_bytes!("../icons/avis/legarec.png"),
    };
    let folder = app.path().app_cache_dir().ok()?.join("avis");
    let file = folder.join(format!("{}.png", kind.name()));
    // Another version may draw it otherwise.
    if fs::read(&file).ok().as_deref() != Some(picture) {
        fs::create_dir_all(&folder).ok()?;
        fs::write(&file, picture).ok()?;
    }
    Some(file)
}

/// A button of its card in the window of Legarec. Closed there, a card says nothing: it stays unread in the bell.
#[tauri::command]
pub fn notice_act(app: AppHandle, id: String, act: Act) {
    self::act(&app, &id, act);
}

/// « Essayer »: a true banner, whatever is chosen, for whoever looks for them.
#[tauri::command]
pub fn notice_try(app: AppHandle) -> bool {
    let choices = lock(&app.state::<App>().preferences).notices.clone();
    let notice = Notice { id: TRY.into(), title: "Essai de notification".into(), body: "Legarec vous préviendra ici.".into(), ..Notice::default() };
    system::show(&app, &notice, false, choices.sound.then(|| sound(notice.kind)))
}

/// Whether the system lets Legarec show them; none when it does not say.
#[tauri::command]
pub fn notice_allowed(app: AppHandle) -> Option<bool> {
    system::allowed(&app)
}

#[tauri::command]
pub fn notice_settings(app: AppHandle) {
    let page = if cfg!(target_os = "macos") { "x-apple.systempreferences:com.apple.Notifications-Settings.extension" } else { "ms-settings:notifications" };
    let _ = app.opener().open_url(page, None::<&str>);
}

#[tauri::command]
pub fn notice_choices(app: AppHandle, choices: legarec_core::notices::Choices) {
    preferences::notices(&app, choices);
}

/// « Ne pas déranger »: until a time in seconds, until it is turned off, or not at all.
#[tauri::command]
pub fn quiet(app: AppHandle, on: bool, until: Option<u64>) {
    preferences::quiet(&app, on, until);
}

#[cfg(windows)]
mod system {
    use super::{Act, act, icon};
    use crate::state::lock;
    use legarec_core::{
        notices::Notice,
        toast::{self, Look},
    };
    use std::{collections::BTreeMap, sync::Mutex};
    use tauri::AppHandle;
    use windows_api::{
        Foundation::TypedEventHandler,
        UI::Notifications::{NotificationSetting, ToastActivatedEventArgs, ToastNotification, ToastNotificationManager, ToastNotifier},
        core::{HSTRING, IInspectable, Interface, Ref, Result},
    };

    /// Windows forgets what a click does once its notification is dropped: kept while it may be in the notification centre.
    static SHOWN: Mutex<BTreeMap<String, ToastNotification>> = Mutex::new(BTreeMap::new());

    /// The name under which Windows files the application: that of its shortcut in the Start menu, set by the installer.
    fn identity(app: &AppHandle) -> HSTRING {
        HSTRING::from(app.config().identifier.as_str())
    }
    fn notifier(app: &AppHandle) -> Result<ToastNotifier> {
        ToastNotificationManager::CreateToastNotifierWithId(&identity(app))
    }

    pub fn show(app: &AppHandle, notice: &Notice, silent: bool, sound: Option<&str>) -> bool {
        draw(app, notice, silent, sound).is_ok()
    }

    fn draw(app: &AppHandle, notice: &Notice, silent: bool, sound: Option<&str>) -> Result<()> {
        let icon = icon(app, notice.kind).map(|file| format!("file:///{}", file.display()));
        let toast = toast::draw(notice, Look { silent, sound, icon: icon.as_deref() })?;
        let (app_, id) = (app.clone(), notice.id.clone());
        toast.Activated(&TypedEventHandler::new(move |_, asked: Ref<'_, IInspectable>| {
            let word = asked.as_ref().and_then(|asked| asked.cast::<ToastActivatedEventArgs>().ok()?.Arguments().ok());
            act(&app_, &id, Act::of(&word.unwrap_or_default().to_string()));
            Ok(())
        }))?;
        notifier(app)?.Show(&toast)?;
        lock(&SHOWN).insert(notice.id.clone(), toast);
        Ok(())
    }

    pub fn allowed(app: &AppHandle) -> Option<bool> {
        Some(notifier(app).ok()?.Setting().ok()? == NotificationSetting::Enabled)
    }

    pub fn clear(app: &AppHandle) {
        lock(&SHOWN).clear();
        let _ = ToastNotificationManager::History().and_then(|history| history.ClearWithId(&identity(app)));
    }

    pub fn withdraw(app: &AppHandle, id: &str) {
        // Dropped once the lock is given back: this may run inside its own click.
        let _shown = lock(&SHOWN).remove(id);
        let (tag, group) = (HSTRING::from(id), HSTRING::from(toast::GROUP));
        let _ = ToastNotificationManager::History().and_then(|history| history.RemoveGroupedTagWithId(&tag, &group, &identity(app)));
    }

    /// One icon in the taskbar and one name in the notifications, however the application was started.
    pub fn identify(name: &str) {
        use windows_api::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
        // SAFETY: the text lives until the call returns, which copies it.
        let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(name)) };
    }
}

#[cfg(target_os = "macos")]
mod system {
    use super::{Act, act, icon};
    use legarec_core::notices::Notice;
    use mac_notification_sys::{MainButton, Notification, NotificationResponse, get_bundle_identifier_or_default, set_application};
    use objc2::{class, msg_send, runtime::AnyObject};
    use tauri::AppHandle;

    pub fn show(app: &AppHandle, notice: &Notice, silent: bool, sound: Option<&'static str>) -> bool {
        let (app, notice) = (app.clone(), notice.clone());
        // Its thread waits for the click, or for the notification to leave the notification centre.
        std::thread::spawn(move || {
            let actions = notice.actions();
            let labels: Vec<&str> = actions.iter().map(|(label, _)| *label).collect();
            let picture = icon(&app, notice.kind).map(|file| file.display().to_string());
            let mut notification = Notification::new();
            // A click on the notification itself opens it, whatever its button.
            let button = if labels.len() > 1 { MainButton::DropdownActions("Options", &labels) } else { MainButton::SingleAction(labels[0]) };
            notification
                .title(&notice.title)
                .subtitle(notice.kind.group())
                .message(&notice.body)
                .main_button(button)
                .close_button("Fermer")
                .wait_for_click(true);
            if let Some(picture) = &picture {
                notification.content_image(picture);
            }
            match sound.filter(|_| !silent) {
                Some("Default") => _ = notification.default_sound(),
                Some(name) => _ = notification.sound(name),
                None => {}
            }
            let word = match notification.send() {
                Ok(NotificationResponse::ActionButton(chosen)) => actions.iter().find(|(label, _)| *label == chosen).map_or("open", |(_, word)| word),
                Ok(NotificationResponse::Click) => "open",
                _ => return,
            };
            act(&app, &notice.id, Act::of(word));
        });
        true
    }

    /// macOS does not say it to an application without a certificate of Apple.
    pub fn allowed(_: &AppHandle) -> Option<bool> {
        None
    }

    pub fn clear(_: &AppHandle) {
        // SAFETY: both messages take nothing, and the centre is shared by the whole process.
        unsafe {
            let center: *mut AnyObject = msg_send![class!(NSUserNotificationCenter), defaultUserNotificationCenter];
            if !center.is_null() {
                let _: () = msg_send![center, removeAllDeliveredNotifications];
            }
        }
    }

    /// Its notifications have no name to take one back with: they go with the session.
    pub fn withdraw(_: &AppHandle, _: &str) {}

    pub fn identify(name: &str) {
        let _ = set_application(name).or_else(|_| set_application(&get_bundle_identifier_or_default("Legarec")));
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod system {
    use legarec_core::notices::Notice;
    use tauri::AppHandle;

    pub fn show(_: &AppHandle, _: &Notice, _: bool, _: Option<&str>) -> bool {
        false
    }
    pub fn allowed(_: &AppHandle) -> Option<bool> {
        None
    }
    pub fn clear(_: &AppHandle) {}
    pub fn withdraw(_: &AppHandle, _: &str) {}
    pub fn identify(_: &str) {}
}

pub use system::identify;
