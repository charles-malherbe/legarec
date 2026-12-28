//! The personal mailbox of a colleague (26/12/2026, request of the user): read and answered from their computer, straight
//! from the server of their provider. Nothing goes through Legarec, nothing is kept on the disk; the messages are shown as
//! plain text, so that none of them can load a picture nor run anything.
mod read;
mod send;

pub use legarec_core::mailbox::{Account, Card, Change, Count, Mailbox, Message, Outgoing, Piece, Row, Shown, Signature, Tried, Trouble};
pub use read::Inbox;
pub use send::{check, send};

use native_tls::TlsConnector;
use std::{
    net::{TcpStream, ToSocketAddrs},
    time::Duration,
};

const PATIENCE: Duration = Duration::from_secs(20);

pub type Secure = native_tls::TlsStream<TcpStream>;

/// Always encrypted, and its certificate always checked: a password never leaves otherwise.
fn secure(host: &str, port: u16) -> Result<Secure, Trouble> {
    let place = (host, port).to_socket_addrs().map_err(|_| Trouble::Unreachable)?;
    let stream = place.into_iter().find_map(|address| TcpStream::connect_timeout(&address, PATIENCE).ok()).ok_or(Trouble::Unreachable)?;
    for set in [stream.set_read_timeout(Some(PATIENCE)), stream.set_write_timeout(Some(PATIENCE))] {
        set.map_err(|_| Trouble::Failed)?;
    }
    TlsConnector::new().map_err(|_| Trouble::Failed)?.connect(host, stream).map_err(|_| Trouble::Unreachable)
}

/// The inbox of an account, signed in.
pub fn open(account: &Account) -> Result<Inbox<Secure>, Trouble> {
    if !account.is_valid() {
        return Err(Trouble::Invalid);
    }
    Inbox::sign_in(secure(&account.imap, 993)?, &account.address, &account.password)
}

/// Both servers at once, each with its answer; nothing is sent. The inbox comes with them when it opened.
pub fn try_out(account: &Account) -> Result<(Tried, Option<Inbox<Secure>>), Trouble> {
    if !account.is_valid() {
        return Err(Trouble::Invalid);
    }
    let (inbox, smtp) = std::thread::scope(|scope| {
        let smtp = scope.spawn(|| check(account));
        (open(account), smtp.join().unwrap_or(Err(Trouble::Failed)))
    });
    let (imap, inbox) = match inbox {
        Ok(inbox) => (None, Some(inbox)),
        Err(trouble) => (Some(trouble), None),
    };
    Ok((Tried { imap, smtp: smtp.err() }, inbox))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_what_is_not_an_account() {
        let good = Account {
            address: "a@b.fr".into(),
            first_name: "Camille".into(),
            last_name: String::new(),
            password: "x".into(),
            imap: "imap.b.fr".into(),
            smtp: "smtp.b.fr".into(),
        };
        assert!(good.is_valid());
        assert_eq!(good.name().as_deref(), Some("Camille"));
        for host in ["", "localhost", "imap.b.fr:993", "imap.b.fr/x", "-a.fr", "a..fr", "a b.fr"] {
            assert!(!Account { imap: host.into(), ..good.clone() }.is_valid(), "{host}");
        }
        assert!(!Account { password: "a\r\nb".into(), ..good.clone() }.is_valid());
        assert!(!Account { address: "a".into(), ..good }.is_valid());
    }

    #[test]
    fn says_what_each_server_answered() {
        // « .invalid » is never a computer (RFC 2606): neither answers.
        let account = Account {
            address: "a@b.fr".into(),
            first_name: String::new(),
            last_name: String::new(),
            password: "x".into(),
            imap: "imap.invalid".into(),
            smtp: "smtp.invalid".into(),
        };
        let (tried, inbox) = try_out(&account).expect("an account");
        assert_eq!((tried, inbox.is_none()), (Tried { imap: Some(Trouble::Unreachable), smtp: Some(Trouble::Unreachable) }, true));
        assert_eq!(try_out(&Account { password: String::new(), ..account }).err(), Some(Trouble::Invalid));
    }
}
