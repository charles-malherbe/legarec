//! What the application keeps while it runs. Nothing of a debtor is written on the disk.
use legarec_core::{
    jar::Jar,
    signals::{Call, Seen},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Mutex, MutexGuard, PoisonError, atomic::AtomicBool},
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use tauri_plugin_updater::Update;

/// Kept from one start to the next: two switches of the menu, nothing else.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
pub struct Preferences {
    #[serde(default)]
    pub do_not_disturb: bool,
}

#[derive(Default)]
pub struct Session {
    pub jar: Jar,
    /// What the system keeps now, so that it is asked only when it changes.
    pub kept: Jar,
    /// The API answers this session: calls and notifications are asked for.
    pub open: bool,
    /// This role handles no call: the API refuses to say which one rings.
    pub no_calls: bool,
}

#[derive(Default)]
pub struct Signals {
    pub seen: Seen,
    pub read_at: Option<Instant>,
    pub call: Option<Call>,
    /// A call answered here: its window stays open until its result.
    pub answered: bool,
}

pub struct App {
    pub client: reqwest::Client,
    pub session: Mutex<Session>,
    pub signals: Mutex<Signals>,
    pub preferences: Mutex<Preferences>,
    /// The files written since the start, by the name shown: only those may be opened again.
    pub files: Mutex<HashMap<String, PathBuf>>,
    pub update: Mutex<Option<(Update, Option<Vec<u8>>)>>,
    pub told_still_active: Mutex<bool>,
    /// The page asked by a menu, a link or a notification, until the main window takes it: once signed in, at the latest.
    pub page: Mutex<Option<String>>,
    /// The main window, then the quick search, asked for before their first screen was drawn: shown as soon as it is.
    pub main_awaited: AtomicBool,
    pub search_awaited: AtomicBool,
}

impl App {
    pub fn new(client: reqwest::Client, jar: Jar, preferences: Preferences) -> Self {
        Self {
            client,
            session: Mutex::new(Session { kept: jar.clone(), jar, ..Session::default() }),
            signals: Mutex::default(),
            preferences: Mutex::new(preferences),
            files: Mutex::default(),
            update: Mutex::default(),
            told_still_active: Mutex::default(),
            page: Mutex::default(),
            main_awaited: AtomicBool::default(),
            search_awaited: AtomicBool::default(),
        }
    }
}

/// A panic elsewhere must not close the session of everyone: the value is still the last one written.
pub fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|since| since.as_secs()).unwrap_or_default()
}
