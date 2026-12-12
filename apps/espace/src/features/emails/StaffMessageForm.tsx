import { companyName, emailText, fullName, phoneText, recipientSuggestions, type EmailDraft, type mailboxData, type MessageTemplate } from '@legarec/contracts';
import { Alerte, Bouton, Carte, Case, Champ, ChampChoix, EditeurTexte, useConfirm, useToast } from '@legarec/ui';
import { useDebouncedValue } from '@mantine/hooks';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { api } from '../../app/api';
import { isContactCap, PlafondAtteint } from '../../app/contactCap';
import { useChange } from '../../app/data';
import { DOCUMENT_WORDS, type DocumentToSend } from '../billing/billingPdf';
import layout from '@legarec/ui/layout.module.css';
import css from './Emails.module.css';
import { refusalText } from './refusals';

const draftSaved = z.object({ id: z.string() });
type Sender = z.infer<typeof mailboxData>['sender'];
/** A known address picked in « Destinataire »: the message is filed with its case, or with its creditor (07/12/2026). */
type Known = z.infer<typeof recipientSuggestions>['items'][number];
const keyOf = (item: Known) => `${item.kind}:${item.caseId ?? item.creditorId}:${item.email}`;
const hintOf = (item: Known) =>
  item.kind === 'DEBTOR'
    ? `Débiteur · ${companyName(item.label)} · ${item.reference ?? ''}`
    : `Créancier · ${companyName(item.label)}${item.name ? ` · ${fullName(item.name)}` : ''}`;
export interface MessageRecipient {
  email: string;
  name: string;
  isDebtor: boolean;
  caseId: string;
  reference: string;
}
export interface StaffMessageFormProps {
  sender: Sender;
  recipient?: MessageRecipient;
  templates?: MessageTemplate[];
  draft?: EmailDraft;
  /** Address known beforehand, outside any debtor's case (a creditor's contact). */
  initialTo?: string;
  /** A document of the billing joined in PDF: to a contact of its creditor only (V3). */
  attachment?: DocumentToSend;
  onClose: () => void;
}

/**
 * Text with its marks only (bold, italic, lists: `messageText.ts`), never HTML: the API reads it into blocks that the
 * template escapes, then sends it from the employee's OVH mailbox.
 */
