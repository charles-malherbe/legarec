//! The rules of the notifications (rewritten on 26/12/2026): what is new, where it is said, what is taken back. No system
//! here: `src/notices.rs` gives the decisions to Windows, to macOS or to the window of Legarec.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// What a notification is about: its icon, its group in the notification centre, and the choice made for it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Kind {
    Payment,
    Message,
    Deadline,
    Creditor,
    /// The mailbox of the firm.
    Email,
    /// « Mes messageries »
    OwnEmail,
    Call,
    #[default]
    #[serde(other)]
    System,
}

impl Kind {
    pub const ALL: [Self; 8] = [Self::Payment, Self::Message, Self::Deadline, Self::Creditor, Self::Email, Self::OwnEmail, Self::Call, Self::System];

    /// The name of its icon, and of its group.
    pub fn name(self) -> &'static str {
        match self {
            Self::Payment => "paiement",
            Self::Message => "message",
            Self::Deadline => "echeance",
            Self::Creditor => "creancier",
            Self::Email => "email",
            Self::OwnEmail => "boite",
            Self::Call => "appel",
            Self::System => "legarec",
        }
    }

    /// The title of its group in the notification centre.
    pub fn group(self) -> &'static str {
        match self {
            Self::Payment => "Paiements",
            Self::Message => "Réponses des débiteurs",
            Self::Deadline => "Échéances",
            Self::Creditor => "Créanciers",
            Self::Email => "Messagerie du cabinet",
            Self::OwnEmail => "Mes messageries",
            Self::Call => "Appels",
            Self::System => "Legarec",
        }
    }

    /// What it says when the names are hidden: nothing of a debtor, a creditor or an amount.
    fn plainly(self) -> &'static str {
        match self {
            Self::Payment => "Paiement reçu",
            Self::Message => "Réponse d’un débiteur",
            Self::Deadline => "Échéance à traiter",
            Self::Creditor => "Nouvelle d’un créancier",
            Self::Email => "Nouvel e-mail",
            Self::OwnEmail => "Nouveau message",
            Self::Call => "Appel reçu",
            Self::System => "Nouvelle notification",
        }
    }

    fn counted(self, count: usize) -> String {
        let (one, many) = match self {
            Self::Payment => ("paiement", "paiements"),
            Self::Message => ("réponse", "réponses"),
            Self::Deadline => ("échéance", "échéances"),
            Self::Creditor => ("créancier", "créanciers"),
            Self::Email => ("e-mail", "e-mails"),
            Self::OwnEmail => ("message", "messages"),
            Self::Call => ("appel", "appels"),
            Self::System => ("autre", "autres"),
        };
        format!("{count} {}", if count == 1 { one } else { many })
    }
}

/// How a kind is said on this computer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Way {
    #[default]
    Banner,
    /// Kept in the notification centre of the system, without a banner nor a sound.
    Centre,
    Off,
}

/// The minutes offered for « Plus tard ».
pub const DELAYS: [u16; 4] = [10, 30, 60, 180];

/// The choices made on this computer. What the API sends, to whom, stays in « Mon compte › Notifications ».
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Choices {
    /// The kinds that are not said by a banner.
    pub ways: BTreeMap<Kind, Way>,
    pub sound: bool,
    /// The names and the amounts are shown; hidden, a notification says its subject only.
    pub details: bool,
    pub later: u16,
}

impl Default for Choices {
    fn default() -> Self {
        // Its window already rang: what is left of a call is a trace.
        Self { ways: BTreeMap::from([(Kind::Call, Way::Centre)]), sound: true, details: true, later: DELAYS[0] }
    }
}

impl Choices {
    pub fn way(&self, kind: Kind) -> Way {
        self.ways.get(&kind).copied().unwrap_or_default()
    }

    /// A file changed by hand asks for nothing the screens do not offer.
    #[must_use]
    pub fn sound_of_mind(mut self) -> Self {
        if !DELAYS.contains(&self.later) {
            self.later = DELAYS[0];
        }
        self
    }
}

