//! What the native side says to the screens, and the lines of a menu they give it, in one place (28/12/2026). `wire.json`
//! holds samples of each, as serde writes them; the screens read the same file with their own schemas
//! (apps/desktop/src/native/wire.test.ts). A name changed on one side alone fails a test on both: the application is never
//! opened signed in before it is published, and a field read under another name says nothing.
use crate::{letters::Letter, notices::Choices};
use serde::{Deserialize, Serialize};

/// The head of an answer of the API, before its body: never `Set-Cookie`.
#[derive(Debug, Serialize)]
pub struct Head {
    pub status: u16,
    pub headers: Vec<(String, String)>,
}

/// What the screens show of the choices kept by this computer.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    pub do_not_disturb: bool,
    /// When it ends, in seconds; none, when it is turned off.
    pub quiet_until: Option<u64>,
    pub notices: Choices,
    pub startup: bool,
    pub lock_after: u8,
    pub locks_with_computer: bool,
    pub lock_figures: bool,
    pub widget: bool,
    pub widget_on_top: bool,
    pub widget_amounts: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct About {
    pub version: String,
    pub mac: bool,
    pub preferences: Shown,
    /// Whoever chose « Rester connecté » here last.
    pub identifier: Option<String>,
    /// Somebody may be signed in: the first answers are asked while the screens are read.
    pub signed_in: bool,
}

/// A file just written: its place among the others, and whether it went to « Téléchargements ».
#[derive(Debug, Serialize)]
pub struct Saved {
    pub id: usize,
    pub downloads: bool,
}

/// Where the main window is asked to go, with the message to write when a link brought one: never in the address.
#[derive(Clone, Debug, Serialize)]
pub struct Goal {
    pub page: String,
    pub letter: Option<Letter>,
}

/// The telephone of this computer, as its settings show it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Phone {
    /// The application that opens the numbers, by its name; none when the system has none.
    pub handler: Option<String>,
    /// Where Legarec is, for 3CX to start it; none where 3CX starts no program.
    pub program: Option<String>,
    /// When 3CX last told of a number, in seconds.
    pub told_at: Option<u64>,
}

/// What came of a number told by the extension.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Told {
    Case,
    Unknown,
    /// Signed out, locked, a role without calls, or an API that does not know the question yet.
    Refused,
}

/// The version to install.
#[derive(Debug, Serialize)]
pub struct Found {
    pub version: String,
}

/// How far its download is, in bytes.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Progress {
    pub received: usize,
    pub total: Option<u64>,
}

