import { companyName, emailText, forwardRecipients, fullName, type EmailThread, caseLabel } from '@legarec/contracts';
import { Alerte, Bouton, Champ, ChampChoix, useConfirm, useToast, ChampEmail } from '@legarec/ui';
import { checkEmail } from '../../app/emailCheck';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';
import css from './Emails.module.css';
import { refusalText } from './refusals';

/** To a colleague of the list, or to an address outside the firm (question 291, 07/12/2026). */
type Target = 'COLLEAGUE' | 'OUTSIDE';
const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/**
 * « Transférer » (lot R, questions 277 and 291): the message shown, forwarded from the author's own mailbox to a colleague
 * who may read its case, or to an address outside the firm, with a note if they wish. Confirmed with a summary; the API
 * refuses the debtor, an address of the firm typed by hand and anyone it does not offer, and writes a forward outside the
 * firm to the audit log. The worker sends it.
 */
export function ForwardMessage({ mail, from, onClose }: { mail: EmailThread; from: string; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, isPending, error, refetch } = useApi(forwardRecipients, `/emails/${mail.id}/forward-recipients`);
  const [target, setTarget] = useState<Target>('COLLEAGUE');
  const [to, setTo] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  /** Why the API refused the forward, said in the panel; nothing has left. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const colleague = target === 'COLLEAGUE' ? data?.items.find((item) => item.id === to) : undefined;
  const outside = address.trim().toLowerCase();
  const wrongAddress = target === 'OUTSIDE' && outside !== '' && (!ADDRESS.test(outside) || outside.endsWith('@legarec.fr'));
  const ready = target === 'COLLEAGUE' ? !!colleague : outside !== '' && !wrongAddress;
  const common = [
    { k: 'Expéditeur', v: from },
    { k: 'Message', v: mail.subject },
    ...(mail.caseId ? [{ k: 'Dossier', v: `${companyName(mail.debtor)} · ${caseLabel(mail.siret, mail.reference)}` }] : []),
    ...(mail.attachment ? [{ k: 'Pièce jointe', v: `${mail.attachment}, non transférée` }] : []),
  ];
  const withNote = note.trim() ? { note: note.trim() } : {};
  /** Sent, or refused with its reason (the confirmation closes); an unknown failure keeps the confirmation open. */
  const send = async (body: { to: string } | { address: string }, done: string) => {
    setRefusal(null);
    try {
      await change(`/emails/${mail.id}/forward`, { body: { ...body, ...withNote } });
    } catch (failure) {
      const reason = refusalText(failure);
      if (reason === null) throw failure;
      setRefusal(reason);
      return;
    }
    toast({ message: done });
    onClose();
  };
  const forward = () => {
    if (!ready) return;
    if (colleague) {
      confirm({
        title: `Transférer ce message à ${fullName(colleague.name)} ?`,
        body: 'Le message part de votre boîte OVH, avec votre note au-dessus. Il ne sort pas du cabinet ; une ligne est ajoutée à l’historique du dossier.',
        confirmLabel: 'Transférer',
        details: [{ k: 'Destinataire', v: `${fullName(colleague.name)} <${emailText(colleague.address)}>` }, ...common],
        onConfirm: () => send({ to: colleague.id }, `Message transféré à ${fullName(colleague.name)}.`),
      });
      return;
    }
    confirm({
      title: `Transférer ce message hors du cabinet, à ${outside} ?`,
      body: 'Le message part de votre boîte OVH, avec votre note au-dessus, vers une adresse extérieure au cabinet : les informations du débiteur qu’il contient en sortent. Le transfert est noté au journal d’audit et à l’historique du dossier.',
      confirmLabel: 'Transférer hors du cabinet',
      details: [{ k: 'Destinataire', v: `${emailText(outside)} (hors du cabinet)` }, ...common],
      onConfirm: () => send({ address: outside }, `Message transféré à ${outside}.`),
    });
  };
  return (
    <section aria-labelledby="transfert-titre" className={`${layout.stack} ${css.forward}`}>
      <h3 id="transfert-titre" className={css.panelTitle}>
        Transférer le message
      </h3>
      <Champ
        label="Destinataire"
        type="select"
        value={target}
        options={[
          { value: 'COLLEAGUE', label: 'Un collègue du cabinet' },
          { value: 'OUTSIDE', label: 'Une adresse extérieure' },
        ]}
        onChange={(value) => setTarget(value as Target)}
      />
      {target === 'COLLEAGUE' ? (
        error ? (
          <Alerte tone="danger" compact text="La liste des collègues n’a pas pu être chargée." actionLabel="Réessayer" onAction={() => void refetch()} />
        ) : !isPending && !data?.items.length ? (
          <Alerte tone="info" compact text="Aucun collègue ne peut lire ce dossier : le message ne peut pas être transféré." />
        ) : (
          <ChampChoix
            label="Collègue"
            placeholder={isPending ? 'Chargement…' : 'Choisir un collègue'}
            value={to}
            disabled={isPending}
            options={(data?.items ?? []).map((item) => ({ value: item.id, label: fullName(item.name) }))}
            onChange={setTo}
          />
        )
      ) : (
        <>
          <ChampEmail
            label="Adresse e-mail"
            check={checkEmail}
            detailed
            value={address}
            onChange={setAddress}
            maxLength={254}
            help="Hors du cabinet : jamais celle du débiteur. Pour un collègue, choisissez « Un collègue du cabinet »."
            error={
              wrongAddress
                ? outside.endsWith('@legarec.fr')
                  ? 'Pour un collègue, choisissez « Un collègue du cabinet ».'
                  : 'Adresse e-mail invalide.'
                : undefined
            }
          />
          <Alerte
            tone="warning"
            compact
            text="Le message sort du cabinet, avec les informations du débiteur qu’il contient. Le transfert est noté au journal d’audit."
          />
        </>
      )}
      <Champ label="Note" optional type="textarea" rows={3} maxLength={2000} value={note} onChange={setNote} help="Ajoutée au-dessus du message transféré." />
      {mail.attachment && <span className={layout.hint}>La pièce jointe n’est pas transférée : elle reste dans Legarec.</span>}
      {refusal && <Alerte tone="danger" compact title="Message non transféré" text={refusal} />}
      <span className={layout.inline}>
        <Bouton variant="primary" size="sm" label="Transférer" disabled={!ready} onPress={forward} />
        <Bouton variant="secondary" size="sm" label="Annuler" onPress={onClose} />
      </span>
    </section>
  );
}
