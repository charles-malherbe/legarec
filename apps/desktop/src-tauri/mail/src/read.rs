//! The inbox: its messages a page at a time, one of them with its text, and the files it brings.
use crate::Trouble;
use imap::{
    Client, Error, Session,
    types::{Fetch, Flag},
};
use imap_proto::NameAttribute;
use mail_parser::{Address, MessageParser, MimeHeaders};
use serde::Serialize;
use std::io::{Read, Write};

/// Messages of a page.
const PAGE: u32 = 30;
/// A message larger than this stays with the provider.
const LARGEST: u32 = 40 * 1024 * 1024;
const LONGEST_TEXT: usize = 200_000;
const HEAD: &str = "(UID FLAGS RFC822.SIZE BODY.PEEK[HEADER])";

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    pub uid: u32,
    pub from: String,
    pub address: String,
    pub subject: String,
    /// In seconds, as the message says it.
    pub date: Option<i64>,
    pub unread: bool,
}

/// A page of the inbox, the latest first.
#[derive(Debug, Serialize)]
pub struct Mailbox {
    pub total: u32,
    pub rows: Vec<Row>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Piece {
    pub name: String,
    pub size: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub uid: u32,
    pub from: String,
    pub address: String,
    /// Where an answer goes: « Répondre à » when the message asks for it.
    pub reply_to: String,
    pub to: String,
    pub subject: String,
    pub date: Option<i64>,
    pub text: String,
    pub pieces: Vec<Piece>,
    pub message_id: Option<String>,
}

pub struct Inbox<T: Read + Write> {
    session: Session<T>,
}

fn trouble(error: &Error) -> Trouble {
    match error {
        Error::Io(_) | Error::ConnectionLost | Error::Bye(_) => Trouble::Unreachable,
        _ => Trouble::Failed,
    }
}

impl<T: Read + Write> Inbox<T> {
    pub fn sign_in(stream: T, address: &str, password: &str) -> Result<Self, Trouble> {
        let mut client = Client::new(stream);
        client.read_greeting().map_err(|error| trouble(&error))?;
        let session = client.login(address, password).map_err(|(error, _)| match error {
            Error::No(_) | Error::Bad(_) => Trouble::Refused,
            other => trouble(&other),
        })?;
        Ok(Self { session })
    }

    /// `page` 1: the latest messages.
    pub fn page(&mut self, page: u32) -> Result<Mailbox, Trouble> {
        let total = self.session.select("INBOX").map_err(|error| trouble(&error))?.exists;
        let last = total.saturating_sub(page.saturating_sub(1).saturating_mul(PAGE));
        if last == 0 {
            return Ok(Mailbox { total, rows: Vec::new() });
        }
        let first = last.saturating_sub(PAGE - 1).max(1);
        let found = self.session.fetch(format!("{first}:{last}"), HEAD).map_err(|error| trouble(&error))?;
        let mut rows: Vec<(u32, Row)> = found.iter().filter_map(|item| Some((item.message, row(item)?))).collect();
        rows.sort_by_key(|(place, _)| std::cmp::Reverse(*place));
        Ok(Mailbox { total, rows: rows.into_iter().map(|(_, row)| row).collect() })
    }

    /// How many messages of the inbox are not read.
    pub fn unread(&mut self) -> Result<u32, Trouble> {
        self.session.select("INBOX").map_err(|error| trouble(&error))?;
        let found = self.session.search("UNSEEN").map_err(|error| trouble(&error))?;
        Ok(u32::try_from(found.len()).unwrap_or(u32::MAX))
    }

    /// Read here, it is read everywhere, as in any mail application.
    pub fn message(&mut self, uid: u32) -> Result<Message, Trouble> {
        let content = self.content(uid)?;
        let parsed = MessageParser::default().parse(&content).ok_or(Trouble::Failed)?;
        let (from, address) = person(parsed.from());
        let mut text = parsed.body_text(0).unwrap_or_default().replace("\r\n", "\n").trim().to_owned();
        if let Some((end, _)) = text.char_indices().nth(LONGEST_TEXT) {
            text.truncate(end);
        }
        Ok(Message {
            uid,
            reply_to: Some(person(parsed.reply_to()).1).filter(|found| !found.is_empty()).unwrap_or_else(|| address.clone()),
            from,
            address,
            to: person(parsed.to()).1,
            subject: parsed.subject().unwrap_or_default().to_owned(),
            date: parsed.date().map(mail_parser::DateTime::to_timestamp),
            text,
            pieces: parsed.attachments().enumerate().map(|(at, part)| Piece { name: piece_name(part, at), size: part.len() }).collect(),
            message_id: parsed.message_id().map(str::to_owned),
        })
    }

