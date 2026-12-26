import { firmSignatureText, fullName, phoneE164, phoneText, type mailboxData } from '@legarec/contracts';
import { Signature, signatory, type SignatureProps } from '@legarec/documents/emails/Signature.tsx';
import layout from '@legarec/ui/layout.module.css';
import type { z } from 'zod';
import css from './Emails.module.css';

/**
 * How the message ends, right under what is typed (request of the user, 26/12/2026: « mettre signature intégré fin mail dans la
 * rédaction »): the closing words and the very drawing the e-mail carries. Not typed, so not editable; its links do not open from
 * here, and a screen reader hears its words.
 */
export function SignedEnd({ sender }: { sender: z.infer<typeof mailboxData>['sender'] }) {
  const signed: SignatureProps = {
    sender: { full_name: fullName(sender.name), job_title: sender.roleLabel, email: sender.address, extension: sender.extension ?? undefined },
    config: { phone: phoneText(sender.phone), phone_href: phoneE164(sender.phone) ?? '', firm_address: sender.firmAddress },
  };
  return (
    <div role="group" aria-label="Signature ajoutée à la fin du message" className={css.signedEnd}>
      <p>Bien cordialement,</p>
      <span className={layout.hidden}>{firmSignatureText(signatory(signed))}</span>
      <div inert className={css.signedDrawing}>
        <Signature {...signed} />
      </div>
    </div>
  );
}
