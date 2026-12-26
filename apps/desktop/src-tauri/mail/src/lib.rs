//! The personal mailbox of a colleague (26/12/2026, request of the user): read and answered from their computer, straight
//! from the server of their provider. Nothing goes through Legarec, nothing is kept on the disk; the messages are shown as
//! plain text, so that none of them can load a picture nor run anything.
mod read;
mod send;

pub use read::{Inbox, Mailbox, Message, Piece, Row};
pub use send::{Outgoing, check, send};

use legarec_core::letters::is_email;
use native_tls::TlsConnector;
use serde::{Deserialize, Serialize};
use std::{
    net::{TcpStream, ToSocketAddrs},
    time::Duration,
};

/// What went wrong, as the screens say it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Trouble {
    /// The server cannot be reached, or its certificate is not good.
    Unreachable,
    /// The address or the password is refused.
    Refused,
    /// It answered something else than expected.
    Failed,
    /// Too large to be read here.
    TooLarge,
    /// Not an address, a server nor a message.
    Invalid,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Account {
    pub address: String,
    /// How the messages are signed: « Camille Laurent ».
    pub name: String,
    pub password: String,
    pub imap: String,
    pub smtp: String,
}

impl Account {
    /// The servers are names, never an address with a port or a path; the rest holds on one line.
    pub fn is_valid(&self) -> bool {
        let host = |name: &str| {
            name.len() <= 253
                && name.contains('.')
                && name
                    .split('.')
                    .all(|part| !part.is_empty() && !part.starts_with('-') && part.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-'))
        };
        let line = |text: &str, length: usize| text.chars().count() <= length && !text.contains(char::is_control);
        is_email(&self.address) && host(&self.imap) && host(&self.smtp) && line(&self.name, 120) && line(&self.password, 256) && !self.password.is_empty()
    }
}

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_what_is_not_an_account() {
        let good = Account { address: "a@b.fr".into(), name: "Camille".into(), password: "x".into(), imap: "imap.b.fr".into(), smtp: "smtp.b.fr".into() };
        assert!(good.is_valid());
        for host in ["", "localhost", "imap.b.fr:993", "imap.b.fr/x", "-a.fr", "a..fr", "a b.fr"] {
            assert!(!Account { imap: host.into(), ..good.clone() }.is_valid(), "{host}");
        }
        assert!(!Account { password: "a\r\nb".into(), ..good.clone() }.is_valid());
        assert!(!Account { address: "a".into(), ..good }.is_valid());
    }
}