    /// The file `at` of a message, and its name.
    pub fn piece(&mut self, uid: u32, at: usize) -> Result<(String, Vec<u8>), Trouble> {
        let content = self.content(uid)?;
        let parsed = MessageParser::default().parse(&content).ok_or(Trouble::Failed)?;
        let part = parsed.attachments().nth(at).ok_or(Trouble::Invalid)?;
        Ok((piece_name(part, at), part.contents().to_vec()))
    }

    fn content(&mut self, uid: u32) -> Result<Vec<u8>, Trouble> {
        self.session.select("INBOX").map_err(|error| trouble(&error))?;
        let size = self.session.uid_fetch(uid.to_string(), "RFC822.SIZE").map_err(|error| trouble(&error))?;
        if size.iter().any(|item| item.size.is_some_and(|size| size > LARGEST)) {
            return Err(Trouble::TooLarge);
        }
        let found = self.session.uid_fetch(uid.to_string(), "(UID BODY[])").map_err(|error| trouble(&error))?;
        found.iter().find_map(|item| item.body().map(<[u8]>::to_vec)).ok_or(Trouble::Invalid)
    }

    /// Files a message just sent with the others. Gmail does it by itself: `keeps` tells it.
    pub fn file_sent(&mut self, message: &[u8]) -> Result<(), Trouble> {
        let names = self.session.list(Some(""), Some("*")).map_err(|error| trouble(&error))?;
        let Some(sent) = names.iter().find(|name| name.attributes().contains(&NameAttribute::Sent)).map(|name| name.name().to_owned()) else {
            return Ok(());
        };
        self.session.append(&sent, message).flag(Flag::Seen).finish().map_err(|error| trouble(&error))?;
        Ok(())
    }

    /// Whether the server still answers: it closes what stays silent.
    pub fn answers(&mut self) -> bool {
        self.session.noop().is_ok()
    }