export function StaffMessageForm({ sender, recipient, templates = [], draft, initialTo = '', attachment, onClose }: StaffMessageFormProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [to, setTo] = useState(draft?.to ?? recipient?.email ?? attachment?.contacts[0]?.email ?? initialTo);
  const [subject, setSubject] = useState(draft?.subject ?? (attachment ? `${DOCUMENT_WORDS[attachment.kind]} ${attachment.number}` : ''));
  const [text, setText] = useState(draft?.text ?? '');
  const [template, setTemplate] = useState('');
  const [statement, setStatement] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /** Stopped by the cap of contacts of the debtor (question 241): nothing has left. */
  const [capped, setCapped] = useState(false);
  // A draft written to a creditor's contact keeps its creditor (07/12/2026).
  const [known, setKnown] = useState<Known | null>(
    draft?.creditor && !draft.caseId
      ? { kind: 'CREDITOR', email: draft.to, name: null, label: draft.creditor.name, caseId: null, reference: null, creditorId: draft.creditor.id }
      : null,
  );
  /** The known addresses matching what is typed, searched by the API (never in the address bar). */
  const [found, setFound] = useState<{ query: string; items: Known[] }>({ query: '', items: [] });
  const [typed] = useDebouncedValue(to.trim(), 250);
  const searching = !recipient && !attachment && !draft?.caseId && !known && typed.length >= 2;
  useEffect(() => {
    if (!searching) return;
    let live = true;
    api(recipientSuggestions, '/emails/recipients', { method: 'POST', body: { query: typed } }).then(
      (answer) => {
        if (live) setFound({ query: typed, items: answer.items });
      },
      // No proposal: the address can still be typed whole.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [searching, typed]);
  const proposals = searching && found.query === typed ? found.items : [];
  const caseId = recipient?.caseId ?? draft?.caseId ?? (known?.kind === 'DEBTOR' ? known.caseId : null);
  const creditorId = known?.kind === 'CREDITOR' ? known.creditorId : null;
  // The form opens below the button: bring the keyboard to it.
  useEffect(() => document.getElementById('message-to')?.focus(), []);
  const left = sender.hourlyQuota - sender.sentThisHour;
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((item) => item.trim())
    .filter(Boolean);
  const valid = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(to.trim()) && subject.trim() && paragraphs.length > 0 && left > 0;
  const details = () => [
    { k: 'De', v: `${fullName(sender.name)} <${emailText(sender.address)}>` },
    { k: 'À', v: emailText(to) },
    { k: 'Objet', v: subject },
    ...(recipient ? [{ k: 'Dossier', v: `${companyName(recipient.name)} · ${recipient.reference}` }] : []),
    ...(known?.kind === 'DEBTOR' ? [{ k: 'Dossier', v: `${companyName(known.label)} · ${known.reference ?? ''}` }] : []),
    ...(known?.kind === 'CREDITOR' ? [{ k: 'Créancier', v: companyName(known.label) }] : []),
    ...(caseId && statement ? [{ k: 'Pièce jointe', v: 'Relevé de compte' }] : []),
    ...(attachment ? [{ k: 'Pièce jointe', v: attachment.fileName }] : []),
  ];
  const post = async (capOverride?: string) => {
    setFailure(null);
    setCapped(false);
    try {
      await change('/emails/messages', {
        body: {
          to,
          subject,
          paragraphs,
          caseId,
          ...(creditorId ? { creditorId } : {}),
          statement: !!caseId && statement,
          ...(attachment ? { documentId: attachment.id } : {}),
          ...(capOverride ? { capOverride } : {}),
        },
      });
    } catch (error) {
      if (isContactCap(error)) {
        setCapped(true);
        return;
      }
      // A known refusal is said under the form and the confirmation closes; an unknown failure keeps it open.
      const reason = refusalText(error);
      if (reason === null) throw error;
      setFailure(reason);
      return;
    }
    // The message has left: a failed clean-up must not suggest sending it again.
    const cleaned = draft
      ? await change(`/emails/drafts/${draft.id}`, { method: 'DELETE' }).then(
          () => true,
          () => false,
        )
      : true;
    const sent = capOverride ? 'Message envoyé, en dérogation au plafond de contacts.' : 'Message envoyé.';
    toast({ message: cleaned ? sent : `${sent} Le brouillon n’a pas pu être supprimé : supprimez-le, ne le renvoyez pas.` });
    onClose();
  };
  const send = () =>
    confirm({
      title: 'Envoyer ce message ?',
      body: attachment
        ? 'Il part de votre boîte OVH, avec votre signature et le PDF joint. Une copie est placée dans vos éléments envoyés.'
        : 'Il part de votre boîte OVH, avec votre signature. Une copie est placée dans vos éléments envoyés et dans l’historique du dossier.',
      confirmLabel: 'Envoyer',
      details: details(),
      onConfirm: () => post(),
    });
  const pick = (id: string) => {
    const next = templates.find((item) => item.id === id);
    setTemplate(id);
    if (!next) return;
    const before = { subject, text };
    setSubject(subject || next.subject);
    setText(next.text);
    if (before.text.trim())
      toast({
        message: `Modèle « ${next.name} » inséré.`,
        undo: () => {
          setSubject(before.subject);
          setText(before.text);
          setTemplate('');
        },
      });
  };
  const saveDraft = async () => {
    try {
      await change('/emails/drafts', { body: { id: draft?.id, to, subject, text, caseId, creditorId }, schema: draftSaved });
      toast({ message: 'Brouillon enregistré.' });
      onClose();
    } catch {
      toast({ message: 'Le brouillon n’a pas été enregistré. Votre texte est conservé à l’écran : réessayez.' });
    }
  };
  return (
    <Carte title="Nouveau message" description={`Envoyé depuis ${sender.address}, votre adresse`} actionLabel="Fermer" onAction={onClose}>
      <div className={layout.stack}>
        <div className={layout.form}>
          {attachment ? (
            <Champ
              label="Destinataire"
              type="select"
              required
              fieldId="message-to"
              value={to}
              help={`Contacts du créancier. Pièce jointe : ${attachment.fileName}.`}
              options={attachment.contacts.map((item) => ({ value: item.email, label: `${fullName(item.name)} <${emailText(item.email)}>` }))}
              onChange={setTo}
            />
          ) : (
            <Champ
              label="Destinataire"
              type="email"
              required
              autoFocus
              readOnly={!!recipient}
              help={
                recipient
                  ? 'Adresse du contact du dossier. Choisissez un autre contact depuis la fiche débiteur.'
                  : known
                    ? known.kind === 'DEBTOR'
                      ? `Rattaché au dossier ${companyName(known.label)} · ${known.reference ?? ''}.`
                      : `Rattaché au créancier ${companyName(known.label)}.`
                    : 'Cherchez une adresse connue (débiteur, créancier, nom ou référence de dossier), ou saisissez une adresse libre.'
              }
              fieldId="message-to"
              value={to}
              placeholder="nom@entreprise.fr"
              suggestions={
                recipient
                  ? undefined
                  : {
                      label: 'Adresses connues',
                      items: proposals.map((item) => ({ value: keyOf(item), label: emailText(item.email), hint: hintOf(item) })),
                      onPick: (value) => {
                        const picked = proposals.find((item) => keyOf(item) === value);
                        if (!picked) return;
                        setKnown(picked);
                        setTo(picked.email);
                      },
                    }
              }
              onChange={(next) => {
                // Another address: no longer the one picked, nor its case or its creditor.
                setKnown(null);
                setTo(next);
              }}
            />
          )}
          {templates.length > 0 && (
            <ChampChoix
              label="Modèle"
              value={template}
              options={[{ value: '', label: 'Aucun (message libre)' }, ...templates.map((item) => ({ value: item.id, label: item.name }))]}
              onChange={pick}
            />
          )}
          <Champ label="Objet" required value={subject} maxLength={150} onChange={setSubject} />
        </div>
        <EditeurTexte
          label="Message"
          required
          value={text}
          help="Gras, italique et listes avec la barre d’outils (Ctrl+B, Ctrl+I) ; Entrée commence un nouveau paragraphe."
          onChange={setText}
        />
        <div className={`${layout.notice} ${css.softNotice}`} aria-label="Aperçu de la signature" role="group">
          <strong>{fullName(sender.name)}</strong>
          <span className={layout.muted}>{sender.roleLabel}</span>
          <span className={layout.muted}>
            {/* A preview of the signature, not a contact to reach: text, formatted as it is sent. */}
            {emailText(sender.address)} · {phoneText(sender.phone)}
            {sender.extension && ` · poste ${sender.extension}`}
          </span>
          <span className={layout.muted}>
            {sender.firmAddress} · {sender.website}
          </span>
          <span className={layout.hint}>
            {caseId
              ? 'Les mentions du recouvrement amiable (article L111-8) sont ajoutées en bas du message.'
              : 'Vous pouvez répondre directement à ce message.'}
          </span>
        </div>
        {left <= 20 && (
          <Alerte
            tone={left <= 0 ? 'danger' : 'warning'}
            compact
            text={
              left <= 0
                ? `Quota OVH atteint (${sender.hourlyQuota} e-mails par heure). Réessayez dans l’heure.`
                : `Encore ${left} envois possibles cette heure depuis votre boîte.`
            }
          />
        )}
        {capped && <PlafondAtteint what="Cet e-mail" details={details()} onOverride={(reason) => post(reason)} onDismiss={() => setCapped(false)} />}
        {failure && <Alerte tone="danger" title="Échec de l’envoi" text={failure} actionLabel="Nouvelle tentative" onAction={send} />}
        <div className={layout.end}>
          {/* The account statement of the case the message is filed with (question 240). */}
          {caseId && !attachment && <Case label="Joindre le relevé de compte" checked={statement} onToggle={setStatement} />}
          <Bouton variant="secondary" label="Annuler" onPress={onClose} />
          {/* A draft keeps no attachment: the invoice or the credit note is sent at once, or again from Facturation. */}
          {!attachment && (
            <Bouton variant="secondary" label="Enregistrer le brouillon" disabled={!text.trim() && !subject.trim()} onPress={() => void saveDraft()} />
          )}
          <Bouton label="Envoyer" icon="send" disabled={!valid} onPress={send} />
        </div>
      </div>
    </Carte>
  );
}
