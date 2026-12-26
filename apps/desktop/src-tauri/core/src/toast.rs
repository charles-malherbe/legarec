//! A notification of Windows, as its notification centre draws it: the icon of its subject, under the title of its group.
//! What a click does is given by the application.
use crate::notices::Notice;
use windows_api::{
    Data::Xml::Dom::{XmlDocument, XmlElement},
    UI::Notifications::ToastNotification,
    core::{HSTRING, Interface, Result},
};

/// The group is opened by a link, which starts Legarec when it is closed.
const PATTERN: &str = r#"<toast launch="open"><header id="" title="" activationType="protocol" arguments="legarec://notifications"/><visual><binding template="ToastGeneric"><text hint-maxLines="2"/><text/></binding></visual><actions/><audio src="ms-winsoundevent:Notification.Default"/></toast>"#;

/// Those of the application, in the notification centre.
pub const GROUP: &str = "legarec";

/// How it is drawn. `silent`: in the notification centre alone. `sound`: one of the events of Windows, whose sound is chosen in
/// its own settings; none, a banner without a sound. `icon`: the address of a file.
#[derive(Clone, Copy, Debug, Default)]
pub struct Look<'a> {
    pub silent: bool,
    pub sound: Option<&'a str>,
    pub icon: Option<&'a str>,
}

fn node(xml: &XmlDocument, path: &str) -> Result<XmlElement> {
    xml.SelectSingleNode(&HSTRING::from(path))?.cast()
}
fn set(element: &XmlElement, name: &str, value: &str) -> Result<()> {
    element.SetAttribute(&HSTRING::from(name), &HSTRING::from(value))
}

/// The texts are given to the document, never written in the XML: a debtor may be called « <A & B> ».
pub fn draw(notice: &Notice, look: Look) -> Result<ToastNotification> {
    let xml = XmlDocument::new()?;
    xml.LoadXml(&HSTRING::from(PATTERN))?;
    let header = node(&xml, "//header")?;
    set(&header, "id", notice.kind.name())?;
    set(&header, "title", notice.kind.group())?;
    for (path, text) in [("//text[1]", &notice.title), ("//text[2]", &notice.body)] {
        node(&xml, path)?.AppendChild(&xml.CreateTextNode(&HSTRING::from(text))?)?;
    }
    if let Some(icon) = look.icon {
        let image = xml.CreateElement(&HSTRING::from("image"))?;
        set(&image, "placement", "appLogoOverride")?;
        set(&image, "src", icon)?;
        node(&xml, "//binding")?.AppendChild(&image)?;
    }
    let actions = node(&xml, "//actions")?;
    for (label, argument) in notice.actions() {
        let action = xml.CreateElement(&HSTRING::from("action"))?;
        set(&action, "content", label)?;
        set(&action, "arguments", argument)?;
        set(&action, "activationType", "foreground")?;
        actions.AppendChild(&action)?;
    }
    let audio = node(&xml, "//audio")?;
    match look.sound {
        Some(event) => set(&audio, "src", &format!("ms-winsoundevent:Notification.{event}"))?,
        None => set(&audio, "silent", "true")?,
    }
    let toast = ToastNotification::CreateToastNotification(&xml)?;
    toast.SetSuppressPopup(look.silent)?;
    toast.SetGroup(&HSTRING::from(GROUP))?;
    toast.SetTag(&HSTRING::from(&notice.id))?;
    // A click does nothing once the application is gone: none is left for whoever starts the computer next.
    toast.SetExpiresOnReboot(true)?;
    Ok(toast)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::notices::Kind;
    use windows_api::UI::Notifications::{NotificationSetting, ToastNotificationManager};

    fn notice(id: &str, body: &str) -> Notice {
        Notice { id: id.into(), kind: Kind::Payment, title: "<A & B>".into(), body: body.into(), page: Some("/debiteurs/1".into()), reads: vec![id.into()] }
    }

    #[test]
    fn writes_a_name_as_it_is() -> Result<()> {
        let look = Look { silent: false, sound: Some("Mail"), icon: Some("file:///C:/icone.png") };
        let toast = draw(&notice("n1", "a payé 120 €"), look)?;
        let xml = toast.Content()?.GetXml()?.to_string();
        for part in
            ["&lt;A &amp; B&gt;", "title=\"Paiements\"", "Ouvrir le dossier", "arguments=\"read\"", "arguments=\"later\"", "Notification.Mail", "icone.png"]
        {
            assert!(xml.contains(part), "{part} in {xml}");
        }
        assert_eq!((toast.Tag()?.to_string(), toast.Group()?.to_string()), ("n1".into(), GROUP.into()));
        let told = Notice { id: "actif".into(), title: "Legarec reste actif".into(), ..Notice::default() };
        let xml = draw(&told, Look::default())?.Content()?.GetXml()?.to_string();
        assert!(!xml.contains("arguments=\"later\"") && xml.contains("silent=\"true\""), "{xml}");
        Ok(())
    }

    /// infra/ci/bureau-windows.ps1, once the application is installed: Windows knows it by its shortcut only.
    #[test]
    #[ignore = "needs the installed application"]
    fn reaches_the_notification_centre() -> Result<()> {
        let identity = HSTRING::from("fr.legarec.bureau");
        let notifier = ToastNotificationManager::CreateToastNotifierWithId(&identity)?;
        // The second takes the place of the first.
        for amount in ["600", "1 200"] {
            let notice = Notice { title: "Paiement reçu".into(), ..notice("essai", &format!("Débiteur d’essai · {amount} €")) };
            notifier.Show(&draw(&notice, Look { sound: Some("Default"), ..Look::default() })?)?;
        }
        std::thread::sleep(std::time::Duration::from_secs(3));
        assert_eq!(notifier.Setting()?, NotificationSetting::Enabled);
        assert_eq!(ToastNotificationManager::History()?.GetHistoryWithId(&identity)?.Size()?, 1);
        Ok(())
    }
}
