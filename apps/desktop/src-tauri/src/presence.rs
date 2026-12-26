//! Whoever leaves locks the computer: Legarec locks with it (26/12/2026), so that nothing of a debtor is there for whoever
//! opens it again. Each system says whether its screen is locked; the portal locks its session by the API, as « Verrouiller ».
use crate::{
    state::{App, lock},
    windows,
};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const LOOKED_AT_EVERY: Duration = Duration::from_secs(3);

pub fn watch(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut clock = tokio::time::interval(LOOKED_AT_EVERY);
        clock.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut told = false;
        loop {
            clock.tick().await;
            if !system::locked() {
                told = false;
                continue;
            }
            // A call followed here goes on, the computer locked or not: its result is awaited first.
            if !told && wanted(&app) {
                told = true;
                let _ = app.emit_to(windows::MAIN, "lock", ());
            }
        }
    });
}

fn wanted(app: &AppHandle) -> bool {
    let state = app.state::<App>();
    let chosen = lock(&state.preferences).locks_with_computer;
    let open = lock(&state.session).open;
    let calling = lock(&state.signals).answered;
    chosen && open && !calling
}

#[cfg(windows)]
mod system {
    use windows_api::{
        Win32::System::RemoteDesktop::{WTS_CURRENT_SESSION, WTSFreeMemory, WTSINFOEXW, WTSQuerySessionInformationW, WTSSessionInfoEx},
        core::PWSTR,
    };

    /// `WTS_SESSIONSTATE_LOCK`: its value on every Windows that Legarec runs on.
    const LOCKED: i32 = 0;

    pub fn locked() -> bool {
        let mut found = PWSTR::null();
        let mut length = 0;
        // SAFETY: the system writes a structure of the level asked, read once its length is checked, then given back.
        unsafe {
            if WTSQuerySessionInformationW(None, WTS_CURRENT_SESSION, WTSSessionInfoEx, &raw mut found, &raw mut length).is_err() || found.is_null() {
                return false;
            }
            let whole = usize::try_from(length).is_ok_and(|length| length >= size_of::<WTSINFOEXW>());
            let locked = whole && {
                let information = found.0.cast::<WTSINFOEXW>().read_unaligned();
                information.Level == 1 && information.Data.WTSInfoExLevel1.SessionFlags == LOCKED
            };
            WTSFreeMemory(found.0.cast());
            locked
        }
    }
}

#[cfg(target_os = "macos")]
mod system {
    use objc2::{class, msg_send, rc::autoreleasepool, runtime::AnyObject};

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGSessionCopyCurrentDictionary() -> *mut AnyObject;
    }

    pub fn locked() -> bool {
        // SAFETY: the dictionary is ours until released, and is an NSDictionary as well; nothing of it is kept.
        autoreleasepool(|_| unsafe {
            let session = CGSessionCopyCurrentDictionary();
            if session.is_null() {
                return false;
            }
            let key: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: c"CGSSessionScreenIsLocked".as_ptr()];
            let value: *mut AnyObject = msg_send![session, objectForKey: key];
            let locked: bool = !value.is_null() && msg_send![value, boolValue];
            let () = msg_send![session, release];
            locked
        })
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod system {
    pub fn locked() -> bool {
        false
    }
}
