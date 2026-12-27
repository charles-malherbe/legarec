import type { MailSignature } from '@legarec/contracts';
import type { SignatureProps } from '@legarec/documents/emails/Signature.tsx';

/** What the API gives of the signature, as the component that signs the e-mails takes it. */
export const signed = (data: MailSignature): SignatureProps => ({
  sender: { full_name: data.name, job_title: data.role, email: data.address, extension: data.extension ?? undefined },
  config: { phone: data.phone, phone_href: data.phoneHref, firm_address: data.firmAddress },
});
