//! The notifications of the system itself (24/12/2026): the notification centre of Windows, that of macOS, with the name and
//! the icon of Legarec. A click, or their button, opens the page they tell of. Signed out or locked, they are taken back.
use crate::windows;
use tauri::AppHandle;

pub struct Notice {
    pub title: String,
    pub body: String,
    /// The page a click opens; none, the main window.
    pub page: Option<String>,
    /// Kept in the notification centre without a sound nor a banner.
    pub silent: bool,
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

#[cfg(windows)]
mod system {
    use super::{Notice, action, open};
    use crate::state::lock;
    use std::sync::Mutex;
    use tauri::AppHandle;
    use windows_api::{
        Data::Xml::Dom::XmlDocument,
        Foundation::TypedEventHandler,
        UI::Notifications::{ToastActivatedEventArgs, ToastNotification, ToastNotificationManager},
        core::{HSTRING, Interface, Result},
    };

    /// Windows forgets what a click does once its notification is dropped: kept while it may be in the notification centre.
    static SHOWN: Mutex<Vec<ToastNotification>> = Mutex::new(Vec::new());
    const KEPT: usize = 40;

    /// The texts are set as text nodes, never written in the XML: a debtor may be called « <A & B> ».
    const PATTERN: &str = r#"<toast launch="open"><visual><binding template="ToastGeneric"><text/><text/></binding></visual><actions><action content="" arguments="open" activationType="foreground"/><action content="Ignorer" arguments="dismiss" activationType="system"/></actions></toast>"#;

    /// The name under which Windows files the application: that of its shortcut in the Start menu, set by the installer.
    fn identity(app: &AppHandle) -> HSTRING {
        HSTRING::from(app.config().identifier.as_str())
    }

    pub fn show(app: &AppHandle, notice: &Notice) -> Result<()> {
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(PATTERN))?;
        let texts = xml.GetElementsByTagName(&HSTRING::from("text"))?;
        for (at, text) in [(0, &notice.title), (1, &notice.body)] {
            texts.Item(at)?.AppendChild(&xml.CreateTextNode(&HSTRING::from(text.as_str()))?)?;
        }
        let button = xml.SelectSingleNode(&HSTRING::from("//action[@arguments='open']"))?;
        button.Attributes()?.GetNamedItem(&HSTRING::from("content"))?.SetInnerText(&HSTRING::from(action(notice.page.as_deref())))?;
        let toast = ToastNotification::CreateToastNotification(&xml)?;
        toast.SetSuppressPopup(notice.silent)?;
        let (app_, page) = (app.clone(), notice.page.clone());
        toast.Activated(&TypedEventHandler::new(move |_, asked: windows_api::core::Ref<'_, windows_api::core::IInspectable>| {
            let asked = asked.as_ref().and_then(|asked| asked.cast::<ToastActivatedEventArgs>().ok()?.Arguments().ok());
            if asked.is_none_or(|asked| asked != "dismiss") {
                open(&app_, page.as_deref());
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

    /// One icon in the taskbar and one name in the notifications, however the application was started.
    pub fn identify(name: &str) {
        use windows_api::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
        // SAFETY: the text lives until the call returns, which copies it.
        let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(name)) };
    }
}

#[cfg(target_os = "macos")]
mod system {
    use super::{Notice, action, open};
    use mac_notification_sys::{MainButton, Notification, NotificationResponse, error::NotificationResult, get_bundle_identifier_or_default, set_application};
    use objc2::{class, msg_send, runtime::AnyObject};
    use tauri::AppHandle;

    #[allow(clippy::unnecessary_wraps)]
    pub fn show(app: &AppHandle, notice: &Notice) -> NotificationResult<()> {
        let (app, title, body, page, silent) = (app.clone(), notice.title.clone(), notice.body.clone(), notice.page.clone(), notice.silent);
        // Its thread waits for the click, or for the notification to leave the notification centre.
        std::thread::spawn(move || {
            let mut notification = Notification::new();
            notification
                .title(&title)
                .message(&body)
                .main_button(MainButton::SingleAction(action(page.as_deref())))
                .close_button("Ignorer")
                .wait_for_click(true);
            if !silent {
                notification.default_sound();
            }
            if let Ok(NotificationResponse::Click | NotificationResponse::ActionButton(_)) = notification.send() {
                open(&app, page.as_deref());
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

    pub fn identify(name: &str) {
        let _ = set_application(name).or_else(|_| set_application(&get_bundle_identifier_or_default("Legarec")));
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod system {
    use super::{Notice, action, open};
    use tauri::AppHandle;

    pub fn show(_: &AppHandle, _: &Notice) -> Result<(), ()> {
        let _ = (action, open);
        Err(())
    }
    pub fn clear(_: &AppHandle) {}
    pub fn identify(_: &str) {}
}

pub use system::{clear, identify};

/// False when the system refused it.
pub fn show(app: &AppHandle, notice: &Notice) -> bool {
    system::show(app, notice).is_ok()
}