/// A line of a menu asked by a screen; without an identifier, a separator.
#[derive(Debug, Deserialize, Serialize)]
pub struct Entry {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub off: bool,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        mailbox::{Account, Card, Change, Count, Mailbox, Message, Outgoing, Piece, Row, Signature, Tried, Trouble},
        notices::{Act, Kind, Notice, Way},
        signals::{Call, Counts, Day, Source},
    };
    use serde_json::json;

    /// Checks a file of samples against what serde writes now; `LEGAREC_WIRE=1 cargo test` writes it afresh, after which the
    /// schemas of the screens are to be changed until their own test reads it.
    fn check(path: &str, samples: &serde_json::Value) {
        if std::env::var_os("LEGAREC_WIRE").is_some() {
            let text = serde_json::to_string_pretty(samples).expect("samples in JSON");
            std::fs::write(path, text + "\n").expect("the file of samples is written");
        }
        let kept = std::fs::read_to_string(path).expect("the file of samples; write it with LEGAREC_WIRE=1 cargo test");
        let kept: serde_json::Value = serde_json::from_str(&kept).expect("samples in JSON");
        assert_eq!(&kept, samples, "{path} is out of date: LEGAREC_WIRE=1 cargo test, then the schemas of apps/desktop/src/native/wire.ts");
    }

    fn shown() -> Shown {
        Shown {
            do_not_disturb: false,
            quiet_until: Some(1_798_000_000),
            notices: Choices { ways: [(Kind::Call, Way::Centre), (Kind::Email, Way::Off), (Kind::Payment, Way::Banner)].into(), ..Choices::default() },
            startup: true,
            lock_after: 15,
            locks_with_computer: true,
            lock_figures: true,
            widget: true,
            widget_on_top: false,
            widget_amounts: false,
        }
    }

    fn call(source: Source, siret: Option<&str>) -> Call {
        Call {
            case_id: "c-1042".into(),
            name: "Hélène Martin".into(),
            company: "Bâtiplus SARL".into(),
            phone: "01 02 03 04 05".into(),
            reference: "LG-2026-1042".into(),
            siret: siret.map(str::to_owned),
            creditor: "Atelier Dupré".into(),
            last: "Relance du 12/12/2026".into(),
            source,
        }
    }

    fn card() -> Card {
        Card {
            role: "Gestionnaire de créances".into(),
            phone: "01 87 88 02 98".into(),
            extension: "12".into(),
            postal: "20 avenue de Ségur, 75007 Paris".into(),
            siren: String::new(),
            main: "#002B74".into(),
            accent: "#C9A227".into(),
        }
    }
    fn signature() -> Signature {
        Signature { signature: "Camille Laurent\n06 00 00 00 00".into(), sign_replies: true }
    }

    /// « Mes messageries »: the account, its settings, a page of its inbox, a message, and what each server answered.
    fn mailbox() -> serde_json::Value {
        let account = Account {
            address: "camille.laurent@exemple.fr".into(),
            first_name: "Camille".into(),
            last_name: "LAURENT".into(),
            password: "un mot de passe".into(),
            imap: "imap.exemple.fr".into(),
            smtp: "smtp.exemple.fr".into(),
        };
        let shown = |card: Option<Card>| crate::mailbox::Shown {
            address: account.address.clone(),
            first_name: account.first_name.clone(),
            last_name: account.last_name.clone(),
            imap: account.imap.clone(),
            smtp: account.smtp.clone(),
            signature: signature(),
            card,
        };
        let change = |password: Option<&str>, card: Option<Card>| Change {
            first_name: "Camille".into(),
            last_name: "LAURENT".into(),
            imap: "imap.exemple.fr".into(),
            smtp: "smtp.exemple.fr".into(),
            password: password.map(str::to_owned),
            signature: signature(),
            card,
        };
        let row = |date: Option<i64>, unread: bool| Row {
            uid: 42,
            from: "Hélène Martin".into(),
            address: "helene@exemple.fr".into(),
            subject: "Dimanche midi".into(),
            date,
            unread,
        };
        let message = |date: Option<i64>, message_id: Option<&str>| Message {
            uid: 42,
            from: "Hélène Martin".into(),
            address: "helene@exemple.fr".into(),
            reply_to: "helene@exemple.fr".into(),
            to: "camille.laurent@exemple.fr".into(),
            subject: "Dimanche midi".into(),
            date,
            text: "Bonjour Camille,".into(),
            pieces: vec![Piece { name: "plan.pdf".into(), size: 184_000 }],
            message_id: message_id.map(str::to_owned),
        };
        let outgoing = |html: Option<&str>, in_reply_to: Option<&str>| Outgoing {
            to: "helene@exemple.fr".into(),
            subject: "Re: Dimanche midi".into(),
            text: "Entendu.".into(),
            in_reply_to: in_reply_to.map(str::to_owned),
            html: html.map(str::to_owned),
        };
        json!({
            "mailLogin": [account],
            "mailAccount": [shown(Some(Card { siren: "123456789".into(), ..card() })), shown(None)],
            "mailChange": [change(Some("un autre"), Some(card())), change(None, None)],
            "mailCount": [Count { address: "camille.laurent@exemple.fr".into(), unread: 2 }],
            "mailPage": [Mailbox { total: 42, rows: vec![row(Some(1_798_000_000), true), row(None, false)] }],
            "mailMessage": [message(Some(1_798_000_000), Some("x@exemple.fr")), message(None, None)],
            "mailOutgoing": [outgoing(Some("<p>Entendu.</p>"), Some("x@exemple.fr")), outgoing(None, None)],
            "tried": [Tried::default(), Tried { imap: Some(Trouble::Refused), smtp: Some(Trouble::Unreachable) }],
            "trouble": [Trouble::Unreachable, Trouble::Refused, Trouble::Failed, Trouble::TooLarge, Trouble::Invalid],
        })
    }

    #[test]
    fn says_what_the_screens_read() {
        let kinds = [Kind::Payment, Kind::Message, Kind::Deadline, Kind::Creditor, Kind::Email, Kind::OwnEmail, Kind::Call, Kind::System];
        let notice = |kind: Kind, page: Option<&str>| Notice {
            id: "n-1".into(),
            kind,
            title: "Paiement reçu".into(),
            body: "Bâtiplus SARL · 1 250.00 €".into(),
            page: page.map(str::to_owned),
            reads: vec!["n-1".into()],
        };
        let counts = Counts { reminders_today: Some(7), unread_emails: Some(3), call_queue: Some(24), unread_sms: None, litigation_urgent: Some(1) };
        let mut samples = json!({
            "head": [Head { status: 200, headers: vec![("content-type".into(), "application/json".into())] }],
            "about": [
                About { version: "1.0.10".into(), mac: false, preferences: shown(), identifier: Some("camille.laurent".into()), signed_in: true },
                About { version: "1.0.10".into(), mac: true, preferences: Shown { quiet_until: None, ..shown() }, identifier: None, signed_in: false },
            ],
            "preferences": [shown()],
            "choices": [Choices::default(), shown().notices],
            "saved": [Saved { id: 0, downloads: true }],
            "goal": [
                Goal { page: "/relances".into(), letter: None },
                Goal { page: "/e-mails".into(), letter: Some(Letter { to: "contact@exemple.fr".into(), subject: "Dossier".into(), text: "Bonjour,".into() }) },
            ],
            "phone": [
                Phone { handler: Some("3CX".into()), program: Some("C:\\Users\\Accueil\\AppData\\Local\\Legarec\\Legarec.exe".into()), told_at: Some(1_798_000_000) },
                Phone { handler: None, program: None, told_at: None },
            ],
            "told": [Told::Case, Told::Unknown, Told::Refused],
            "found": [Found { version: "1.0.11".into() }],
            "progress": [Progress { received: 1024, total: Some(4096) }, Progress { received: 1024, total: None }],
            "entry": [Entry { id: "open".into(), label: "Ouvrir".into(), off: false }, Entry { id: String::new(), label: String::new(), off: false }],
            "call": [call(Source::Pbx, Some("12345678900012")), call(Source::Extension, None), call(Source::Placed, None)],
            "lockedDay": [Day::new(counts, 1_798_000_000)],
            "notice": kinds.iter().map(|kind| notice(*kind, Some("/paiements"))).chain([notice(Kind::System, None)]).collect::<Vec<_>>(),
        });
        if let (Some(all), serde_json::Value::Object(mail)) = (samples.as_object_mut(), mailbox()) {
            all.extend(mail);
        }
        check(concat!(env!("CARGO_MANIFEST_DIR"), "/wire.json"), &samples);
    }

    /// What the screens send comes back as it left: a line of a menu, a call placed from a case, the choices of the notifications.
    #[test]
    fn reads_what_the_screens_send() {
        let entry: Entry = serde_json::from_value(json!({ "id": "open", "label": "Ouvrir" })).expect("a line without « off »");
        assert!(!entry.off);
        let placed =
            json!({ "caseId": "c-1", "name": "A", "company": "B", "phone": "+33102030405", "reference": "R", "creditor": "C", "last": "", "source": "placed" });
        let placed: Call = serde_json::from_value(placed).expect("a call without a SIRET");
        assert_eq!((placed.source, placed.siret), (Source::Placed, None));
        let choices: Choices =
            serde_json::from_value(json!({ "ways": { "CALL": "centre", "EMAIL": "off" }, "sound": false, "details": true, "later": 30 })).expect("choices");
        assert_eq!((choices.way(Kind::Email), choices.sound, choices.later), (Way::Off, false, 30));
        for (word, act) in [("open", Act::Open), ("read", Act::Read), ("later", Act::Later)] {
            assert_eq!(serde_json::from_value::<Act>(json!(word)).ok(), Some(act));
        }
        let change = json!({ "firstName": "Camille", "lastName": "LAURENT", "imap": "imap.exemple.fr", "smtp": "smtp.exemple.fr", "password": null, "signature": "C.", "signReplies": true, "card": null });
        let change: Change = serde_json::from_value(change).expect("a change without a password nor a card");
        assert_eq!((change.signature.signature.as_str(), change.signature.sign_replies, change.password, change.card.is_none()), ("C.", true, None, true));
        let outgoing: Outgoing =
            serde_json::from_value(json!({ "to": "a@b.fr", "subject": "S", "text": "T", "html": null, "inReplyTo": null })).expect("a plain message");
        assert_eq!((outgoing.html, outgoing.in_reply_to), (None, None));
    }

    /// What the vault kept before a field existed is still read, and what is not a signature is refused.
    #[test]
    fn keeps_reading_what_was_kept() {
        let kept: Card = serde_json::from_value(json!({ "role": "", "phone": "", "extension": "", "postal": "", "main": "#002B74", "accent": "#C9A227" }))
            .expect("a card kept before the SIREN");
        assert!(kept.is_valid() && kept.siren.is_empty());
        assert!(!Card { main: "bleu".into(), ..card() }.is_valid());
        assert!(!Signature { signature: "a\u{7}".into(), sign_replies: false }.is_valid());
        assert!(signature().is_valid());
        assert!(serde_json::from_value::<Signature>(json!({})).is_ok_and(|none| none.signature.is_empty() && !none.sign_replies));
    }
}