/// What the application is doing when something comes.
#[derive(Clone, Copy, Debug, Default)]
pub struct Moment {
    /// « Ne pas déranger », or a call followed here.
    pub quiet: bool,
    /// The main window has the keyboard.
    pub in_front: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Place {
    /// A banner of the system, and its notification centre.
    Banner,
    /// Its notification centre only.
    Centre,
    /// A card in the window of Legarec, which is looked at.
    Window,
    /// The bell of Legarec alone counts it.
    Bell,
}

/// Said once, in one place: never by the system over a window that says it too.
pub fn place(way: Way, moment: Moment) -> Place {
    match (way, moment) {
        (Way::Off, _) | (Way::Centre, Moment { in_front: true, .. }) | (_, Moment { quiet: true, in_front: true }) => Place::Bell,
        (Way::Banner, Moment { in_front: true, .. }) => Place::Window,
        (Way::Centre, _) | (_, Moment { quiet: true, .. }) => Place::Centre,
        (Way::Banner, _) => Place::Banner,
    }
}

/// A notification ready to be said.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    /// The next one with the same takes its place.
    pub id: String,
    pub kind: Kind,
    pub title: String,
    pub body: String,
    /// The page it opens; none, the main window.
    pub page: Option<String>,
    /// Those of the bell it tells of: opened or marked, they are read there too.
    pub reads: Vec<String>,
}

impl Notice {
    /// Without a name nor an amount, for a shared screen or a meeting.
    #[must_use]
    pub fn hidden(self) -> Self {
        // Those that count, and those of Legarec itself, name nobody.
        if self.reads.len() != 1 && self.kind != Kind::Call {
            return self;
        }
        Self { title: self.kind.plainly().into(), body: "Ouvrez Legarec pour en savoir plus.".into(), ..self }
    }

    /// « Ouvrir le dossier » for a case, « Ouvrir » for the rest.
    pub fn opens(&self) -> &'static str {
        if self.page.as_deref().is_some_and(|page| page.starts_with("/debiteurs/")) { "Ouvrir le dossier" } else { "Ouvrir" }
    }

    /// Its buttons, and the word each one sends back (`Act`).
    pub fn actions(&self) -> Vec<(&'static str, &'static str)> {
        let mut actions = vec![(self.opens(), "open")];
        if !self.reads.is_empty() {
            actions.push(("Marquer comme lue", "read"));
        }
        if self.page.is_some() {
            actions.push(("Plus tard", "later"));
        }
        actions
    }
}

/// What is done with a notification, wherever it shows.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Act {
    Open,
    Read,
    Later,
}

impl Act {
    /// The word of a button; a click beside them opens.
    pub fn of(word: &str) -> Self {
        match word {
            "read" => Self::Read,
            "later" => Self::Later,
            _ => Self::Open,
        }
    }
}

/// One of the bell, as `GET /staff/shell` gives it.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct Item {
    pub id: String,
    #[serde(default)]
    pub kind: Kind,
    pub text: String,
    #[serde(default)]
    pub meta: String,
    pub href: String,
    #[serde(default)]
    pub unread: bool,
}

/// Beyond these, one notification says how many there are.
const SAID: usize = 3;
/// The one that counts them.
pub const MANY: &str = "plusieurs";

/// What was said and may still be on a screen, and what is known already.
#[derive(Debug, Default)]
pub struct Desk {
    /// None until the first answer: what is there when the session opens is not new.
    known: Option<BTreeSet<String>>,
    /// Said, neither opened nor read since.
    out: BTreeMap<String, Notice>,
    /// « Plus tard »: in memory only, forgotten with the session.
    waiting: BTreeMap<String, Notice>,
}

/// What an answer of the API asks for.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Step {
    pub say: Vec<Notice>,
    pub withdraw: Vec<String>,
}

