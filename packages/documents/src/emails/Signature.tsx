import { firmSignatureHtml, type EmailConfig, type FirmSignatory, type StaffMessageData } from '@legarec/contracts';

export const signatory = (sender: StaffMessageData['sender'], config: EmailConfig): FirmSignatory => ({
  name: sender.full_name,
  jobTitle: sender.job_title,
  phone: sender.phone || config.phone,
  phoneHref: sender.phone_href || config.phone_href,
  extension: sender.extension,
  email: sender.email,
  address: config.firm_address,
});

/**
 * The signature of a colleague: the one drawing of `firmSignatureHtml`, which « Mon compte › Profil » and the desktop
 * application show too (26/12/2026, requests of the user). The 3CX number stays: only the signature gives the extension.
 * Each detail is escaped there.
 */
export const Signature = ({ sender, config }: { sender: StaffMessageData['sender']; config: EmailConfig }) => (
  <div dangerouslySetInnerHTML={{ __html: firmSignatureHtml(signatory(sender, config)) }} />
);
