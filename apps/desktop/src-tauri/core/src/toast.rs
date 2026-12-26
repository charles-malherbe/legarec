//! A notification of Windows, as drawn in its notification centre. What a click does is given by the application.
use windows_api::{
    Data::Xml::Dom::XmlDocument,
    UI::Notifications::ToastNotification,
    core::{HSTRING, Result},
};

/// The texts are set as text nodes, never written in the XML: a debtor may be called « <A & B> ».
const PATTERN: &str = r#"<toast launch="open"><visual><binding template="ToastGeneric"><text/><text/></binding></visual><audio src="ms-winsoundevent:Notification.Default" silent="false"/><actions><action content="" arguments="open" activationType="foreground"/><action content="Me le rappeler dans 10 minutes" arguments="later" activationType="foreground"/><action content="Ignorer" arguments="dismiss" activationType="system"/></actions></toast>"#;

/// Those of the application, in the notification centre.
pub const GROUP: &str = "legarec";

/// `tag`: it takes the place of the one before it with the same. `later`: it can be said again in ten minutes. `silent`: kept
/// in the notification centre without a sound nor a banner. `sound`: one of the events of Windows, whose sound is chosen in its
/// own settings; none, a banner without a sound.
pub fn draw(title: &str, body: &str, action: &str, tag: Option<&str>, later: bool, silent: bool, sound: Option<&str>) -> Result<ToastNotification> {
    let xml = XmlDocument::new()?;
    xml.LoadXml(&HSTRING::from(PATTERN))?;
    let texts = xml.GetElementsByTagName(&HSTRING::from("text"))?;
    for (at, text) in [(0, title), (1, body)] {
        texts.Item(at)?.AppendChild(&xml.CreateTextNode(&HSTRING::from(text))?)?;
    }
    let button = xml.SelectSingleNode(&HSTRING::from("//action[@arguments='open']"))?;
    button.Attributes()?.GetNamedItem(&HSTRING::from("content"))?.SetInnerText(&HSTRING::from(action))?;
    let audio = xml.SelectSingleNode(&HSTRING::from("//audio"))?.Attributes()?;
    match sound {
        Some(event) => audio.GetNamedItem(&HSTRING::from("src"))?.SetInnerText(&HSTRING::from(format!("ms-winsoundevent:Notification.{event}")))?,
        None => audio.GetNamedItem(&HSTRING::from("silent"))?.SetInnerText(&HSTRING::from("true"))?,
    }
    if !later {
        let again = xml.SelectSingleNode(&HSTRING::from("//action[@arguments='later']"))?;
        again.ParentNode()?.RemoveChild(&again)?;
    }
    let toast = ToastNotification::CreateToastNotification(&xml)?;
    toast.SetSuppressPopup(silent)?;
    toast.SetGroup(&HSTRING::from(GROUP))?;
    if let Some(tag) = tag {
        toast.SetTag(&HSTRING::from(tag))?;
    }
    // A click does nothing once the application is gone: none is left for whoever starts the computer next.
    toast.SetExpiresOnReboot(true)?;
    Ok(toast)
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_api::UI::Notifications::{NotificationSetting, ToastNotificationManager};

    #[test]
    fn writes_a_name_as_it_is() -> Result<()> {
        let xml = draw("<A & B>", "a payé 120 €", "Ouvrir le dossier", None, true, false, Some("Mail"))?.Content()?.GetXml()?.to_string();
        assert!(xml.contains("&lt;A &amp; B&gt;"), "{xml}");
        assert!(xml.contains("content=\"Ouvrir le dossier\"") && xml.contains("arguments=\"later\""), "{xml}");
        assert!(xml.contains("ms-winsoundevent:Notification.Mail") && xml.contains("silent=\"false\""), "{xml}");
        let toast = draw("Legarec reste actif", "", "Ouvrir", Some("emails"), false, false, None)?;
        assert_eq!((toast.Tag()?.to_string(), toast.Group()?.to_string()), ("emails".into(), GROUP.into()));
        let xml = toast.Content()?.GetXml()?.to_string();
        assert!(!xml.contains("arguments=\"later\"") && xml.contains("arguments=\"dismiss\""), "{xml}");
        assert!(xml.contains("silent=\"true\""), "{xml}");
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
            notifier.Show(&draw(
                "Paiement reçu",
                &format!("Débiteur d’essai · {amount} €"),
                "Ouvrir le dossier",
                Some("essai"),
                true,
                false,
                Some("Default"),
            )?)?;
        }
        std::thread::sleep(std::time::Duration::from_secs(3));
        assert_eq!(notifier.Setting()?, NotificationSetting::Enabled);
        assert_eq!(ToastNotificationManager::History()?.GetHistoryWithId(&identity)?.Size()?, 1);
        Ok(())
    }
}
