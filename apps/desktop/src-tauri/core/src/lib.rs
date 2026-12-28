//! What the desktop application decides without a window nor a network: the cookies of the session, the addresses it may
//! ask, the names of the files it writes, and what is worth telling. No dependency on Tauri: tested on any computer.
pub mod addresses;
pub mod files;
pub mod jar;
pub mod letters;
pub mod mailbox;
pub mod notices;
pub mod readings;
pub mod signals;
#[cfg(windows)]
pub mod toast;
pub mod updates;
pub mod wire;
