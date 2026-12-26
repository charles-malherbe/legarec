//! The menu of the icon itself, by a right click: the « Tâches » of the taskbar on Windows, the menu of the Dock on a Mac.
//! Each entry is a `legarec://` link: on Windows it works while the application is closed too.
use tauri::AppHandle;

const ENTRIES: [(&str, &str); 5] = [
    ("Rechercher", "legarec://rechercher"),
    ("Nouveau débiteur", "legarec://debiteurs/nouveau"),
    ("Écrire un e-mail", "legarec://ecrire"),
    ("Appels", "legarec://appels"),
    ("Relances", "legarec://relances"),
];

/// Without it, the application works all the same: a refusal of the system is not told.
pub fn build(app: &AppHandle) {
    system::build(app);
}

#[cfg(windows)]
mod system {
    use super::ENTRIES;
    use tauri::AppHandle;
    use windows_api::{
        Win32::{
            Storage::EnhancedStorage::PKEY_Title,
            System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance, StructuredStorage::PROPVARIANT},
            UI::Shell::{
                Common::{IObjectArray, IObjectCollection},
                DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW,
                PropertiesSystem::IPropertyStore,
                ShellLink,
            },
        },
        core::{HSTRING, Interface, Result},
    };

    pub fn build(app: &AppHandle) {
        let _ = write(&app.config().identifier);
    }

    fn write(identity: &str) -> Result<()> {
        let program = HSTRING::from(std::env::current_exe().unwrap_or_default().as_path());
        // SAFETY: COM is ready on this thread, that of the windows; each text lives until its call returns, which copies it.
        unsafe {
            let list: ICustomDestinationList = CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
            // The name under which the taskbar files the application (notices::identify).
            list.SetAppID(&HSTRING::from(identity))?;
            let mut slots = 0;
            let _removed: IObjectArray = list.BeginList(&raw mut slots)?;
            let tasks: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
            for (title, link) in ENTRIES {
                let task: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                task.SetPath(&program)?;
                task.SetArguments(&HSTRING::from(link))?;
                task.SetIconLocation(&program, 0)?;
                let properties: IPropertyStore = task.cast()?;
                properties.SetValue(&PKEY_Title, &PROPVARIANT::from(title))?;
                properties.Commit()?;
                tasks.AddObject(&task)?;
            }
            list.AddUserTasks(&tasks.cast::<IObjectArray>()?)?;
            list.CommitList()
        }
    }
}

#[cfg(target_os = "macos")]
mod system {
    use super::ENTRIES;
    use muda::{ContextMenu, Menu, MenuItem};
    use objc2::{
        class, ffi, msg_send,
        runtime::{AnyObject, Imp, Sel},
        sel,
    };
    use std::{
        ffi::c_void,
        ptr::null_mut,
        sync::atomic::{AtomicPtr, Ordering},
    };
    use tauri::AppHandle;

    /// Kept as long as the application runs: the Dock asks for it at each right click.
    static MENU: AtomicPtr<c_void> = AtomicPtr::new(null_mut());

    unsafe extern "C-unwind" fn dock_menu(_: *mut AnyObject, _: Sel, _: *mut AnyObject) -> *mut AnyObject {
        MENU.load(Ordering::Relaxed).cast()
    }

    /// The entries are told to the handler of the other menus (menus.rs), which follows a link as an entry of its own.
    pub fn build(_: &AppHandle) {
        let menu = Menu::new();
        for (title, link) in ENTRIES {
            let _ = menu.append(&MenuItem::with_id(link, title, true, None));
        }
        MENU.store(menu.ns_menu(), Ordering::Relaxed);
        std::mem::forget(menu);
        // SAFETY: on the main thread; the method has the signature that AppKit documents for `applicationDockMenu:`, and the
        // class of the delegate, made by tao, does not have it.
        unsafe {
            let app: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication];
            let delegate: *mut AnyObject = msg_send![app, delegate];
            if delegate.is_null() {
                return;
            }
            let method: Imp = std::mem::transmute::<unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> *mut AnyObject, Imp>(dock_menu);
            ffi::class_addMethod(ffi::object_getClass(delegate).cast_mut(), sel!(applicationDockMenu:), method, c"@@:@".as_ptr());
        }
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod system {
    pub fn build(_: &tauri::AppHandle) {
        let _ = super::ENTRIES;
    }
}
