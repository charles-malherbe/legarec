import { mailSignature, type MailSignature } from '@legarec/contracts';
import { Signature } from '@legarec/documents/emails/Signature.tsx';
import { Alerte, Bouton, Carte, Squelette, useToast } from '@legarec/ui';
import { useRef } from 'react';
import { useApi } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import css from './Account.module.css';

const words = (data: MailSignature) =>
  [data.name, data.role, data.address, `${data.phone}${data.extension ? ` · poste ${data.extension}` : ''}`, data.firmAddress, data.website].join('\n');

/**
 * « Signature e-mail » (26/12/2026): the signature of the messages of Legarec, drawn by the component that signs them, to be
 * copied into the mailbox of OVH or Outlook, whose messages leave without it.
 */
export function MailSignatureCard() {
  const { data, error, isPending } = useApi(mailSignature, '/account/signature');
  const drawn = useRef<HTMLDivElement>(null);
  const toast = useToast();
  const copy = async () => {
    if (!data || !drawn.current) return;
    const text = words(data);
    try {
      // With its colours for a mail program; the words alone where the browser cannot.
      if (typeof ClipboardItem === 'undefined') await navigator.clipboard.writeText(text);
      else
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([drawn.current.innerHTML], { type: 'text/html' }),
            'text/plain': new Blob([text], { type: 'text/plain' }),
          }),
        ]);
      toast({ message: 'Signature copiée. Collez-la dans les réglages de votre messagerie.' });
    } catch {
      toast({ message: 'La signature n’a pas pu être copiée. Réessayez.', tone: 'danger' });
    }
  };
  return (
    <Carte
      title="Signature e-mail"
      description="Ajoutée automatiquement aux e-mails envoyés depuis Legarec."
      info={
        <>
          <p>« Bien cordialement, » et cette signature sont ajoutés à chaque message : ne les écrivez pas vous-même.</p>
          <p>
            Un e-mail écrit directement dans la messagerie OVH ou dans Outlook ne passe pas par Legarec. Cliquez sur « Copier la signature », puis collez-la
            dans les réglages de signature de votre messagerie.
          </p>
          <p>Le nom, la fonction et le poste viennent de votre compte ; l’adresse et le téléphone, de Paramètres › Cabinet.</p>
        </>
      }
    >
      {isPending ? (
        <Squelette />
      ) : error || !data ? (
        <Alerte tone="danger" compact text="La signature n’a pas pu être chargée. Réessayez." />
      ) : (
        <div className={layout.stack}>
          <div ref={drawn} className={css.signature}>
            <Signature
              sender={{ full_name: data.name, job_title: data.role, email: data.address, extension: data.extension ?? undefined }}
              config={{
                phone: data.phone,
                phone_href: data.phoneHref,
                firm_address: data.firmAddress,
                website_url: data.websiteUrl,
                website_label: data.website,
              }}
            />
          </div>
          <div className={layout.end}>
            <Bouton variant="secondary" icon="copy" label="Copier la signature" onPress={() => void copy()} />
          </div>
        </div>
      )}
    </Carte>
  );
}
