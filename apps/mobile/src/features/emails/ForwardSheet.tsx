import { emailText, forwardRecipients, fullName, type EmailThread } from '@legarec/contracts';
import { useState } from 'react';
import { useApi, useChange } from '../../lib/data';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Button, Failure, Field, Loading, Notice, Txt } from '../../ui/kit';
import { caseText, senderText, sent, type Sender } from './mailbox';

const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const OUTSIDE_WRONG = 'Pour un collègue, choisissez « Un collègue du cabinet ».';

/** To a colleague who may read the case of the message, or to an address outside the firm: never the debtor. */
export function ForwardSheet({ mail, sender, onClose }: { mail: EmailThread; sender: Sender; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, isPending, error, refetch } = useApi(forwardRecipients, `/emails/${mail.id}/forward-recipients`);
  const [target, setTarget] = useState<'COLLEAGUE' | 'OUTSIDE'>('COLLEAGUE');
  const [to, setTo] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const colleague = target === 'COLLEAGUE' ? data?.items.find((item) => item.id === to) : undefined;
  const outside = address.trim().toLowerCase();
  const ours = outside.endsWith('@legarec.fr');
  const wrong = target === 'OUTSIDE' && outside !== '' && (ours || !ADDRESS.test(outside));
  const linked = caseText(mail);
  const common = [
    { k: 'Expéditeur', v: senderText(sender) },
    { k: 'Message', v: mail.subject },
    ...(linked ? [{ k: 'Dossier', v: linked }] : []),
    ...(mail.attachment ? [{ k: 'Pièce jointe', v: `${mail.attachment}, non transférée` }] : []),
  ];
  const post = async (whom: { to: string } | { address: string }, name: string) => {
    await sent(change(`/emails/${mail.id}/forward`, { body: { ...whom, ...(note.trim() ? { note: note.trim() } : {}) } }));
    toast({ message: `Message transféré à ${name}.` });
    onClose();
  };
  const forward = () => {
    if (colleague) {
      const name = fullName(colleague.name);
      return confirm({
        title: `Transférer ce message à ${name} ?`,
        body: 'Le message part de votre boîte OVH, avec votre note au-dessus. Il ne sort pas du cabinet ; une ligne est ajoutée à l’historique du dossier.',
        confirmLabel: 'Transférer',
        details: [{ k: 'Destinataire', v: `${name} <${emailText(colleague.address)}>` }, ...common],
        onConfirm: () => post({ to: colleague.id }, name),
      });
    }
    confirm({
      title: `Transférer ce message hors du cabinet, à ${outside} ?`,
      body: 'Le message part de votre boîte OVH, avec votre note au-dessus, vers une adresse extérieure au cabinet : les informations du débiteur qu’il contient en sortent. Le transfert est noté au journal d’audit et à l’historique du dossier.',
      confirmLabel: 'Transférer hors du cabinet',
      details: [{ k: 'Destinataire', v: `${emailText(outside)} (hors du cabinet)` }, ...common],
      onConfirm: () => post({ address: outside }, outside),
    });
  };
  const ready = target === 'COLLEAGUE' ? !!colleague : outside !== '' && !wrong;
  return (
    <Sheet title="Transférer le message" onClose={onClose} foot={<Button icon="send" label="Transférer" disabled={!ready} onPress={forward} />}>
      <Select
        label="Destinataire"
        value={target}
        options={[
          { value: 'COLLEAGUE', label: 'Un collègue du cabinet' },
          { value: 'OUTSIDE', label: 'Une adresse extérieure' },
        ]}
        onChange={setTarget}
      />
      {target === 'OUTSIDE' ? (
        <>
          <Field
            label="Adresse e-mail"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={254}
            value={address}
            onChangeText={setAddress}
            help="Hors du cabinet : jamais celle du débiteur. Pour un collègue, choisissez « Un collègue du cabinet »."
            error={wrong ? (ours ? OUTSIDE_WRONG : 'Adresse e-mail invalide.') : undefined}
          />
          <Notice
            tone="warning"
            text="Le message sort du cabinet, avec les informations du débiteur qu’il contient. Le transfert est noté au journal d’audit."
          />
        </>
      ) : isPending ? (
        <Loading />
      ) : !data ? (
        <Failure error={error} onRetry={() => void refetch()} />
      ) : data.items.length === 0 ? (
        <Notice tone="info" text="Aucun collègue ne peut lire ce dossier : le message ne peut pas être transféré." />
      ) : (
        <Select
          label="Collègue"
          placeholder="Choisir un collègue"
          value={to}
          options={data.items.map((item) => ({ value: item.id, label: fullName(item.name) }))}
          onChange={setTo}
        />
      )}
      <Field label="Note (facultatif)" help="Ajoutée au-dessus du message transféré." multiline maxLength={2000} value={note} onChangeText={setNote} />
      {!!mail.attachment && <Txt kind="small">La pièce jointe n’est pas transférée : elle reste dans Legarec.</Txt>}
    </Sheet>
  );
}
