import { emailText, supportTicket, ticketSent } from '@legarec/contracts';
import { useState } from 'react';
import { Linking } from 'react-native';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { useUser } from '../../lib/session';
import { useConfirm, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Button, Card, Field, Notice, Txt } from '../../ui/kit';

const MESSAGE_MAX = 5000;
const SUBJECTS = ['Question sur une fonctionnalité', 'Signaler un problème', 'Accès et compte', 'Facturation'];
const ADDRESS = 'support@legarec.fr';

export function Support({ message, setMessage }: { message: string; setMessage: (value: string) => void }) {
  const user = useUser();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [subject, setSubject] = useState(SUBJECTS[0]!);
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState('');
  const [limited, setLimited] = useState(false);
  const send = () => {
    const parsed = supportTicket.safeParse({ subject, message });
    setError(parsed.success ? undefined : parsed.error.issues[0]?.message);
    if (!parsed.success) return;
    setSent('');
    setLimited(false);
    const text = message.trim();
    confirm({
      title: 'Envoyer cette demande au support ?',
      body: 'Le support la reçoit avec votre nom et votre rôle, et vous répond à votre adresse e-mail.',
      details: [
        { k: 'Sujet', v: subject },
        { k: 'Message', v: text.length > 120 ? `${text.slice(0, 120)}…` : text },
        { k: 'Réponse à', v: emailText(user.email) },
      ],
      confirmLabel: 'Envoyer la demande',
      onConfirm: async () => {
        try {
          setSent((await change('/support-tickets', { body: parsed.data, schema: ticketSent })).number);
          setMessage('');
          setSubject(SUBJECTS[0]!);
        } catch (failure) {
          // Ten requests an hour, each one an e-mail: said plainly, with the address that still works.
          if (failure instanceof ApiError && failure.status === 429) return setLimited(true);
          throw failure;
        }
      },
    });
  };
  const write = () =>
    void Linking.openURL(`mailto:${ADDRESS}`).catch(() => toast({ tone: 'danger', message: `Aucune messagerie sur cet appareil. Adresse : ${ADDRESS}` }));
  const count = (value: number) => value.toLocaleString('fr-FR');
  return (
    <Card title="Contacter le support">
      <Txt kind="small">Du lundi au vendredi, 9 h – 18 h · réponse sous un jour ouvré</Txt>
      {!!sent && <Notice tone="success" text={`Demande n° ${sent} envoyée. Vous recevrez la réponse par e-mail.`} />}
      {limited && <Notice tone="warning" text={`Vous avez envoyé beaucoup de demandes cette heure-ci. Réessayez plus tard, ou écrivez à ${ADDRESS}.`} />}
      <Select label="Sujet" value={subject} options={SUBJECTS.map((value) => ({ value, label: value }))} onChange={setSubject} />
      <Field
        label="Message"
        multiline
        maxLength={MESSAGE_MAX}
        value={message}
        error={error}
        placeholder="Décrivez votre question, sans nom ni référence de dossier."
        help={`${count(message.trim().length)} / ${count(MESSAGE_MAX)} caractères · au moins 10. Votre nom et votre rôle sont joints.`}
        onChangeText={(value) => {
          setMessage(value);
          if (error && supportTicket.safeParse({ subject, message: value }).success) setError(undefined);
        }}
      />
      <Button icon="send" label="Envoyer la demande" onPress={send} />
      <Txt kind="small">Ou directement</Txt>
      <Button look="link" icon="mail" label={ADDRESS} onPress={write} />
    </Card>
  );
}
