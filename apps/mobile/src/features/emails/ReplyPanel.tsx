import { companyName, emailText, type EmailThread, type MessageTemplate } from '@legarec/contracts';
import { useState } from 'react';
import { useChange } from '../../lib/data';
import { useConfirm, useToast } from '../../ui/feedback';
import { Select, Toggle } from '../../ui/forms';
import { Button, Card, Field, Notice } from '../../ui/kit';
import { ContactCap, isContactCap } from '../ContactCap';
import { useKeepTyped } from '../useKeepTyped';
import { answerOf, caseText, PORTAL_TEXT, quotaOf, senderText, sent, type Sender } from './mailbox';

/** The answers already sent (a failed one tried again), then the one being written. */
export function ReplyPanel({ mail, sender, templates }: { mail: EmailThread; sender: Sender; templates: MessageTemplate[] }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [text, setText] = useState('');
  const [template, setTemplate] = useState('');
  const [statement, setStatement] = useState(false);
  /** The answer the cap of contacts stopped: nothing has left. */
  const [capped, setCapped] = useState<string | null>(null);
  useKeepTyped(!!text.trim());
  const way = answerOf(mail);
  const inSpace = way === 'space';
  const quota = quotaOf(sender);
  const linked = caseText(mail);
  /** The account statement goes with an e-mail of a case only. */
  const offered = mail.source === 'EMAIL' && !!mail.caseId;

  const post = async (message: string, capOverride?: string) => {
    try {
      await sent(change(`/emails/${mail.id}/replies`, { body: { text: message, statement: offered && statement, ...(capOverride ? { capOverride } : {}) } }));
    } catch (error) {
      if (isContactCap(error)) return setCapped(message);
      throw error;
    }
    setCapped(null);
    setText('');
    setTemplate('');
    setStatement(false);
    toast({ message: capOverride ? 'Réponse envoyée, en dérogation au plafond de contacts.' : 'Réponse envoyée.' });
  };
  const details = [
    { k: 'Destinataire', v: inSpace ? `${companyName(mail.debtor)} (espace paiement)` : emailText(mail.email) },
    ...(inSpace ? [] : [{ k: 'Expéditeur', v: senderText(sender) }]),
    ...(linked ? [{ k: 'Dossier', v: linked }] : []),
    ...(offered && statement ? [{ k: 'Pièce jointe', v: 'Relevé de compte' }] : []),
  ];
  const send = (message: string) =>
    confirm({
      title: inSpace ? 'Répondre dans l’espace paiement ?' : `Envoyer cette réponse à ${mail.from} ?`,
      body: inSpace
        ? 'La réponse apparaît dans l’espace paiement ; un e-mail l’avertit sans reprendre le contenu.'
        : `Le message part de votre boîte OVH avec votre signature${mail.caseId ? ' ; une copie est ajoutée à l’historique du dossier' : ''}.`,
      confirmLabel: 'Envoyer',
      details,
      onConfirm: () => post(message),
    });
  const pick = (id: string) => {
    const next = templates.find((item) => item.id === id);
    setTemplate(id);
    if (!next) return;
    const before = text;
    setText(next.text);
    if (before.trim())
      toast({
        message: `Modèle « ${next.name} » inséré.`,
        undo: () => {
          setText(before);
          setTemplate('');
        },
      });
  };
  return (
    <>
      {mail.replies.map((item) =>
        item.status === 'SENT' ? (
          <Notice key={item.id} tone="neutral" title={`Votre réponse · ${item.when}`} text={item.text} />
        ) : (
          <Card key={item.id}>
            <Notice
              tone="danger"
              title="Échec de l’envoi par OVH"
              text={`${item.text}\n\nLe message n’est pas parti ; il n’est pas envoyé par un autre service.`}
            />
            {way !== 'locked' && <Button look="secondary" icon="refresh" label="Nouvelle tentative" onPress={() => send(item.text)} />}
          </Card>
        ),
      )}
      {way === 'locked' && <Notice tone="info" text="Lecture seule : ce dossier est suivi par un autre collaborateur." />}
      {way === 'unreachable' && <Notice tone="info" text="Aucune adresse e-mail laissée : rien ne peut être répondu d’ici." />}
      {(way === 'space' || way === 'email') && (
        <Card title={`Répondre à ${mail.from}`}>
          <Select
            label="Modèle"
            value={template}
            options={[{ value: '', label: 'Aucun (message libre)' }, ...templates.map((item) => ({ value: item.id, label: item.name }))]}
            onChange={pick}
          />
          <Field label="Votre réponse" multiline maxLength={inSpace ? PORTAL_TEXT : 20_000} value={text} onChangeText={setText} />
          {offered && <Toggle label="Joindre le relevé de compte" value={statement} onChange={setStatement} />}
          {capped !== null && <ContactCap what="Cet e-mail" details={details} onOverride={(reason) => post(capped, reason)} />}
          {!inSpace && !!quota.text && <Notice tone={quota.left <= 0 ? 'danger' : 'warning'} text={quota.text} />}
          <Button icon="send" label="Envoyer" disabled={!text.trim() || (!inSpace && quota.left <= 0)} onPress={() => send(text)} />
        </Card>
      )}
    </>
  );
}
