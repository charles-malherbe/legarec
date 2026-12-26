//! A message to write, asked by a `mailto:` link of any application: Legarec opens its form with it, and sends nothing.
use serde::Serialize;

/// Those of the form of the portal.
const ADDRESS: usize = 254;
const SUBJECT: usize = 150;
const TEXT: usize = 5000;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct Letter {
    pub to: String,
    pub subject: String,
    pub text: String,
}

/// « nom@exemple.fr »: enough to offer it, the API checks the rest.
pub fn is_email(address: &str) -> bool {
    let plain = |byte: u8| byte.is_ascii_alphanumeric() || b".!#$%&'*+/=?^_`{|}~-@".contains(&byte);
    address.len() <= ADDRESS
        && address.bytes().all(plain)
        && address
            .split_once('@')
            .is_some_and(|(name, host)| !name.is_empty() && !host.contains('@') && host.split('.').count() > 1 && host.split('.').all(|part| !part.is_empty()))
}

/// `mailto:nom@exemple.fr?subject=…&body=…` (RFC 6068). The first address only: Legarec writes to one person at a time. The
/// copies and the files such a link may ask for are left out.
pub fn letter(url: &str) -> Option<Letter> {
    let rest = url.get(..7).filter(|scheme| scheme.eq_ignore_ascii_case("mailto:")).and(url.get(7..))?;
    let (to, fields) = rest.split_once('?').unwrap_or((rest, ""));
    let mut letter = Letter::default();
    let mut address = decoded(to);
    for (name, value) in fields.split('&').filter_map(|field| field.split_once('=')) {
        match name.to_ascii_lowercase().as_str() {
            "to" if address.trim().is_empty() => address = decoded(value),
            "subject" => letter.subject = kept(&decoded(value).replace(['\r', '\n'], " "), SUBJECT),
            "body" => letter.text = kept(&decoded(value).replace("\r\n", "\n"), TEXT),
            _ => {}
        }
    }
    let first = address.split([',', ';']).next().unwrap_or_default().trim();
    if is_email(first) {
        first.clone_into(&mut letter.to);
    }
    Some(letter)
}

fn kept(text: &str, length: usize) -> String {
    text.chars().filter(|sign| *sign == '\n' || !sign.is_control()).take(length).collect::<String>().trim().to_owned()
}

/// « %C3%A9 » is « é »; a « + » stays one, as in an address.
fn decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let figure = |at: usize| bytes.get(at).and_then(|byte| char::from(*byte).to_digit(16)).and_then(|figure| u8::try_from(figure).ok());
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while let Some(byte) = bytes.get(at) {
        match (byte, figure(at + 1), figure(at + 2)) {
            (b'%', Some(high), Some(low)) => {
                out.push(high * 16 + low);
                at += 3;
            }
            _ => {
                out.push(*byte);
                at += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_mailto_link() {
        let read = letter("mailto:compta+legarec@batiplus.fr?subject=Votre%20r%C3%A8glement&cc=a@b.fr&body=Bonjour,%0D%0A%0D%0AMerci.&attach=C:%5Csecret")
            .expect("a letter");
        assert_eq!(read, Letter { to: "compta+legarec@batiplus.fr".into(), subject: "Votre règlement".into(), text: "Bonjour,\n\nMerci.".into() });
        assert_eq!(letter("MAILTO:a@b.fr,c@d.fr").expect("a letter").to, "a@b.fr");
        assert_eq!(letter("mailto:?to=a%40b.fr").expect("a letter").to, "a@b.fr");
        assert_eq!(letter("mailto:"), Some(Letter::default()));
        assert_eq!(letter("mailto:pas-une-adresse%"), Some(Letter::default()));
        assert_eq!(letter("https://mailto:a@b.fr"), None);
        assert_eq!(letter("é"), None);
    }

    #[test]
    fn keeps_what_a_form_takes() {
        let long = letter(&format!("mailto:a@b.fr?subject={}%0Asuite&body={}%00", "é".repeat(400), "a".repeat(9000))).expect("a letter");
        assert_eq!((long.subject.chars().count(), long.text.len()), (150, 5000));
    }

    #[test]
    fn knows_an_address() {
        for good in ["a@b.fr", "prenom.nom@sous.domaine.fr"] {
            assert!(is_email(good), "{good}");
        }
        for bad in ["", "a", "a@b", "@b.fr", "a@b.", "a@b@c.fr", "a b@c.fr", "a@b.fr?subject=x\n"] {
            assert!(!is_email(bad), "{bad}");
        }
    }
}
