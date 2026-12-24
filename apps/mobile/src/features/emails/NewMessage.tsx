import {
  companyName,
  emailText,
  fullName,
  outgoingMessage,
  phoneText,
  recipientSuggestions,
  type BillingRecipients,
  type EmailDraft,
  type MessageTemplate,
} from '@legarec/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { z } from 'zod';
import { api } from '../../lib/api';
import { useChange } from '../../lib/data';
import { errorsOf } from '../../lib/errors';
import { useDebounced } from '../../lib/useDebounced';
import { useConfirm, useToast } from '../../ui/feedback';
import { Select, Toggle } from '../../ui/forms';
import { Button, Card, css, Field, Notice, Row, Txt } from '../../ui/kit';
import { ContactCap, isContactCap } from '../ContactCap';
import { useAct } from '../useAct';
import { useKeepTyped } from '../useKeepTyped';
import { paragraphsOf, quotaOf, senderText, sent, type Sender } from './mailbox';

/** A document of the billing joined in PDF: to a contact of its creditor only. */
export interface DocumentToSend extends BillingRecipients {
  id: string;
  /** « Facture », « Avoir », « Devis » or « Contrat »: names it in the subject. */
  word: string;
}
/** A known address: the message is filed with its case, or with its creditor. */
type Known = z.infer<typeof recipientSuggestions>['items'][number];
const ADDRESS = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/iu;
const filedWith = (item: Known) => (item.kind === 'DEBTOR' ? `${companyName(item.label)} · ${item.reference ?? ''}` : companyName(item.label));
/** A draft written to a contact of a creditor keeps its creditor. */
const knownOf = (draft?: EmailDraft): Known | null =>
  draft?.creditor && !draft.caseId
    ? { kind: 'CREDITOR', email: draft.to, name: null, label: draft.creditor.name, caseId: null, reference: null, creditorId: draft.creditor.id }
    : null;

