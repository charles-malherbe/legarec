import { firmSignatureHtml, type EmailConfig, type FirmSignatory, type StaffMessageData } from '@legarec/contracts';

export interface SignatureProps {
  sender: StaffMessageData['sender'];
  config: Pick<EmailConfig, 'phone' | 'phone_href' | 'firm_address'>;
  /** `false`: shown under a message being written, where nothing is to be called or opened. */
  links?: boolean;
}

export const signatory = ({ sender, config }: Omit<SignatureProps, 'links'>): FirmSignatory => ({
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
export const Signature = (props: SignatureProps) => <div dangerouslySetInnerHTML={{ __html: firmSignatureHtml(signatory(props), props.links) }} />;