    pub fn close(mut self) {
        let _ = self.session.logout();
    }
}

fn row(item: &Fetch<'_>) -> Option<Row> {
    let parsed = MessageParser::default().parse_headers(item.header()?)?;
    let (from, address) = person(parsed.from());
    Some(Row {
        uid: item.uid?,
        from,
        address,
        subject: parsed.subject().unwrap_or_default().to_owned(),
        date: parsed.date().map(mail_parser::DateTime::to_timestamp),
        unread: !item.flags().contains(&Flag::Seen),
    })
}

/// The name and the address of the first person; the address for whoever gives no name.
fn person(people: Option<&Address<'_>>) -> (String, String) {
    let first = people.and_then(Address::first);
    let address = first.and_then(|person| person.address()).unwrap_or_default().to_owned();
    let name = first.and_then(|person| person.name()).map(str::trim).filter(|name| !name.is_empty()).unwrap_or(&address).to_owned();
    (name, address)
}

fn piece_name(part: &mail_parser::MessagePart<'_>, at: usize) -> String {
    part.attachment_name().map_or_else(|| format!("piece-{}", at + 1), str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Error as IoError, Result as IoResult};

    const LETTER: &str = "From: =?utf-8?q?Andr=C3=A9_Petit?= <andre@exemple.fr>\r\nReply-To: bureau@exemple.fr\r\nTo: moi@exemple.fr\r\nSubject: =?utf-8?b?RMOpasOgIHZ1?=\r\nMessage-ID: <1@exemple.fr>\r\nDate: Fri, 25 Dec 2026 10:00:00 +0100\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n--b\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Bonjour <b>vous</b></p><script>alert(1)</script><img src=\"https://suivi.exemple.fr/x.png\">\r\n--b\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename=\"devis.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERg==\r\n--b--\r\n";

    /// A server that answers each command at once, and keeps what it was asked.
    #[derive(Default)]
    struct Server {
        said: Vec<u8>,
        asked: Vec<String>,
        count: u32,
        large: bool,
    }
    impl Server {
        fn new(count: u32) -> Self {
            Self { said: b"* OK ready\r\n".to_vec(), count, ..Self::default() }
        }
        fn answer(&mut self, line: &str) {
            let (tag, command) = line.split_once(' ').unwrap_or((line, ""));
            let head = LETTER.split_inclusive("\r\n\r\n").next().unwrap_or_default();
            let said = if command.starts_with("LOGIN") && command.contains("faux") {
                format!("{tag} NO refused\r\n")
            } else {
                let body = if command.starts_with("SELECT") {
                    format!("* {} EXISTS\r\n* 0 RECENT\r\n", self.count)
                } else if command == "SEARCH UNSEEN" {
                    "* SEARCH 2 5 9\r\n".to_owned()
                } else if command.starts_with("FETCH") {
                    let (first, last) = command.split(' ').nth(1).and_then(|set| set.split_once(':')).expect("a set");
                    let (first, last): (u32, u32) = (first.parse().expect("first"), last.parse().expect("last"));
                    (first..=last)
                        .map(|at| {
                            let seen = if at == last { "" } else { "\\Seen" };
                            format!("* {at} FETCH (UID {} FLAGS ({seen}) RFC822.SIZE 10 BODY[HEADER] {{{}}}\r\n{head})\r\n", at + 100, head.len())
                        })
                        .collect()
                } else if command.contains("RFC822.SIZE") {
                    format!("* 1 FETCH (UID 101 RFC822.SIZE {})\r\n", if self.large { 90_000_000 } else { 900 })
                } else if command.contains("BODY[]") {
                    format!("* 1 FETCH (UID 101 BODY[] {{{}}}\r\n{LETTER})\r\n", LETTER.len())
                } else if command.starts_with("LIST") {
                    "* LIST (\\HasNoChildren) \"/\" \"INBOX\"\r\n* LIST (\\HasNoChildren \\Sent) \"/\" \"Messages envoyes\"\r\n".to_owned()
                } else {
                    String::new()
                };
                format!("{body}{tag} OK done\r\n")
            };
            self.said.extend(said.bytes());
        }
    }
    impl Read for Server {
        fn read(&mut self, into: &mut [u8]) -> IoResult<usize> {
            let length = into.len().min(self.said.len());
            into[..length].copy_from_slice(&self.said[..length]);
            self.said.drain(..length);
            Ok(length)
        }
    }
    impl Write for Server {
        fn write(&mut self, from: &[u8]) -> IoResult<usize> {
            let text = std::str::from_utf8(from).map_err(IoError::other)?.to_owned();
            for line in text.lines().filter(|line| !line.is_empty()) {
                self.asked.push(line.to_owned());
                if line.contains("APPEND") {
                    self.said.extend(b"+ go on\r\n");
                } else if line.starts_with('a') && line.as_bytes().get(1).is_some_and(u8::is_ascii_digit) {
                    self.answer(line);
                }
            }
            Ok(from.len())
        }
        fn flush(&mut self) -> IoResult<()> {
            Ok(())
        }
    }
    fn inbox(server: Server) -> Inbox<Server> {
        Inbox::sign_in(server, "moi@exemple.fr", "secret").unwrap_or_else(|_| panic!("signed in"))
    }

    #[test]
    fn signs_in_or_says_that_it_is_refused() {
        assert_eq!(Inbox::sign_in(Server::new(0), "moi@exemple.fr", "faux").err(), Some(Trouble::Refused));
        assert_eq!(Inbox::sign_in(Server::default(), "moi@exemple.fr", "secret").err(), Some(Trouble::Unreachable));
    }

    #[test]
    fn reads_the_latest_first_a_page_at_a_time() {
        let mut inbox = inbox(Server::new(45));
        let first = inbox.page(1).expect("a page");
        assert_eq!((first.total, first.rows.len(), first.rows[0].uid, first.rows[29].uid), (45, 30, 145, 116));
        assert_eq!((first.rows[0].from.as_str(), first.rows[0].subject.as_str(), first.rows[0].unread), ("André Petit", "Déjà vu", true));
        assert_eq!((first.rows[1].unread, first.rows[0].date), (false, Some(1_798_189_200)));
        assert_eq!(inbox.page(2).expect("a page").rows.len(), 15);
        assert!(inbox.page(3).expect("a page").rows.is_empty());
        assert!(super::tests::inbox(Server::new(0)).page(1).expect("a page").rows.is_empty());
    }

    #[test]
    fn counts_those_not_read() {
        assert_eq!(inbox(Server::new(9)).unread(), Ok(3));
    }

    #[test]
    fn shows_a_message_as_plain_text() {
        let mut inbox = inbox(Server::new(1));
        let message = inbox.message(101).expect("a message");
        assert_eq!((message.from.as_str(), message.address.as_str(), message.reply_to.as_str()), ("André Petit", "andre@exemple.fr", "bureau@exemple.fr"));
        assert!(message.text.contains("Bonjour vous"), "{}", message.text);
        for never in ["<", "alert", "suivi"] {
            assert!(!message.text.contains(never), "{never}: {}", message.text);
        }
        assert_eq!(message.pieces, [Piece { name: "devis.pdf".into(), size: 4 }]);
        assert_eq!(inbox.piece(101, 0).expect("a file"), ("devis.pdf".into(), b"%PDF".to_vec()));
        assert_eq!(inbox.piece(101, 1), Err(Trouble::Invalid));
    }

    #[test]
    fn leaves_a_very_large_message_with_the_provider() {
        assert_eq!(inbox(Server { large: true, ..Server::new(1) }).message(101).err(), Some(Trouble::TooLarge));
    }
}