/** Text only, sent from the mailbox of the author with their signature; confirmed with its summary, or kept as a draft. */
export function NewMessage(props: { sender: Sender; templates: MessageTemplate[]; draft?: EmailDraft; attachment?: DocumentToSend }) {
  const { sender, templates, draft, attachment } = props;
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { act, busy } = useAct();
  const [form, setForm] = useState({
    to: draft?.to ?? attachment?.contacts[0]?.email ?? '',
    subject: draft?.subject ?? (attachment ? `${attachment.word} ${attachment.number}` : ''),
    text: draft?.text ?? '',
  });
  const [opened] = useState(form);
  const [known, setKnown] = useState(() => knownOf(draft));
  const [template, setTemplate] = useState('');
  const [statement, setStatement] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Stopped by the cap of contacts of the debtor: nothing has left. */
  const [capped, setCapped] = useState(false);
  const set = (part: Partial<typeof form>) => {
    setForm({ ...form, ...part });
    setErrors({});
    setCapped(false);
  };
  const { to, subject, text } = form;
  const changed = to !== opened.to || subject !== opened.subject || text !== opened.text;
  const leave = useKeepTyped(changed && !!(to + subject + text).trim());
  const recipient = draft?.caseId ? draft.recipient : null;
  const caseId = draft?.caseId ?? (known?.kind === 'DEBTOR' ? known.caseId : null);
  const creditorId = known?.kind === 'CREDITOR' ? known.creditorId : null;
  // To a creditor once one is picked, else to a debtor; an address typed freely may be either.
  const audience = creditorId ? 'CREDITOR' : caseId ? 'DEBTOR' : null;
  const offered = attachment ? [] : templates.filter((item) => item.use !== 'REPLY' && (audience === null || item.audience === audience));
  const quota = quotaOf(sender);
  const details = [
    { k: 'De', v: senderText(sender) },
    { k: 'À', v: emailText(to.trim()) },
    { k: 'Objet', v: subject.trim() },
    ...(recipient ? [{ k: 'Dossier', v: `${companyName(recipient.name)} · ${recipient.reference}` }] : []),
    ...(known ? [{ k: known.kind === 'DEBTOR' ? 'Dossier' : 'Créancier', v: filedWith(known) }] : []),
    ...(caseId && statement ? [{ k: 'Pièce jointe', v: 'Relevé de compte' }] : []),
    ...(attachment ? [{ k: 'Pièce jointe', v: attachment.fileName }] : []),
  ];

  const post = async (body: z.infer<typeof outgoingMessage>) => {
    try {
      await sent(change('/emails/messages', { body }));
    } catch (error) {
      if (isContactCap(error)) return setCapped(true);
      throw error;
    }
    // The message has left: a clean-up that fails must not suggest sending it again.
    const cleaned = draft
      ? await change(`/emails/drafts/${draft.id}`, { method: 'DELETE' }).then(
          () => true,
          () => false,
        )
      : true;
    const message = body.capOverride ? 'Message envoyé, en dérogation au plafond de contacts.' : 'Message envoyé.';
    toast({ message: cleaned ? message : `${message} Le brouillon n’a pas pu être supprimé : supprimez-le, ne le renvoyez pas.` });
    leave();
  };
  /** The message as the API takes it, or null with what is wrong said under each field. */
  const written = (capOverride?: string) => {
    const read = outgoingMessage.safeParse({
      to: to.trim(),
      subject,
      paragraphs: paragraphsOf(text),
      caseId,
      creditorId,
      statement: !!caseId && statement,
      ...(attachment ? { documentId: attachment.id } : {}),
      capOverride,
    });
    if (read.success) return read.data;
    const found = errorsOf(read.error);
    setErrors({
      ...(found.to ? { to: found.to } : {}),
      ...(found.subject ? { subject: subject.trim() ? found.subject : 'Indiquez l’objet du message.' } : {}),
      ...(Object.keys(found).some((key) => key.startsWith('paragraphs'))
        ? { text: text.trim() ? 'Un paragraphe est trop long : séparez-le par une ligne vide.' : 'Écrivez le message.' }
        : {}),
    });
    return null;
  };
  const send = () => {
    const body = written();
    if (!body) return;
    confirm({
      title: 'Envoyer ce message ?',
      body: `Il part de votre boîte OVH, avec votre signature${attachment ? ' et le PDF joint' : ''}. Une copie est placée dans vos éléments envoyés${caseId ? ' et dans l’historique du dossier' : ''}.`,
      confirmLabel: 'Envoyer',
      details,
      onConfirm: () => post(body),
    });
  };
  const save = async () => {
    const body = { id: draft?.id, to: to.trim(), subject: subject.trim(), text, caseId, creditorId };
    if (await act(() => change('/emails/drafts', { body, schema: z.object({ id: z.string() }) }), 'Brouillon enregistré.')) leave();
  };
  const pick = (id: string) => {
    const next = offered.find((item) => item.id === id);
    const previous = templates.find((item) => item.id === template);
    setTemplate(id);
    if (!next) return;
    const before = form;
    // The subject typed stays; the one of the template left goes with it.
    set({ subject: !subject.trim() || subject === previous?.subject ? next.subject : subject, text: next.text });
    if (text.trim() && text !== next.text)
      toast({
        message: `Modèle « ${next.name} » inséré.`,
        undo: () => {
          setForm(before);
          setTemplate(template);
        },
      });
  };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={css.grow}>
      <ScrollView contentContainerStyle={css.page} keyboardShouldPersistTaps="handled">
        <Card>
          <Txt kind="small">Envoyé depuis {emailText(sender.address)}, votre adresse</Txt>
          {attachment ? (
            <Select
              label="Destinataire"
              value={to}
              help={`Contacts du créancier. Pièce jointe : ${attachment.fileName}.`}
              options={attachment.contacts.map((item) => ({ value: item.email, label: `${fullName(item.name)} <${emailText(item.email)}>` }))}
              onChange={(value) => set({ to: value })}
            />
          ) : (
            <Field
              label="Destinataire"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="nom@entreprise.fr"
              maxLength={254}
              editable={!recipient}
              help={
                recipient
                  ? `Contact du dossier ${companyName(recipient.name)} · ${recipient.reference}.`
                  : known
                    ? `Rattaché au ${known.kind === 'DEBTOR' ? 'dossier' : 'créancier'} ${filedWith(known)}.`
                    : 'Cherchez un débiteur, un créancier ou une référence de dossier, ou saisissez une adresse.'
              }
              value={to}
              error={errors.to}
              onChangeText={(value) => {
                // Another address: no longer the one picked, nor its case or its creditor.
                setKnown(null);
                set({ to: value });
              }}
            />
          )}
          {!attachment && !draft?.caseId && !known && (
            <Suggestions
              typed={to}
              onPick={(item) => {
                setKnown(item);
                set({ to: item.email });
              }}
            />
          )}
          <Field label="Objet" maxLength={150} value={subject} error={errors.subject} onChangeText={(value) => set({ subject: value })} />
          {offered.length > 0 && (
            <Select
              label="Modèle"
              value={template}
              options={[{ value: '', label: 'Aucun (message libre)' }, ...offered.map((item) => ({ value: item.id, label: item.name }))]}
              onChange={pick}
            />
          )}
          <Field
            label="Message"
            help="Une ligne vide commence un nouveau paragraphe."
            multiline
            maxLength={20_000}
            value={text}
            error={errors.text}
            onChangeText={(value) => set({ text: value })}
          />
          {!!caseId && <Toggle label="Joindre le relevé de compte" value={statement} onChange={setStatement} />}
        </Card>
        <Signature sender={sender} filed={!!caseId} />
        {!!quota.text && <Notice tone={quota.left <= 0 ? 'danger' : 'warning'} text={quota.text} />}
        {capped && (
          <ContactCap
            what="Cet e-mail"
            details={details}
            onOverride={async (reason) => {
              const body = written(reason);
              if (body) await post(body);
            }}
          />
        )}
        <Button icon="send" label="Envoyer" disabled={quota.left <= 0} onPress={send} />
        {/* A draft keeps no attachment: the document is sent at once, or again from Facturation. */}
        {!attachment && (
          <Button look="secondary" label="Enregistrer le brouillon" busy={busy} disabled={!text.trim() && !subject.trim()} onPress={() => void save()} />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** The known addresses matching what is typed, asked in the body: a name stays out of the address. */
function Suggestions({ typed, onPick }: { typed: string; onPick: (item: Known) => void }) {
  const query = useDebounced(typed.trim());
  const asked = query.length >= 2;
  const { data } = useQuery({
    queryKey: ['/emails/recipients', query],
    queryFn: ({ signal }) => api(recipientSuggestions, '/emails/recipients', { method: 'POST', body: { query: query.slice(0, 80) }, signal }),
    enabled: asked,
  });
  if (!asked || !data) return null;
  const { items, withheld } = data;
  if (items.length > 0)
    return (
      <View accessibilityLabel="Adresses connues">
        {items.map((item, index) => {
          const hint = `${item.kind === 'DEBTOR' ? 'Débiteur' : 'Créancier'} · ${filedWith(item)}${item.name ? ` · ${fullName(item.name)}` : ''}`;
          const email = emailText(item.email);
          return (
            <Row
              key={`${item.kind}:${item.caseId ?? item.creditorId}:${item.email}`}
              label={`${email}. ${hint}`}
              hint="Choisit cette adresse"
              chevron={false}
              last={index === items.length - 1}
              onPress={() => onPick(item)}
            >
              <Txt kind="strong">{email}</Txt>
              <Txt kind="small">{hint}</Txt>
            </Row>
          );
        })}
      </View>
    );
  if (ADDRESS.test(query)) return null;
  const many = withheld > 1 ? 's' : '';
  return (
    <Txt kind="small">
      {withheld > 0
        ? `${withheld} adresse${many} trouvée${many}, mais dans des dossiers que vous ne suivez pas : seul leur gestionnaire peut y écrire.`
        : 'Aucune adresse connue pour cette recherche. Vous pouvez saisir l’adresse entière.'}
    </Txt>
  );
}

const Signature = ({ sender, filed }: { sender: Sender; filed: boolean }) => (
  <Card title="Signature ajoutée">
    <View accessible>
      <Txt kind="strong">{fullName(sender.name)}</Txt>
      <Txt color="text-2">{sender.roleLabel}</Txt>
      <Txt color="text-2">
        {[emailText(sender.address), phoneText(sender.phone), sender.extension && `poste ${sender.extension}`].filter(Boolean).join(' · ')}
      </Txt>
      <Txt color="text-2">
        {sender.firmAddress} · {sender.website}
      </Txt>
    </View>
    <Txt kind="small">
      {filed
        ? 'Les mentions du recouvrement amiable (article L111-8) sont ajoutées en bas du message.'
        : 'Le destinataire peut répondre directement à ce message.'}
    </Txt>
  </Card>
);
