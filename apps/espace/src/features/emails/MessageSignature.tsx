import { mailSignature } from '@legarec/contracts';
import { Signature } from '@legarec/documents/emails/Signature.tsx';
import { Squelette } from '@legarec/ui';
import { useApi } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import { signed } from '../account/mailSignature';
import css from './Emails.module.css';

/**
 * The end of the message, under the text being written (request of the user, 26/12/2026): the closing words and the signature
 * the server adds, drawn by the component that signs the e-mails. Shown, not written: it follows the account.
 */
export function MessageSignature() {
  const { data, error } = useApi(mailSignature, '/account/signature');
  return (
    <div role="group" aria-label="Signature du message" className={css.signature}>
      <p>Bien cordialement,</p>
      {data ? (
        <div className={css.signatureCard}>
          <Signature {...signed(data)} links={false} />
        </div>
      ) : error ? (
        <p className={layout.hint}>Votre signature sera ajoutée à l’envoi. Son aperçu n’a pas pu être chargé.</p>
      ) : (
        <Squelette />
      )}
    </div>
  );
}
