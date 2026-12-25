//! A notification of Windows, as drawn in its notification centre. What a click does is given by the application.
use windows_api::{
    Data::Xml::Dom::XmlDocument,
    UI::Notifications::ToastNotification,
    core::{HSTRING, Result},
};

/// The texts are set as text nodes, never written in the XML: a debtor may be called « <A & B> ».
const PATTERN: &str = r#"<toast launch="open"><visual><binding template="ToastGeneric"><text/><text/></binding></visual><actions><action content="" arguments="open" activationType="foreground"/><action content="Me le rappeler dans 10 minutes" arguments="later" activationType="foreground"/><action content="Ignorer" arguments="dismiss" activationType="system"/></actions></toast>"#;

/// `later`: it can be said again in ten minutes. `silent`: kept in the notification centre without a sound nor a banner.
pub fn draw(title: &str, body: &str, action: &str, later: bool, silent: bool) -> Result<ToastNotification> {
    let xml = XmlDocument::new()?;
    xml.LoadXml(&HSTRING::from(PATTERN))?;
    let texts = xml.GetElementsByTagName(&HSTRING::from("text"))?;
    for (at, text) in [(0, title), (1, body)] {
        texts.Item(at)?.AppendChild(&xml.CreateTextNode(&HSTRING::from(text))?)?;
    }
    let button = xml.SelectSingleNode(&HSTRING::from("//action[@arguments='open']"))?;
    button.Attributes()?.GetNamedItem(&HSTRING::from("content"))?.SetInnerText(&HSTRING::from(action))?;
    if !later {
        let again = xml.SelectSingleNode(&HSTRING::from("//action[@arguments='later']"))?;
        again.ParentNode()?.RemoveChild(&again)?;
    }
    let toast = ToastNotification::CreateToastNotification(&xml)?;
    toast.SetSuppressPopup(silent)?;
    Ok(toast)
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_api::UI::Notifications::{NotificationSetting, ToastNotificationManager};

    #[test]
    fn writes_a_name_as_it_is() -> Result<()> {
        let xml = draw("<A & B>", "a payé 120 €", "Ouvrir le dossier", true, false)?.Content()?.GetXml()?.to_string();
        assert!(xml.contains("&lt;A &amp; B&gt;"), "{xml}");
        assert!(xml.contains("content=\"Ouvrir le dossier\"") && xml.contains("arguments=\"later\""), "{xml}");
        let xml = draw("Legarec reste actif", "", "Ouvrir", false, false)?.Content()?.GetXml()?.to_string();
        assert!(!xml.contains("arguments=\"later\"") && xml.contains("arguments=\"dismiss\""), "{xml}");
        Ok(())
    }

    /// infra/ci/bureau-windows.ps1, once the application is installed: Windows knows it by its shortcut only.
    #[test]
    #[ignore = "needs the installed application"]
    fn reaches_the_notification_centre() -> Result<()> {
        let identity = HSTRING::from("fr.legarec.bureau");
        let notifier = ToastNotificationManager::CreateToastNotifierWithId(&identity)?;
        notifier.Show(&draw("Paiement reçu", "Débiteur d’essai · 1 200 €", "Ouvrir le dossier", true, false)?)?;
        std::thread::sleep(std::time::Duration::from_secs(3));
        assert_eq!(notifier.Setting()?, NotificationSetting::Enabled);
        assert_eq!(ToastNotificationManager::History()?.GetHistoryWithId(&identity)?.Size()?, 1);
        Ok(())
    }
}
