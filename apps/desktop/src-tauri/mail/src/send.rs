//! A message sent by the server of the provider, encrypted: in plain text, and drawn too when its signature has colours.
use crate::{Account, Trouble};
use legarec_core::letters::is_email;
use lettre::{
    Message, SmtpTransport, Transport,
    message::{Attachment, Mailbox, MultiPart, SinglePart, header::ContentType},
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
    /// The same words, drawn by the screens for a signature with colours; without it, a plain message.
    #[serde(default)]
    pub html: Option<String>,
    /// The picture that `html` shows, travelling inside the message: nothing is fetched to read it.
    #[serde(skip)]
    pub logo: Option<Vec<u8>>,
}

/// `LOGO` of the screens.
const LOGO: &str = "logo@legarec";

impl Outgoing {
    pub fn shows_logo(&self) -> bool {
        self.html.as_deref().is_some_and(|html| html.contains(&format!("cid:{LOGO}")))
    }
}

pub fn draw(account: &Account, outgoing: &Outgoing) -> Result<Message, Trouble> {
    let line = |text: &str, length: usize| !text.trim().is_empty() && text.chars().count() <= length && !text.contains(['\r', '\n']);
    if !is_email(&outgoing.to) || !line(&outgoing.subject, 250) || outgoing.text.trim().is_empty() || outgoing.text.len() > 200_000 {
        return Err(Trouble::Invalid);
    }
    let address = |text: &str| text.parse().map_err(|_| Trouble::Invalid);
    let mut message = Message::builder()
        .from(Mailbox::new(account.name(), address(&account.address)?))
        .to(Mailbox::new(None, address(&outgoing.to)?))
        .message_id(None)
        .subject(&outgoing.subject);
    if let Some(answered) = outgoing.in_reply_to.as_deref().filter(|id| line(id, 900)) {
        let answered = format!("<{}>", answered.trim_matches(['<', '>']));
        message = message.in_reply_to(answered.clone()).references(answered);
    }
    let text = outgoing.text.clone();
    // A logo that is no longer there would leave a hole: the message goes with its words only.
    let drawn = outgoing.html.clone().filter(|html| html.len() <= 600_000 && (outgoing.logo.is_some() || !outgoing.shows_logo()));
    let Some(html) = drawn else {
        return message.header(ContentType::TEXT_PLAIN).body(text).map_err(|_| Trouble::Invalid);
    };
    let both = MultiPart::alternative().singlepart(SinglePart::plain(text));
    let both = match outgoing.logo.clone().filter(|_| outgoing.shows_logo()) {
        Some(logo) => {
            let kind = ContentType::parse("image/png").map_err(|_| Trouble::Failed)?;
            let picture = Attachment::new_inline(LOGO.into()).body(logo, kind);
            both.multipart(MultiPart::related().singlepart(SinglePart::html(html)).singlepart(picture))
        }
        None => both.singlepart(SinglePart::html(html)),
    };
    message.multipart(both).map_err(|_| Trouble::Invalid)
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
            first_name: "Camille".into(),
            last_name: "LAURENT".into(),
            password: "x".into(),
            imap: "imap.exemple.fr".into(),
            smtp: "smtp.exemple.fr".into(),
        }
    }
    fn outgoing(to: &str, subject: &str) -> Outgoing {
        Outgoing {
            to: to.into(),
            subject: subject.into(),
            text: "Bonjour,\nÀ demain.".into(),
            in_reply_to: Some("1@exemple.fr".into()),
            html: None,
            logo: None,
        }
    }

    #[test]
    fn writes_an_answer() {
        let drawn = String::from_utf8(draw(&account(), &outgoing("andre@exemple.fr", "Re: Déjà vu")).expect("a message").formatted()).expect("text");
        for part in [
            "From: \"Camille LAURENT\" <moi@exemple.fr>",
            "To: andre@exemple.fr",
            "In-Reply-To: <1@exemple.fr>",
            "Message-ID: <",
            "Content-Type: text/plain; charset=utf-8",
        ] {
            assert!(drawn.contains(part), "{part}: {drawn}");
        }
    }

    #[test]
    fn carries_the_signature_with_its_logo() {
        let html = |logo: Option<Vec<u8>>| {
            let signed = Outgoing { html: Some(format!("<p>Bonjour</p><img src=\"cid:{LOGO}\">")), logo, ..outgoing("andre@exemple.fr", "Objet") };
            String::from_utf8(draw(&account(), &signed).expect("a message").formatted()).expect("text")
        };
        let drawn = html(Some(vec![1, 2, 3]));
        for part in
            ["multipart/alternative", "text/plain", "multipart/related", "text/html", "image/png", "Content-ID: <logo@legarec>", "Content-Disposition: inline"]
        {
            assert!(drawn.contains(part), "{part}: {drawn}");
        }
        assert!(!html(None).contains("multipart"), "without its logo, the words only");
    }

    #[test]
    fn never_lets_a_header_in() {
        for (to, subject) in [("a@b.fr\r\nBcc: c@d.fr", "Objet"), ("a@b.fr", "Objet\r\nBcc: c@d.fr"), ("a@b.fr", " "), ("a", "Objet")] {
            assert!(draw(&account(), &outgoing(to, subject)).is_err(), "{to:?} {subject:?}");
        }
    }
}
