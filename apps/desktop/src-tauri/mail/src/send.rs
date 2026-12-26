//! A message sent by the server of the provider, encrypted, in plain text.
use crate::{Account, Trouble};
use legarec_core::letters::is_email;
use lettre::{
    Message, SmtpTransport, Transport,
    message::{Mailbox, header::ContentType},
    transport::smtp::{SmtpTransportBuilder, authentication::Credentials},
};
use serde::Deserialize;
use std::time::Duration;

const PATIENCE: Duration = Duration::from_secs(20);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Outgoing {
    pub to: String,
    pub subject: String,
    pub text: String,
    /// The message answered: both are shown together.
    #[serde(default)]
    pub in_reply_to: Option<String>,
}

pub fn draw(account: &Account, outgoing: &Outgoing) -> Result<Message, Trouble> {
    let line = |text: &str, length: usize| !text.trim().is_empty() && text.chars().count() <= length && !text.contains(['\r', '\n']);
    if !is_email(&outgoing.to) || !line(&outgoing.subject, 250) || outgoing.text.trim().is_empty() || outgoing.text.len() > 200_000 {
        return Err(Trouble::Invalid);
    }
    let address = |text: &str| text.parse().map_err(|_| Trouble::Invalid);
    let name = Some(account.name.clone()).filter(|name| !name.trim().is_empty());
    let mut message = Message::builder()
        .from(Mailbox::new(name, address(&account.address)?))
        .to(Mailbox::new(None, address(&outgoing.to)?))
        .message_id(None)
        .subject(&outgoing.subject);
    if let Some(answered) = outgoing.in_reply_to.as_deref().filter(|id| line(id, 900)) {
        let answered = format!("<{}>", answered.trim_matches(['<', '>']));
        message = message.in_reply_to(answered.clone()).references(answered);
    }
    message.header(ContentType::TEXT_PLAIN).body(outgoing.text.clone()).map_err(|_| Trouble::Invalid)
}

/// Encrypted from the first word (465), else encrypted before the password (587): one or the other, by provider.
fn servers(account: &Account) -> Result<[SmtpTransport; 2], Trouble> {
    let ready = |builder: Result<SmtpTransportBuilder, lettre::transport::smtp::Error>| {
        builder
            .map(|builder| builder.credentials(Credentials::new(account.address.clone(), account.password.clone())).timeout(Some(PATIENCE)).build())
            .map_err(|_| Trouble::Failed)
    };
    Ok([ready(SmtpTransport::relay(&account.smtp))?, ready(SmtpTransport::starttls_relay(&account.smtp))?])
}

/// The server that takes this account; nothing is sent.
fn server(account: &Account) -> Result<SmtpTransport, Trouble> {
    let mut last = Trouble::Unreachable;
    for server in servers(account)? {
        match server.test_connection() {
            Ok(true) => return Ok(server),
            Err(error) if error.is_permanent() => last = Trouble::Refused,
            _ => {}
        }
    }
    Err(last)
}

pub fn check(account: &Account) -> Result<(), Trouble> {
    server(account).map(drop)
}

/// Sent once: the server is chosen before, and a doubt is never sent again. Gives the message, to be filed.
pub fn send(account: &Account, outgoing: &Outgoing) -> Result<Vec<u8>, Trouble> {
    let message = draw(account, outgoing)?;
    server(account)?.send(&message).map_err(|_| Trouble::Failed)?;
    Ok(message.formatted())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn account() -> Account {
        Account {
            address: "moi@exemple.fr".into(),
            name: "Camille Laurent".into(),
            password: "x".into(),
            imap: "imap.exemple.fr".into(),
            smtp: "smtp.exemple.fr".into(),
        }
    }
    fn outgoing(to: &str, subject: &str) -> Outgoing {
        Outgoing { to: to.into(), subject: subject.into(), text: "Bonjour,\nÀ demain.".into(), in_reply_to: Some("1@exemple.fr".into()) }
    }

    #[test]
    fn writes_an_answer() {
        let drawn = String::from_utf8(draw(&account(), &outgoing("andre@exemple.fr", "Re: Déjà vu")).expect("a message").formatted()).expect("text");
        for part in [
            "From: \"Camille Laurent\" <moi@exemple.fr>",
            "To: andre@exemple.fr",
            "In-Reply-To: <1@exemple.fr>",
            "Message-ID: <",
            "Content-Type: text/plain; charset=utf-8",
        ] {
            assert!(drawn.contains(part), "{part}: {drawn}");
        }
    }

    #[test]
    fn never_lets_a_header_in() {
        for (to, subject) in [("a@b.fr\r\nBcc: c@d.fr", "Objet"), ("a@b.fr", "Objet\r\nBcc: c@d.fr"), ("a@b.fr", " "), ("a", "Objet")] {
            assert!(draw(&account(), &outgoing(to, subject)).is_err(), "{to:?} {subject:?}");
        }
    }
}
