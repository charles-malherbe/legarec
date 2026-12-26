//! The notifications of the system itself (24/12/2026): the notification centre of Windows, that of macOS, with the name and
//! the icon of Legarec. A click, or their button, opens the page they tell of. Signed out or locked, they are taken back.
use crate::{
    state::{App, lock},
    windows,
};
use std::{
    sync::atomic::{AtomicU64, Ordering},
    time::Duration,
};
use tauri::{AppHandle, Manager};

/// « Me le rappeler dans 10 minutes »
const LATER: Duration = Duration::from_secs(10 * 60);
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const LATER_LABEL: &str = "Me le rappeler dans 10 minutes";
/// Counts the times the notifications were taken back: what waited since before is no longer said.
static ROUND: AtomicU64 = AtomicU64::new(0);

/// What a notification tells of, when the next one takes its place.
pub const EMAILS: &str = "emails";
pub const OWN_EMAILS: &str = "boites";
pub const MANY: &str = "notifications";

#[derive(Clone, Default)]
pub struct Notice {
    pub title: String,
    pub body: String,
    /// The page a click opens; none, the main window.
    pub page: Option<String>,
    /// Kept in the notification centre without a sound nor a banner.
    pub silent: bool,
    /// Windows shows the latest only of those with the same one; macOS keeps each.
    pub tag: Option<&'static str>,
}

/// How it sounds: e-mails apart from the rest, by the names each system gives. None when « Son des notifications » is off.
fn sound(app: &AppHandle, notice: &Notice) -> Option<&'static str> {
    let mail = matches!(notice.tag, Some(EMAILS | OWN_EMAILS));
    lock(&app.state::<App>().preferences).sounds.then_some(match (cfg!(target_os = "macos"), mail) {
        (true, true) => "Glass",
        (false, true) => "Mail",
        (_, false) => "Default",
    })
}

/// « Ouvrir le dossier » for a case, « Ouvrir » for the rest.
fn action(page: Option<&str>) -> &'static str {
    if page.is_some_and(|page| page.starts_with("/debiteurs/")) { "Ouvrir le dossier" } else { "Ouvrir" }
}

fn open(app: &AppHandle, page: Option<&str>) {
    match page {
        Some(page) => windows::go(app, page),
        None => windows::show_main(app),
    }
}

/// Said again later, unless the session was closed or locked meanwhile: nothing of a debtor shows for whoever comes next.
fn remind(app: &AppHandle, notice: Notice) {
    let (app, round) = (app.clone(), ROUND.load(Ordering::Relaxed));
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(LATER).await;
        if ROUND.load(Ordering::Relaxed) == round {
            let silent = lock(&app.state::<App>().preferences).do_not_disturb;
            show(&app, &Notice { silent, ..notice });
        }
    });
}

#[cfg(windows)]
mod system {
    use super::{Notice, action, open, remind, sound};
    use crate::state::lock;
    use legarec_core::toast;
    use std::sync::Mutex;
    use tauri::AppHandle;
    use windows_api::{
        Foundation::TypedEventHandler,
        UI::Notifications::{ToastActivatedEventArgs, ToastNotification, ToastNotificationManager},
        core::{HSTRING, Interface, Result},
    };

    /// Windows forgets what a click does once its notification is dropped: kept while it may be in the notification centre.
    static SHOWN: Mutex<Vec<ToastNotification>> = Mutex::new(Vec::new());
    const KEPT: usize = 40;

    /// The name under which Windows files the application: that of its shortcut in the Start menu, set by the installer.
    fn identity(app: &AppHandle) -> HSTRING {
        HSTRING::from(app.config().identifier.as_str())
    }

    pub fn show(app: &AppHandle, notice: &Notice) -> Result<()> {
        let page = notice.page.as_deref();
        let toast = toast::draw(&notice.title, &notice.body, action(page), notice.tag, page.is_some(), notice.silent, sound(app, notice))?;
        let (app_, said) = (app.clone(), notice.clone());
        toast.Activated(&TypedEventHandler::new(move |_, asked: windows_api::core::Ref<'_, windows_api::core::IInspectable>| {
            let asked = asked.as_ref().and_then(|asked| asked.cast::<ToastActivatedEventArgs>().ok()?.Arguments().ok());
            match asked {
                Some(asked) if asked == "dismiss" => {}
                Some(asked) if asked == "later" => remind(&app_, said.clone()),
                _ => open(&app_, said.page.as_deref()),
            }
            Ok(())
        }))?;
        ToastNotificationManager::CreateToastNotifierWithId(&identity(app))?.Show(&toast)?;
        let mut shown = lock(&SHOWN);
        if shown.len() >= KEPT {
            shown.remove(0);
        }
        shown.push(toast);
        Ok(())
    }

    pub fn clear(app: &AppHandle) {
        lock(&SHOWN).clear();
        let _ = ToastNotificationManager::History().and_then(|history| history.ClearWithId(&identity(app)));
    }

    pub fn withdraw(app: &AppHandle, tag: &str) {
        let (tag, group) = (HSTRING::from(tag), HSTRING::from(toast::GROUP));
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
    use super::{LATER_LABEL, Notice, action, open, remind, sound};
    use mac_notification_sys::{MainButton, Notification, NotificationResponse, error::NotificationResult, get_bundle_identifier_or_default, set_application};
    use objc2::{class, msg_send, runtime::AnyObject};
    use tauri::AppHandle;

    #[allow(clippy::unnecessary_wraps)]
    pub fn show(app: &AppHandle, notice: &Notice) -> NotificationResult<()> {
        let (app, notice) = (app.clone(), notice.clone());
        // Its thread waits for the click, or for the notification to leave the notification centre.
        std::thread::spawn(move || {
            let mut notification = Notification::new();
            let choices = [action(notice.page.as_deref()), LATER_LABEL];
            // A click on the notification itself opens it, whatever its button.
            let button = if notice.page.is_some() { MainButton::DropdownActions("Options", &choices) } else { MainButton::SingleAction(choices[0]) };
            notification.title(&notice.title).message(&notice.body).main_button(button).close_button("Ignorer").wait_for_click(true);
            match sound(&app, &notice).filter(|_| !notice.silent) {
                Some("Default") => _ = notification.default_sound(),
                Some(name) => _ = notification.sound(name),
                None => {}
            }
            match notification.send() {
                Ok(NotificationResponse::ActionButton(chosen)) if chosen == LATER_LABEL => remind(&app, notice.clone()),
                Ok(NotificationResponse::Click | NotificationResponse::ActionButton(_)) => open(&app, notice.page.as_deref()),
                _ => {}
            }
        });
        Ok(())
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
    use super::{Notice, action, open, remind, sound};
    use tauri::AppHandle;

    pub fn show(_: &AppHandle, _: &Notice) -> Result<(), ()> {
        let _ = (action, open, remind, sound);
        Err(())
    }
    pub fn clear(_: &AppHandle) {}
    pub fn withdraw(_: &AppHandle, _: &str) {}
    pub fn identify(_: &str) {}
}

pub use system::{identify, withdraw};

/// Takes back what was said, and what was to be said again.
pub fn clear(app: &AppHandle) {
    ROUND.fetch_add(1, Ordering::Relaxed);
    system::clear(app);
}

/// False when the system refused it.
pub fn show(app: &AppHandle, notice: &Notice) -> bool {
    system::show(app, notice).is_ok()
}
