//! The telephone of this computer (26/12/2026): which application takes the numbers, and what 3CX needs to tell Legarec of the
//! one that rings. The licence of 4 extensions gives no API: everything goes through the two applications, side by side.
use crate::{
    signals::{self, Told},
    state::{App, lock},
};
use legarec_core::addresses::is_phone;
use serde::Serialize;
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Phone {
    /// The application that opens the numbers, by its name; none when the system has none.
    handler: Option<String>,
    /// Where Legarec is, for 3CX to start it; none where 3CX starts no program.
    program: Option<String>,
    /// When 3CX last told of a number, in seconds.
    told_at: Option<u64>,
}

#[tauri::command]
pub async fn phone(app: AppHandle) -> Phone {
    let program = cfg!(windows).then(std::env::current_exe).and_then(Result::ok).map(|path| path.display().to_string());
    Phone { handler: system::handler(), program, told_at: lock(&app.state::<App>().signals).told_at }
}

/// « Essayer »: what happens when this number rings, without 3CX.
#[tauri::command]
pub async fn try_call(app: AppHandle, phone: String) -> Told {
    if is_phone(&phone) { signals::told(&app, &phone).await } else { Told::Refused }
}

/// The page of the system where a person chooses the application of the numbers. A Mac has none of its own.
#[tauri::command]
pub fn choose_phone_app(app: AppHandle) {
    #[cfg(windows)]
    {
        use tauri_plugin_opener::OpenerExt;
        let _ = app.opener().open_url("ms-settings:defaultapps", None::<&str>);
    }
    let _ = app;
}

#[cfg(windows)]
mod system {
    use windows_api::{
        Win32::UI::Shell::{ASSOCF_IS_PROTOCOL, ASSOCSTR_FRIENDLYAPPNAME, AssocQueryStringW},
        core::{PCWSTR, PWSTR, w},
    };

    pub fn handler() -> Option<String> {
        let mut name = [0u16; 260];
        let mut length = u32::try_from(name.len()).ok()?;
        // SAFETY: the text is written in `name`, whose length is given, and not kept by the system.
        unsafe { AssocQueryStringW(ASSOCF_IS_PROTOCOL, ASSOCSTR_FRIENDLYAPPNAME, w!("tel"), PCWSTR::null(), Some(PWSTR(name.as_mut_ptr())), &raw mut length) }
            .ok()
            .ok()?;
        let end = name.iter().position(|unit| *unit == 0).unwrap_or(name.len());
        Some(String::from_utf16_lossy(&name[..end])).filter(|name| !name.trim().is_empty())
    }
}

#[cfg(target_os = "macos")]
mod system {
    use objc2::{class, msg_send, runtime::AnyObject};
    use std::ffi::{CStr, c_char};

    pub fn handler() -> Option<String> {
        // SAFETY: Foundation and AppKit take and give these objects; the text is copied before anything is released.
        let name = unsafe {
            let text: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: c"tel:0".as_ptr()];
            let url: *mut AnyObject = msg_send![class!(NSURL), URLWithString: text];
            let workspace: *mut AnyObject = msg_send![class!(NSWorkspace), sharedWorkspace];
            let found: *mut AnyObject = msg_send![workspace, URLForApplicationToOpenURL: url];
            if found.is_null() {
                return None;
            }
            let name: *mut AnyObject = msg_send![found, lastPathComponent];
            let bytes: *const c_char = msg_send![name, UTF8String];
            if bytes.is_null() {
                return None;
            }
            CStr::from_ptr(bytes).to_string_lossy().into_owned()
        };
        Some(name.trim_end_matches(".app").to_owned())
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod system {
    pub fn handler() -> Option<String> {
        None
    }
}
