//! The arrangements of windows that Windows 11 offers over a button « Agrandir ». It looks for that button in the title bar of
//! the system, and ours is drawn by the page: a window that paints nothing lies over it and answers « this is the button », as
//! Windows Terminal does. The page is told what the mouse does there, and draws it.
use std::ffi::c_void;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use windows_api::{
    Win32::{
        Foundation::{HINSTANCE, HWND, LPARAM, LRESULT, WPARAM},
        System::LibraryLoader::GetModuleHandleW,
        UI::{
            Input::KeyboardAndMouse::{TME_LEAVE, TME_NONCLIENT, TRACKMOUSEEVENT, TrackMouseEvent},
            WindowsAndMessaging::{
                CREATESTRUCTW, CreateWindowExW, DefWindowProcW, FindWindowExW, GWLP_USERDATA, GetParent, GetWindowLongPtrW, HTMAXBUTTON, HWND_TOP, IsZoomed,
                PostMessageW, RegisterClassExW, SC_MAXIMIZE, SC_RESTORE, SWP_NOACTIVATE, SWP_SHOWWINDOW, SetWindowLongPtrW, SetWindowPos, WM_CREATE,
                WM_NCDESTROY, WM_NCHITTEST, WM_NCLBUTTONDBLCLK, WM_NCLBUTTONDOWN, WM_NCLBUTTONUP, WM_NCMOUSELEAVE, WM_NCMOUSEMOVE, WM_SYSCOMMAND, WNDCLASSEXW,
                WS_CHILD, WS_CLIPSIBLINGS, WS_EX_NOREDIRECTIONBITMAP,
            },
        },
    },
    core::{PCWSTR, w},
};

const CLASS: PCWSTR = w!("LEGAREC_MAXIMIZE");
/// The first version of Windows 11. Before it, the button of the page does everything itself.
const WINDOWS_11: u32 = 22000;

/// What the window over the button remembers.
struct Button {
    app: AppHandle,
    label: String,
    seen: &'static str,
}

/// Lies over the button, at its place in the window, in pixels of the screen.
pub fn place(window: &WebviewWindow, [x, y, width, height]: [i32; 4]) {
    if windows_version::OsVersion::current().build < WINDOWS_11 {
        return;
    }
    let asked = window.clone();
    // A window belongs to the thread that makes it.
    let _ = window.run_on_main_thread(move || {
        let Ok(parent) = asked.hwnd() else { return };
        // SAFETY: on the thread of the windows, with a window that lives; a refusal leaves the button of the page alone.
        unsafe {
            let known = FindWindowExW(Some(parent), None, CLASS, None).ok();
            let Some(over) = known.or_else(|| create(&asked, parent)) else { return };
            let _ = SetWindowPos(over, Some(HWND_TOP), x, y, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
        }
    });
}

unsafe fn create(window: &WebviewWindow, parent: HWND) -> Option<HWND> {
    // SAFETY: the class is told once, a second time is refused without harm; the box goes to the window, which drops it.
    unsafe {
        let program = HINSTANCE(GetModuleHandleW(None).ok()?.0);
        let class = WNDCLASSEXW {
            cbSize: u32::try_from(size_of::<WNDCLASSEXW>()).ok()?,
            lpfnWndProc: Some(answer),
            hInstance: program,
            lpszClassName: CLASS,
            ..WNDCLASSEXW::default()
        };
        RegisterClassExW(&raw const class);
        let button = Box::into_raw(Box::new(Button { app: window.app_handle().clone(), label: window.label().to_owned(), seen: "" }));
        let style = WS_CHILD | WS_CLIPSIBLINGS;
        let made = CreateWindowExW(WS_EX_NOREDIRECTIONBITMAP, CLASS, None, style, 0, 0, 0, 0, Some(parent), None, Some(program), Some(button as *const c_void));
        if made.is_err() {
            drop(Box::from_raw(button));
        }
        made.ok()
    }
}

/// Tells the page, once for each change: nothing, « hover » or « press ».
unsafe fn tell(over: HWND, seen: &'static str) -> bool {
    // SAFETY: the pointer is that of `create`, on the only thread that uses it, until `WM_NCDESTROY`.
    let Some(button) = (unsafe { (GetWindowLongPtrW(over, GWLP_USERDATA) as *mut Button).as_mut() }) else { return false };
    if button.seen == seen {
        return false;
    }
    button.seen = seen;
    let _ = button.app.emit_to(button.label.as_str(), "maximize", seen);
    true
}

unsafe extern "system" fn answer(over: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    // SAFETY: called by the system with a window of this class; `lparam` of `WM_CREATE` is what `create` gave.
    unsafe {
        match message {
            WM_CREATE => {
                let given = lparam.0 as *const CREATESTRUCTW;
                SetWindowLongPtrW(over, GWLP_USERDATA, (*given).lpCreateParams as isize);
            }
            WM_NCHITTEST => return LRESULT(HTMAXBUTTON as isize),
            WM_NCMOUSEMOVE => {
                let pressed = (GetWindowLongPtrW(over, GWLP_USERDATA) as *const Button).as_ref().is_some_and(|button| button.seen == "press");
                if !pressed && tell(over, "hover") {
                    let mut wanted = TRACKMOUSEEVENT {
                        cbSize: u32::try_from(size_of::<TRACKMOUSEEVENT>()).unwrap_or_default(),
                        dwFlags: TME_LEAVE | TME_NONCLIENT,
                        hwndTrack: over,
                        dwHoverTime: 0,
                    };
                    let _ = TrackMouseEvent(&raw mut wanted);
                }
            }
            WM_NCMOUSELEAVE => {
                tell(over, "");
            }
            // Pressed then released on it: never at the first half of a click, as the system itself.
            WM_NCLBUTTONDOWN | WM_NCLBUTTONDBLCLK => {
                tell(over, "press");
                return LRESULT(0);
            }
            WM_NCLBUTTONUP => {
                if tell(over, "")
                    && let Ok(parent) = GetParent(over)
                {
                    let command = if IsZoomed(parent).as_bool() { SC_RESTORE } else { SC_MAXIMIZE };
                    let _ = PostMessageW(Some(parent), WM_SYSCOMMAND, WPARAM(command as usize), LPARAM(0));
                }
                return LRESULT(0);
            }
            WM_NCDESTROY => {
                let button = SetWindowLongPtrW(over, GWLP_USERDATA, 0) as *mut Button;
                if !button.is_null() {
                    drop(Box::from_raw(button));
                }
            }
            _ => {}
        }
        DefWindowProcW(over, message, wparam, lparam)
    }
}
