import {
  emailText,
  formatDate,
  phoneText,
  REMINDER_EMAIL_LABELS,
  REMINDER_LEVELS,
  reminderAmount,
  reminderEmail,
  type CaseDetail,
  type PaymentLinkChannel,
  type ReminderChannel,
  type ReminderTemplate as Template,
} from '@legarec/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useChange } from '../../lib/data';
import { registerLine } from '../../lib/register';
import { useUser } from '../../lib/session';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Button, Card, Field, Notice, Txt } from '../../ui/kit';
import { caseOf, exact, isMobile, mayOverride, nameOf, refusalOf, valuesOf, type Refusal, type SheetProps } from './shared';

type Detail = { k: string; v: string };
/** Question 214: one message beyond the cap of contacts, with a reason kept with it. */
function useOverride() {
  const confirm = useConfirm();
  return (what: string, details: Detail[], send: (reason: string) => Promise<unknown>) =>
    confirm({
      title: 'Déroger au plafond de contacts ?',
      tone: 'danger',
      body: `Le plafond de contacts de ce débiteur est atteint. ${what} part malgré tout ; la dérogation est notée dans l’historique du dossier et dans le journal d’audit.`,
      confirmLabel: 'Envoyer en dérogation',
      details,
      reasonLabel: 'Motif de la dérogation',
      reasonPlaceholder: 'Ex. : le débiteur a demandé ce message par téléphone…',
      reasonHelp: 'Obligatoire, 10 caractères au moins · conservé avec l’envoi',
      reasonMinLength: 10,
      onConfirm: send,
    });
}

const REMINDER_CHANNELS: { value: ReminderChannel; label: string }[] = [
  { value: 'EMAIL', label: 'E-mail' },
  { value: 'REGISTERED_LETTER', label: 'Courrier recommandé' },
  { value: 'SMS', label: 'SMS' },
];
const TEMPLATES: { value: Template; label: string }[] = [
  { value: 'FIRM', label: 'Relance ferme' },
  { value: 'FRIENDLY', label: 'Rappel amiable' },
  { value: 'FORMAL_NOTICE', label: 'Mise en demeure' },
];
/** By e-mail, the three messages by their level, as in the espace (30/12/2026). */
const EMAILS: typeof TEMPLATES = (['FRIENDLY', 'FIRM', 'FORMAL_NOTICE'] as const).map((value) => ({ value, label: REMINDER_EMAIL_LABELS[value] }));
const templatesOf = (channel: ReminderChannel) => (channel === 'EMAIL' ? EMAILS : TEMPLATES);
const ABOUT: Record<ReminderChannel, string> = {
  EMAIL: 'Par e-mail, la relance part avec le texte validé du modèle.',
  REGISTERED_LETTER:
    'Le courrier part avec le texte validé du modèle, en lettre recommandée avec accusé de réception, à l’adresse postale du dossier. Une copie est classée dans les documents du dossier.',
  SMS: 'Par SMS, la relance part avec le texte du modèle « Relance SMS J+21 » en service, suivi de « STOP : répondez STOP », vers un mobile du dossier.',
};
/** Whom each channel reaches: only what the case holds, as the API refuses any other. */
const reached = (data: CaseDetail, channel: ReminderChannel) =>
  channel === 'EMAIL' ? valuesOf(data, 'EMAIL') : channel === 'SMS' ? valuesOf(data, 'PHONE').filter(isMobile) : [data.mainContact.address].filter(Boolean);
const first = (data: CaseDetail, channel: ReminderChannel) => {
  const all = reached(data, channel);
  const main = channel === 'EMAIL' ? data.mainContact.email : channel === 'SMS' ? data.mainContact.phone : data.mainContact.address;
  return all.includes(main) ? main : (all[0] ?? '');
};
const written = (channel: ReminderChannel, value: string) => (channel === 'EMAIL' ? emailText(value) : channel === 'SMS' ? phoneText(value) : value);

