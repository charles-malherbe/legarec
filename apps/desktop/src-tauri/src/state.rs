//! What the application keeps while it runs. Nothing of a debtor is written on the disk.
use crate::mail::{Line, Watched};
use legarec_core::{
    jar::Jar,
    notices::{Choices, Desk},
    readings::Readings,
    signals::{Call, Day, Unread},
    wire::Goal,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    path::PathBuf,
    sync::{Mutex, MutexGuard, PoisonError, atomic::AtomicBool},
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use tauri_plugin_updater::Update;
use tokio::sync::oneshot;

/// Kept from one start to the next: the switches of the menu, and who signs in here. Nothing else.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Preferences {
    /// Until it is turned off.
    pub do_not_disturb: bool,
    /// Until this time, in seconds.
    pub quiet_until: Option<u64>,
    pub notices: Choices,
    /// « Son des notifications » of the versions before 1.0.6, read once into `notices`.
    #[serde(skip_serializing)]
    pub sounds: Option<bool>,
    /// Each file asks where it goes, in place of « Téléchargements ».
    pub ask_where: bool,
    /// The « Identifiant » of whoever chose « Rester connecté », as typed.
    pub identifier: Option<String>,
    /// Minutes without activity before the lock screen: never more than the API allows.
    pub lock_after: u8,
    /// Legarec locks when the computer does.
    pub locks_with_computer: bool,
    /// The numbers of the day on the lock screen, and in a notification when Windows locks.
    pub lock_figures: bool,
    /// The widget: open whenever somebody is signed in, in front of the other windows, with its amounts, and where it was left.
    pub widget: bool,
    pub widget_on_top: bool,
    pub widget_amounts: bool,
    pub widget_at: Option<(i32, i32)>,
}

/// The API closes or locks a session by itself after this long.
pub const LONGEST: u8 = 30;

impl Preferences {
    /// « Ne pas déranger », now.
    pub fn quiet(&self) -> bool {
        self.do_not_disturb || self.quiet_until.is_some_and(|until| until > now())
    }
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            do_not_disturb: false,
            quiet_until: None,
            notices: Choices::default(),
            sounds: None,
            ask_where: false,
            identifier: None,
            lock_after: LONGEST,
            locks_with_computer: true,
            lock_figures: true,
            widget: false,
            widget_on_top: true,
            widget_amounts: false,
            widget_at: None,
        }
    }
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
    pub unread: Unread,
    pub read_at: Option<Instant>,
    pub call: Option<Call>,
    /// How many times the call changed: a timer closes the call it was started for, never a later one from the same number.
    pub calls: u64,
    /// A call answered here: its window stays open until its result.
    pub answered: bool,
    /// When 3CX last told of a number, in seconds: the settings of the calls say that it does.
    pub told_at: Option<u64>,
    /// The last reading of the counters: it outlives the lock, never the session.
    pub day: Option<Day>,
    /// Windows is locked, and was told what waits.
    pub away: bool,
}

impl Signals {
    /// The call that goes on, or none; what went on before is given back.
    pub fn turn(&mut self, call: Option<Call>) -> Option<Call> {
        self.calls += 1;
        std::mem::replace(&mut self.call, call)
    }
}

pub struct App {
    pub client: reqwest::Client,
    pub session: Mutex<Session>,
    pub signals: Mutex<Signals>,
    pub desk: Mutex<Desk>,
    pub preferences: Mutex<Preferences>,
    /// The files written since the start: only those may be opened or shown again, by their place here.
    pub files: Mutex<Vec<PathBuf>>,
    /// The readings a screen may still give up (`leave`).
    pub readings: Mutex<Readings<oneshot::Sender<()>>>,
    /// Whoever waits for the choice made in a menu of a right click; a new menu forgets the one before.
    pub menu: Mutex<Option<oneshot::Sender<String>>>,
    /// The lines to the personal mailboxes of whoever is signed in.
    pub mail: Mutex<Vec<Line>>,
    /// What is known of each of them, by address.
    pub watched: Mutex<BTreeMap<String, Watched>>,
    pub update: Mutex<Option<(Update, Option<Vec<u8>>)>>,
    pub told_still_active: Mutex<bool>,
    /// The page asked by a menu, a link or a notification, until the main window takes it: once signed in, at the latest.
    pub page: Mutex<Option<Goal>>,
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
            desk: Mutex::default(),
            preferences: Mutex::new(preferences),
            files: Mutex::default(),
            readings: Mutex::default(),
            menu: Mutex::default(),
            mail: Mutex::default(),
            watched: Mutex::default(),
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