impl Desk {
    /// The bell as it is now: the new ones are said once each, those read elsewhere are taken back.
    pub fn read(&mut self, items: &[Item]) -> Step {
        let withdraw: Vec<String> = self
            .out
            .values()
            .filter(|notice| !notice.reads.is_empty() && !notice.reads.iter().any(|id| items.iter().any(|item| item.id == *id && item.unread)))
            // One that left the list is older than those it holds, not read.
            .filter(|notice| notice.reads.iter().all(|id| items.iter().any(|item| item.id == *id)))
            .map(|notice| notice.id.clone())
            .collect();
        for id in &withdraw {
            self.out.remove(id);
        }
        // Read since it was put off: it is not said again.
        self.waiting.retain(|_, notice| !items.iter().any(|item| !item.unread && notice.reads == [item.id.as_str()]));
        let first = self.known.is_none();
        let known = self.known.get_or_insert_default();
        let fresh: Vec<&Item> = items.iter().filter(|item| known.insert(item.id.clone()) && item.unread && !first).collect();
        let say = if fresh.len() > SAID { vec![counted(&fresh)] } else { fresh.into_iter().map(one).collect() };
        Step { say, withdraw }
    }

    /// It is on a screen, or in the notification centre.
    pub fn said(&mut self, notice: Notice) {
        self.waiting.remove(&notice.id);
        self.out.insert(notice.id.clone(), notice);
    }

    /// Opened or marked as read: it is no longer there.
    pub fn take(&mut self, id: &str) -> Option<Notice> {
        self.out.remove(id)
    }

    /// Put off: false when nothing has this name any more.
    pub fn put_off(&mut self, id: &str) -> bool {
        self.out.remove(id).map(|notice| self.waiting.insert(notice.id.clone(), notice)).is_some()
    }

    /// Its time has come; none when it was read, or the session closed meanwhile.
    pub fn due(&mut self, id: &str) -> Option<Notice> {
        self.waiting.remove(id)
    }

    /// Another person, or nobody.
    pub fn forget(&mut self) {
        *self = Self::default();
    }
}

fn one(item: &Item) -> Notice {
    Notice {
        id: item.id.clone(),
        kind: item.kind,
        title: item.text.clone(),
        body: item.meta.clone(),
        page: Some(item.href.clone()),
        reads: vec![item.id.clone()],
    }
}

