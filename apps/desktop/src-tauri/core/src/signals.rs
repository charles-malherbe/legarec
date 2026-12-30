//! What the API says while nobody looks: the counters of the icon, the e-mails just received and the ringing call.
use crate::notices::Item;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
pub struct Shell {
    pub counts: Counts,
    #[serde(default)]
    pub notifications: Vec<Item>,
}
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Counts {
    #[serde(default)]
    pub reminders_today: Option<u32>,
    #[serde(default)]
    pub unread_emails: Option<u32>,
    #[serde(default)]
    pub call_queue: Option<u32>,
    #[serde(default)]
    pub unread_sms: Option<u32>,
    #[serde(default)]
    pub litigation_urgent: Option<u32>,
}

/// The last reading of the counters, kept behind the lock screen: numbers alone, and their time in seconds.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Day {
    pub reminders_today: u32,
    pub call_queue: u32,
    pub unread_emails: u32,
    pub unread_sms: u32,
    pub litigation_urgent: u32,
    pub at: u64,
}

impl Day {
    pub fn new(counts: Counts, at: u64) -> Self {
        Self {
            reminders_today: counts.reminders_today.unwrap_or_default(),
            call_queue: counts.call_queue.unwrap_or_default(),
            unread_emails: counts.unread_emails.unwrap_or_default(),
            unread_sms: counts.unread_sms.unwrap_or_default(),
            litigation_urgent: counts.litigation_urgent.unwrap_or_default(),
            at,
        }
    }

    /// « 7 relances · 1 e-mail non lu »: what waits, for the notification of a locked Windows. Nothing when nothing does.
    pub fn told(self) -> Option<String> {
        let lines = [
            (self.reminders_today, "relance", "relances"),
            (self.call_queue, "appel en file", "appels en file"),
            (self.unread_emails, "e-mail non lu", "e-mails non lus"),
            (self.unread_sms, "SMS non lu", "SMS non lus"),
            (self.litigation_urgent, "contentieux urgent", "contentieux urgents"),
        ];
        let said: Vec<String> =
            lines.into_iter().filter(|(count, ..)| *count > 0).map(|(count, one, many)| format!("{count} {}", if count == 1 { one } else { many })).collect();
        (!said.is_empty()).then(|| said.join(" · "))
    }
}

/// The messages of a mailbox, from the count of those not read: how many came that nobody has seen yet. Nothing the first time.
#[derive(Debug, Default)]
pub struct Unread {
    last: Option<u32>,
    waiting: u32,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Mail {
    Same,
    /// Some came: as many wait in all.
    Came(u32),
    /// Those told of were read since.
    Read,
}

impl Unread {
    /// `looking`: the mailbox is on screen, in front. What comes is seen there.
    pub fn count(&mut self, unread: u32, looking: bool) -> Mail {
        let Some(before) = self.last.replace(unread) else { return Mail::Same };
        let was = self.waiting;
        self.waiting = if looking {
            0
        } else if unread >= before {
            was.saturating_add(unread - before)
        } else {
            was.saturating_sub(before - unread)
        };
        match self.waiting {
            waiting if waiting > was => Mail::Came(waiting),
            0 if was > 0 => Mail::Read,
            _ => Mail::Same,
        }
    }

    pub fn waiting(&self) -> u32 {
        self.waiting
    }

    pub fn forget(&mut self) {
        *self = Self::default();
    }
}

#[derive(Debug, Deserialize)]
pub struct Incoming {
    pub call: Option<Call>,
}
/// Who told of a call: it says what Legarec can do with it.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    /// The API of 3CX, with its licence of 8 extensions: Legarec answers and hangs up.
    #[default]
    Pbx,
    /// The application of 3CX on this computer, which starts Legarec with the number: answered in 3CX.
    Extension,
    /// Placed from a case.
    Placed,
}
/// A call, as `GET /staff/calls/incoming` gives it.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Call {
    pub case_id: String,
    pub name: String,
    pub company: String,
    pub phone: String,
    pub reference: String,
    #[serde(default)]
    pub siret: Option<String>,
    pub creditor: String,
    pub last: String,
    #[serde(default)]
    pub source: Source,
}
impl Call {
    /// No case has this number, among those this person reads.
    pub fn unknown(number: &str) -> Self {
        Self {
            case_id: String::new(),
            name: String::new(),
            company: String::new(),
            phone: number.to_owned(),
            reference: String::new(),
            siret: None,
            creditor: String::new(),
            last: String::new(),
            source: Source::Extension,
        }
    }
}

/// « 7 », « 99+ »: what the icon says of the reminders of the day; nothing at zero.
pub fn badge(count: u32) -> Option<String> {
    match count {
        0 => None,
        1..=99 => Some(count.to_string()),
        _ => Some("99+".to_owned()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn says_the_emails_that_came() {
        let mut unread = Unread::default();
        assert_eq!(
            [12, 12, 14, 15, 9, 10].map(|count| unread.count(count, false)),
            [Mail::Same, Mail::Same, Mail::Came(2), Mail::Came(3), Mail::Read, Mail::Came(1)]
        );
        unread.forget();
        assert_eq!(unread.count(30, false), Mail::Same);
    }

    #[test]
    fn says_nothing_of_what_is_seen() {
        let mut unread = Unread::default();
        assert_eq!([3, 4, 6].map(|count| unread.count(count, true)), [Mail::Same, Mail::Same, Mail::Same]);
        assert_eq!(unread.count(7, false), Mail::Came(1));
        assert_eq!((unread.count(7, true), unread.waiting()), (Mail::Read, 0));
    }

    #[test]
    fn reads_the_answers_of_the_api() {
        let shell: Shell = serde_json::from_str(
            r#"{"creditors":[],"counts":{"remindersToday":7,"callQueue":24},"notifications":[{"id":"n","kind":"PAYMENT","text":"t","meta":"m","href":"/debiteurs/1","unread":true}],"recentCases":[]}"#,
        )
        .expect("the shell");
        assert_eq!(shell.counts.reminders_today, Some(7));
        assert_eq!(shell.notifications.len(), 1);
        assert!(serde_json::from_str::<Incoming>(r#"{"call":null}"#).expect("no call").call.is_none());
        let ringing = r#"{"call":{"caseId":"1","name":"n","company":"c","phone":"p","reference":"r","creditor":"k","last":"l"}}"#;
        assert_eq!(serde_json::from_str::<Incoming>(ringing).expect("a call").call.map(|call| (call.case_id, call.source)), Some(("1".into(), Source::Pbx)));
        let placed = ringing.replace(r#""last":"l""#, r#""last":"l","source":"placed""#);
        assert_eq!(serde_json::from_str::<Incoming>(&placed).expect("a call").call.map(|call| call.source), Some(Source::Placed));
    }

    #[test]
    fn tells_what_waits_in_numbers_alone() {
        let shell: Shell = serde_json::from_str(r#"{"counts":{"remindersToday":7,"callQueue":1,"unreadEmails":3,"litigationUrgent":2}}"#).expect("the shell");
        let day = Day::new(shell.counts, 12);
        assert_eq!(day.told().as_deref(), Some("7 relances · 1 appel en file · 3 e-mails non lus · 2 contentieux urgents"));
        assert_eq!(serde_json::to_value(day).expect("the day")["unreadSms"], 0);
        assert_eq!(Day::new(Counts::default(), 12).told(), None);
    }

    #[test]
    fn counts_on_the_icon() {
        assert_eq!(badge(0), None);
        assert_eq!(badge(7).as_deref(), Some("7"));
        assert_eq!(badge(120).as_deref(), Some("99+"));
    }
}