export function ReminderSheet({ data, onClose }: SheetProps) {
  const change = useChange();
  const confirm = useConfirm();
  const override = useOverride();
  const toast = useToast();
  const user = useUser();
  // Before the first letter, the only reminder is the friendly one by registered letter (question 83).
  const [comparing, setComparing] = useState(false);
  const [channel, setChannel] = useState<ReminderChannel>(data.firstLetter ? 'EMAIL' : 'REGISTERED_LETTER');
  const [template, setTemplate] = useState<Template>(data.firstLetter ? 'FIRM' : 'FRIENDLY');
  const [recipient, setRecipient] = useState(() => first(data, channel));
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const registered = channel === 'REGISTERED_LETTER';
  const smsNotice = channel === 'SMS' && template === 'FORMAL_NOTICE';
  const blocked = !data.firstLetter && !(registered && template === 'FRIENDLY');
  const choices = reached(data, channel);
  /** The message as the debtor would receive it, the access code masked; without it, the reminder may still leave. */
  const asked = channel === 'EMAIL' && !blocked && recipient ? { template, caseId: data.id, recipient } : null;
  const email = useQuery({
    queryKey: ['reminder-email', asked],
    queryFn: () => api(reminderEmail, '/documents/compose/email', { method: 'POST', body: asked }),
    enabled: asked !== null,
    gcTime: 60_000,
    retry: false,
  }).data;
  const [shown, setShown] = useState(false);
  const details = [
    { k: 'Débiteur', v: nameOf(data) },
    { k: 'Canal', v: REMINDER_CHANNELS.find((item) => item.value === channel)!.label },
    { k: 'Modèle', v: templatesOf(channel).find((item) => item.value === template)!.label },
    ...(email?.subject ? [{ k: 'Objet', v: email.subject }] : []),
    { k: 'Destinataire', v: written(channel, recipient) },
    channel === 'SMS'
      ? { k: 'Texte', v: 'Modèle « Relance SMS J+21 » en service, avec « STOP : répondez STOP »' }
      : { k: 'Montant', v: exact(reminderAmount(REMINDER_LEVELS[template], data)) },
    { k: 'Premier courrier', v: data.firstLetter ? `${data.firstLetter.reference} du ${formatDate(data.firstLetter.date)}` : 'Cette relance' },
  ];
  const post = async (capOverride?: string) => {
    try {
      await change(`/cases/${data.id}/reminders`, { body: { channel, template, recipient, ...(capOverride ? { capOverride } : {}) } });
    } catch (error) {
      const reason = refusalOf(error);
      if (!reason) throw error;
      return setRefusal(reason);
    }
    toast({ message: capOverride ? 'Relance envoyée, en dérogation au plafond de contacts.' : 'Relance envoyée.' });
    onClose();
  };
  const send = async () => {
    // Information only: the letter may leave whatever the register says (question 342).
    setComparing(true);
    const compared = registered && data.register ? [await registerLine(data.register.siret, data.mainContact.address)] : [];
    setComparing(false);
    confirm({
      title: 'Envoyer cette relance ?',
      tone: registered ? 'danger' : 'primary',
      body: `${registered ? 'Une lettre recommandée ne peut plus être annulée une fois envoyée. ' : ''}La relance part immédiatement ; l’envoi est ajouté à l’historique du dossier. Les mentions obligatoires du modèle sont ajoutées automatiquement.`,
      confirmLabel: 'Envoyer la relance',
      details: [...details, ...compared],
      onConfirm: () => post(),
    });
  };
  return (
    <Sheet
      title={`Nouvelle relance — niveau ${data.remindersSent + 1}`}
      onClose={onClose}
      foot={
        <>
          {refusal?.code === 'CONTACT_CAP' && !registered && mayOverride(user.role) && (
            <Button look="secondary" label="Déroger au plafond" onPress={() => override('Cette relance', details, post)} />
          )}
          <Button icon="send" label="Envoyer la relance" busy={comparing} disabled={blocked || smsNotice || !recipient} onPress={() => void send()} />
        </>
      }
    >
      <Select
        label="Canal"
        value={channel}
        options={REMINDER_CHANNELS}
        onChange={(next) => {
          setChannel(next);
          setRecipient(first(data, next));
          setRefusal(null);
        }}
      />
      <Select
        label="Modèle"
        value={template}
        options={templatesOf(channel)}
        onChange={(next) => {
          setTemplate(next);
          setRefusal(null);
        }}
      />
      <Recipient channel={channel} value={recipient} choices={choices} onChange={setRecipient} />
      <Notice tone="info" text={ABOUT[channel]} />
      {email?.subject && email.text && (
        <Card title="Objet de l’e-mail">
          <Txt>{email.subject}</Txt>
          <Button look="secondary" label={shown ? 'Masquer le message' : 'Voir le message'} onPress={() => setShown(!shown)} />
          {shown && <Txt selectable>{email.text}</Txt>}
        </Card>
      )}
      {smsNotice && !blocked && <Notice tone="danger" text="Une mise en demeure ne part pas par SMS : choisissez l’e-mail ou le courrier recommandé." />}
      {blocked && (
        <Notice
          tone="danger"
          text="Aucun premier courrier n’est enregistré pour ce dossier. Le premier courrier est toujours le rappel amiable par courrier recommandé : aucun e-mail ni SMS ne part avant lui, et chaque relance suivante rappelle sa référence et sa date."
        />
      )}
      {refusal && <Notice tone="danger" text={`La relance n’est pas partie : ${refusal.text}.`} />}
    </Sheet>
  );
}