/// « 5 nouvelles notifications », then « 3 paiements · 2 réponses ».
fn counted(items: &[&Item]) -> Notice {
    let parts = Kind::ALL.into_iter().filter_map(|kind| {
        let count = items.iter().filter(|item| item.kind == kind).count();
        (count > 0).then(|| kind.counted(count))
    });
    Notice {
        id: MANY.into(),
        kind: Kind::System,
        title: format!("{} nouvelles notifications", items.len()),
        body: parts.collect::<Vec<_>>().join(" · "),
        page: Some("/notifications".into()),
        // Opening the list reads none of them.
        reads: items.iter().map(|item| item.id.clone()).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: &str, kind: Kind, unread: bool) -> Item {
        Item { id: id.into(), kind, text: format!("texte {id}"), meta: "meta".into(), href: "/debiteurs/1".into(), unread }
    }
    fn ids(step: &Step) -> Vec<&str> {
        step.say.iter().map(|notice| notice.id.as_str()).collect()
    }

    #[test]
    fn says_each_one_once_and_nothing_at_the_start() {
        let mut desk = Desk::default();
        assert_eq!(desk.read(&[item("a", Kind::Payment, true)]), Step::default());
        let step = desk.read(&[item("b", Kind::Payment, true), item("c", Kind::Message, false), item("a", Kind::Payment, true)]);
        assert_eq!(ids(&step), ["b"]);
        assert_eq!(step.say[0].opens(), "Ouvrir le dossier");
        assert_eq!(desk.read(&[item("b", Kind::Payment, true)]), Step::default());
        desk.forget();
        assert_eq!(desk.read(&[item("z", Kind::Payment, true)]), Step::default());
    }

    #[test]
    fn counts_them_by_subject_when_they_are_many() {
        let mut desk = Desk::default();
        desk.read(&[]);
        let many = [
            item("1", Kind::Message, true),
            item("2", Kind::Payment, true),
            item("3", Kind::Payment, true),
            item("4", Kind::Payment, true),
            item("5", Kind::System, true),
        ];
        let step = desk.read(&many);
        assert_eq!(ids(&step), [MANY]);
        assert_eq!((step.say[0].title.as_str(), step.say[0].body.as_str()), ("5 nouvelles notifications", "3 paiements · 1 réponse · 1 autre"));
        assert_eq!(step.say[0].clone().hidden(), step.say[0]);
    }

    #[test]
    fn takes_back_what_was_read_elsewhere() {
        let mut desk = Desk::default();
        desk.read(&[]);
        for notice in desk.read(&[item("a", Kind::Payment, true), item("b", Kind::Payment, true)]).say {
            desk.said(notice);
        }
        assert_eq!(desk.read(&[item("a", Kind::Payment, false), item("b", Kind::Payment, true)]).withdraw, ["a"]);
        // Pushed out of a short list, it is not read for all that.
        assert_eq!(desk.read(&[item("c", Kind::Payment, false)]).withdraw, Vec::<String>::new());
        assert_eq!(desk.take("b").map(|notice| notice.reads), Some(vec!["b".to_owned()]));
        assert_eq!(desk.take("b"), None);
    }

    #[test]
    fn puts_one_off() {
        let mut desk = Desk::default();
        desk.read(&[]);
        for notice in desk.read(&[item("a", Kind::Payment, true), item("b", Kind::Payment, true)]).say {
            desk.said(notice);
        }
        assert!(desk.put_off("a") && desk.put_off("b") && !desk.put_off("b"));
        // Read meanwhile in the bell, « a » says nothing more.
        assert_eq!(desk.read(&[item("a", Kind::Payment, false), item("b", Kind::Payment, true)]), Step::default());
        assert_eq!((desk.due("a"), desk.due("b").map(|notice| notice.id)), (None, Some("b".to_owned())));
        assert_eq!(desk.due("b"), None);
    }

    #[test]
    fn offers_what_can_be_done() {
        let words = |notice: &Notice| notice.actions().into_iter().map(|(_, word)| word).collect::<Vec<_>>();
        assert_eq!(words(&one(&item("a", Kind::Payment, true))), ["open", "read", "later"]);
        assert_eq!(words(&Notice::default()), ["open"]);
        assert_eq!(["open", "read", "later", "autre"].map(Act::of), [Act::Open, Act::Read, Act::Later, Act::Open]);
    }

    #[test]
    fn says_it_in_one_place() {
        let at = |quiet, in_front| Moment { quiet, in_front };
        assert_eq!(
            [at(false, false), at(false, true), at(true, false), at(true, true)].map(|now| place(Way::Banner, now)),
            [Place::Banner, Place::Window, Place::Centre, Place::Bell]
        );
        assert_eq!([at(false, false), at(false, true), at(true, false)].map(|now| place(Way::Centre, now)), [Place::Centre, Place::Bell, Place::Centre]);
        assert_eq!([at(false, false), at(false, true)].map(|now| place(Way::Off, now)), [Place::Bell, Place::Bell]);
    }

    #[test]
    fn hides_the_names() {
        let notice = one(&item("a", Kind::Payment, true)).hidden();
        assert_eq!((notice.title.as_str(), notice.page.as_deref()), ("Paiement reçu", Some("/debiteurs/1")));
        assert!(!notice.body.contains("meta"));
    }

    #[test]
    fn keeps_the_choices_of_an_older_version() {
        let choices: Choices = serde_json::from_str(r#"{"ways":{"PAYMENT":"off"},"later":7}"#).expect("the choices");
        let choices = choices.sound_of_mind();
        assert_eq!((choices.way(Kind::Payment), choices.way(Kind::Message), choices.sound, choices.later), (Way::Off, Way::Banner, true, 10));
        assert_eq!(Choices::default().way(Kind::Call), Way::Centre);
        assert_eq!(serde_json::from_str::<Kind>(r#""NEW_ONE""#).expect("a kind"), Kind::System);
    }
}
