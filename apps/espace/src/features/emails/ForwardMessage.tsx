import { companyName, emailText, forwardRecipients, fullName, type EmailThread } from '@legarec/contracts';
import { Alerte, Bouton, Champ, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';

/**
 * « Transférer » (lot R, question 277): the message shown, forwarded from the author's own mailbox to a colleague who may
 * read its case, with a note if they wish. Never outside the firm: the API offers the colleagues, and refuses anyone else.
 */
export function ForwardMessage({ mail, from, onClose }: { mail: EmailThread; from: string; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, isPending, error } = useApi(forwardRecipients, `/emails/${mail.id}/forward-recipients`);
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const colleague = data?.items.find((item) => item.id === to);
  const forward = () => {
    if (!colleague) return;
    confirm({
      title: `Transférer ce message à ${fullName(colleague.name)} ?`,
      body: 'Le message part de votre boîte OVH, avec votre note au-dessus. Il ne sort pas du cabinet ; une ligne est ajoutée à l’historique du dossier.',
      confirmLabel: 'Transférer',
      details: [
        { k: 'Destinataire', v: `${fullName(colleague.name)} <${emailText(colleague.address)}>` },
        { k: 'Expéditeur', v: from },
        { k: 'Message', v: mail.subject },
        ...(mail.caseId ? [{ k: 'Dossier', v: `${companyName(mail.debtor)} · ${mail.reference}` }] : []),
        ...(mail.attachment ? [{ k: 'Pièce jointe', v: `${mail.attachment}, non transférée` }] : []),
      ],
      onConfirm: async () => {
        await change(`/emails/${mail.id}/forward`, { body: { to: colleague.id, ...(note.trim() ? { note: note.trim() } : {}) } });
        toast({ message: `Message transféré à ${fullName(colleague.name)}.` });
        onClose();
      },
    });
  };
  return (
    <section
      aria-labelledby="transfert-titre"
      className={layout.stack}
      style={{ padding: 'var(--sp-4)', border: '1px solid var(--border)', borderRadius: 'var(--r-md)' }}
    >
      <h3 id="transfert-titre" className={layout.ficheTitle} style={{ margin: 0 }}>
        Transférer à un collègue
      </h3>
      {error ? (
        <Alerte tone="danger" compact text="La liste des collègues n’a pas pu être chargée. Réessayez." />
      ) : !isPending && !data?.items.length ? (
        <Alerte tone="info" compact text="Aucun collègue ne peut lire ce dossier : le message ne peut pas être transféré." />
      ) : (
        <>
          <Champ
            label="Collègue"
            type="select"
            value={to}
            disabled={isPending}
            options={[
              { value: '', label: isPending ? 'Chargement…' : 'Choisir un collègue' },
              ...(data?.items ?? []).map((item) => ({ value: item.id, label: fullName(item.name) })),
            ]}
            onChange={setTo}
          />
          <Champ
            label="Note"
            optional
            type="textarea"
            rows={3}
            maxLength={2000}
            value={note}
            onChange={setNote}
            help="Ajoutée au-dessus du message transféré."
          />
          {mail.attachment && <span className={layout.hint}>La pièce jointe n’est pas transférée : elle reste dans Legarec.</span>}
        </>
      )}
      <span className={layout.inline}>
        <Bouton variant="primary" size="sm" label="Transférer" disabled={!colleague} onPress={forward} />
        <Bouton variant="secondary" size="sm" label="Annuler" onPress={onClose} />
      </span>
    </section>
  );
}