const NOBODY: Record<ReminderChannel, string> = {
  EMAIL: 'Le dossier n’a aucune adresse e-mail.',
  SMS: 'Le dossier n’a aucun numéro de mobile : un SMS ne part que vers un mobile.',
  REGISTERED_LETTER: 'Le dossier n’a pas d’adresse postale.',
};
function Recipient(props: { channel: ReminderChannel; value: string; choices: string[]; onChange: (value: string) => void }) {
  const { channel, value, choices, onChange } = props;
  if (choices.length === 0) return <Notice tone="warning" text={NOBODY[channel]} />;
  return (
    <Select
      label="Destinataire"
      value={value}
      options={choices.map((item) => ({ value: item, label: written(channel, item) }))}
      disabled={choices.length === 1}
      onChange={onChange}
    />
  );
}

const LINK_CHANNELS: { value: PaymentLinkChannel; label: string }[] = [
  { value: 'EMAIL', label: 'E-mail' },
  { value: 'SMS', label: 'SMS' },
];
/** The address of the payment portal and how to sign in: never the code itself. */
export function PaymentLinkSheet({ data, onClose }: SheetProps) {
  const change = useChange();
  const confirm = useConfirm();
  const override = useOverride();
  const toast = useToast();
  const user = useUser();
  const [channel, setChannel] = useState<PaymentLinkChannel>(reached(data, 'EMAIL').length || !reached(data, 'SMS').length ? 'EMAIL' : 'SMS');
  const [recipient, setRecipient] = useState(() => first(data, channel));
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const details = [
    { k: 'Débiteur', v: caseOf(data) },
    { k: 'Canal', v: LINK_CHANNELS.find((item) => item.value === channel)!.label },
    { k: 'Destinataire', v: written(channel, recipient) },
    { k: 'Montant dû', v: exact(data.amount) },
    { k: 'Contenu', v: 'Adresse de l’espace de paiement et identification (sans le code de paiement)' },
  ];
  const post = async (capOverride?: string) => {
    setRefusal(null);
    try {
      await change(`/cases/${data.id}/payment-links`, { body: { channel, recipient, ...(capOverride ? { capOverride } : {}) } });
    } catch (error) {
      const reason = refusalOf(error);
      if (!reason) throw error;
      return setRefusal(reason);
    }
    toast({ message: capOverride ? 'Lien de paiement envoyé, en dérogation au plafond de contacts.' : 'Lien de paiement envoyé.' });
    onClose();
  };
  const send = () =>
    confirm({
      title: 'Envoyer le lien de paiement ?',
      body: `Le ${channel === 'EMAIL' ? 'message part de votre boîte OVH' : 'SMS part'} immédiatement ; l’envoi est ajouté à l’historique du dossier. Le code de paiement n’y figure jamais.`,
      confirmLabel: 'Envoyer le lien',
      details,
      onConfirm: () => post(),
    });
  return (
    <Sheet
      title="Envoyer un lien de paiement"
      onClose={onClose}
      foot={
        <>
          {refusal?.code === 'CONTACT_CAP' && mayOverride(user.role) && (
            <Button look="secondary" label="Déroger au plafond" onPress={() => override(channel === 'SMS' ? 'Ce SMS' : 'Cet e-mail', details, post)} />
          )}
          <Button icon="send" label="Envoyer le lien" disabled={!recipient} onPress={send} />
        </>
      }
    >
      <Select
        label="Canal"
        value={channel}
        options={LINK_CHANNELS}
        onChange={(next) => {
          setChannel(next);
          setRecipient(first(data, next));
          setRefusal(null);
        }}
      />
      <Recipient channel={channel} value={recipient} choices={reached(data, channel)} onChange={setRecipient} />
      <Notice
        tone="info"
        text="Le débiteur reçoit l’adresse de l’espace de paiement et la manière de s’identifier ; il y trouve le montant dû, le virement et le chèque. Plafond de contacts, plages horaires et litige s’appliquent."
      />
      {refusal && <Notice tone="danger" text={`Le lien n’est pas parti : ${refusal.text}.`} />}
    </Sheet>
  );
}

/** An answer in the payment portal: the debtor is told by an e-mail that says nothing of it. */
export function PortalMessageSheet({ data, onClose }: SheetProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [text, setText] = useState('');
  const send = () =>
    confirm({
      title: 'Envoyer cette réponse au débiteur ?',
      body: 'Elle apparaît dans son espace paiement ; un e-mail l’avertit sans reprendre le contenu.',
      confirmLabel: 'Envoyer la réponse',
      details: [
        { k: 'Débiteur', v: nameOf(data) },
        { k: 'Message', v: text.slice(0, 120) },
      ],
      onConfirm: async () => {
        await change(`/cases/${data.id}/portal-messages`, { body: { text } });
        toast({ message: 'Réponse envoyée dans l’espace paiement.' });
        onClose();
      },
    });
  return (
    <Sheet
      title="Répondre dans l’espace paiement"
      onClose={onClose}
      foot={<Button icon="send" label="Envoyer la réponse" disabled={!text.trim()} onPress={send} />}
    >
      <Field label="Message" multiline autoFocus value={text} onChangeText={setText} />
    </Sheet>
  );
}
