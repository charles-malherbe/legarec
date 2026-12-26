import {
  companyName,
  emailText,
  fullName,
  phoneText,
  recipientSuggestions,
  type EmailDraft,
  type mailboxData,
  type MessageTemplate,
  caseLabel,
} from '@legarec/contracts';
import { Alerte, Bouton, Carte, Case, Champ, EditeurTexte, useConfirm, useToast, useDebouncedValue, BoutonLibre } from '@legarec/ui';
import { useEffect, useState } from 'react';
import type { z } from 'zod';
import { api } from '../../app/api';
import { isContactCap, PlafondAtteint } from '../../app/contactCap';
import { useChange } from '../../app/data';
import { DOCUMENT_WORDS, type DocumentToSend } from '../billing/billingPdf';
import layout from '@legarec/ui/layout.module.css';
import css from './Emails.module.css';
import { RECAP, withRecap } from './recap';
import { refusalText } from './refusals';
import { sendWithKeys } from './sendKeys';
import { SubjectAssistant, type SubjectDraft } from './SubjectAssistant';
import { draftSaved, useDraft } from './useDraft';

type Sender = z.infer<typeof mailboxData>['sender'];
/** A known address picked in « Destinataire »: the message is filed with its case, or with its creditor (07/12/2026). */
type Known = z.infer<typeof recipientSuggestions>['items'][number];
const keyOf = (item: Known) => `${item.kind}:${item.caseId ?? item.creditorId}:${item.email}`;
const hintOf = (item: Known) =>
  item.kind === 'DEBTOR'
    ? `Débiteur · ${companyName(item.label)} · ${caseLabel(item.siret, item.reference ?? '')}`
    : `Créancier · ${companyName(item.label)}${item.name ? ` · ${fullName(item.name)}` : ''}`;
export interface MessageRecipient {
  email: string;
  name: string;
  isDebtor: boolean;
  caseId: string;
  reference: string;
  siret?: string | null;
}
export interface StaffMessageFormProps {
  sender: Sender;
  recipient?: MessageRecipient;
  /** Those for a new message: proposed by whom it is written to. */
  templates?: MessageTemplate[];
  /** « Proposer un objet » may be asked. */
  subjectAi?: boolean;
  draft?: EmailDraft;
  /** Address known beforehand, outside any debtor's case (a creditor's contact). */
  initialTo?: string;
  /** The message a `mailto:` link of another application asks to write (26/12/2026). */
  letter?: { subject: string; text: string };
  /** A document of the billing joined in PDF: to a contact of its creditor only (V3). */
  attachment?: DocumentToSend;
  onClose: () => void;
}

/**
 * Text with its marks only (bold, italic, lists: `messageText.ts`), never HTML: the API reads it into blocks that the
 * template escapes, then sends it from the employee's OVH mailbox.
 */
export function StaffMessageForm({
  sender,
  recipient,
  templates = [],
  subjectAi = false,
  draft,
  initialTo = '',
  letter,
  attachment,
  onClose,
}: StaffMessageFormProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [to, setTo] = useState(draft?.to ?? recipient?.email ?? attachment?.contacts[0]?.email ?? initialTo);
  const [subject, setSubject] = useState(draft?.subject ?? (attachment ? `${DOCUMENT_WORDS[attachment.kind]} ${attachment.number}` : (letter?.subject ?? '')));
  const [text, setText] = useState(draft?.text ?? letter?.text ?? '');
  const [template, setTemplate] = useState('');
  const [subjectDraft, setSubjectDraft] = useState<SubjectDraft | null>(null);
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
  const [found, setFound] = useState<{ query: string; items: Known[]; withheld: number; failed?: boolean }>({ query: '', items: [], withheld: 0 });
  const [typed] = useDebouncedValue(to.trim(), 250);
  const searching = !recipient && !attachment && !draft?.caseId && !known && typed.length >= 2;
  useEffect(() => {
    if (!searching) return;
    let live = true;
    api(recipientSuggestions, '/emails/recipients', { method: 'POST', body: { query: typed } }).then(
      (answer) => {
        if (live) setFound({ query: typed, ...answer });
      },
      // No proposal: said, and the address can still be typed whole.
      () => {
        if (live) setFound({ query: typed, items: [], withheld: 0, failed: true });
      },
    );
    return () => {
      live = false;
    };
  }, [searching, typed]);
  const answered = searching && found.query === typed;
  const proposals = answered ? found.items : [];
  /** Why nothing is offered (22/12/2026): silence read as a search that does not work. */
  const nothing =
    answered && proposals.length === 0 && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(typed)
      ? found.failed
        ? 'La recherche n’a pas répondu. Saisissez l’adresse entière, ou réessayez.'
        : found.withheld > 0
          ? `${found.withheld} adresse${found.withheld > 1 ? 's' : ''} trouvée${found.withheld > 1 ? 's' : ''}, mais dans des dossiers que vous ne suivez pas : seul leur gestionnaire peut y écrire.`
          : 'Aucune adresse connue pour cette recherche. Vous pouvez saisir l’adresse entière.'
      : null;
  const caseId = recipient?.caseId ?? draft?.caseId ?? (known?.kind === 'DEBTOR' ? known.caseId : null);
  const creditorId = known?.kind === 'CREDITOR' ? known.creditorId : null;
  // To a creditor once one is picked, else to a debtor; an address typed freely may be either.
  const audience = creditorId || attachment ? 'CREDITOR' : caseId ? 'DEBTOR' : null;
  const offered = attachment ? [] : templates.filter((item) => item.use !== 'REPLY' && (audience === null || item.audience === audience));
  // The form opens below the button: bring the keyboard to it.
  useEffect(() => document.getElementById('message-to')?.focus(), []);
  const looking = searching && !answered;
  const { save, stop, resume, first, at: keptAt, failed: notKept } = useDraft(!attachment, draft?.id, { to, subject, text, caseId, creditorId });
  const left = sender.hourlyQuota - sender.sentThisHour;
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((item) => item.trim())
    .filter(Boolean);
  /** What is still to be written, said beside « Envoyer »: a button that stays grey says why. */
  const missing = [
    ...(/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(to.trim()) ? [] : ['une adresse complète']),
    ...(subject.trim() ? [] : ['l’objet']),
    ...(paragraphs.length > 0 ? [] : ['le message']),
  ];
  const valid = missing.length === 0 && left > 0;
  const details = () => [
    { k: 'De', v: `${fullName(sender.name)} <${emailText(sender.address)}>` },
    { k: 'À', v: emailText(to) },
    { k: 'Objet', v: subject },
    ...(recipient ? [{ k: 'Dossier', v: `${companyName(recipient.name)} · ${caseLabel(recipient.siret, recipient.reference)}` }] : []),
    ...(known?.kind === 'DEBTOR' ? [{ k: 'Dossier', v: `${companyName(known.label)} · ${caseLabel(known.siret, known.reference ?? '')}` }] : []),
    ...(known?.kind === 'CREDITOR' ? [{ k: 'Créancier', v: companyName(known.label) }] : []),
    ...(caseId && statement ? [{ k: 'Pièce jointe', v: 'Relevé de compte' }] : []),
    ...(attachment ? [{ k: 'Pièce jointe', v: attachment.fileName }] : []),
  ];
  const post = async (capOverride?: string) => {
    setFailure(null);
    setCapped(false);
    // Nothing is kept while it leaves: a message sent never comes back as a draft.
    const draftId = await stop();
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
          ...(caseId && subjectDraft ? { subjectDraft } : {}),
          ...(capOverride ? { capOverride } : {}),
        },
      });
    } catch (error) {
      resume();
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
    const cleaned = draftId
      ? await change(`/emails/drafts/${draftId}`, { method: 'DELETE' }).then(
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
    if (!next) return;
    const before = { subject, text, template };
    const previous = templates.find((item) => item.id === template);
    setTemplate(id);
    // The subject typed stays; the one of the template left goes with it.
    setSubject(!subject.trim() || subject === previous?.subject ? next.subject : subject);
    setText(next.text);
    if (before.text.trim() && before.text !== next.text)
      toast({
        message: `Modèle « ${next.name} » inséré.`,
        undo: () => {
          setSubject(before.subject);
          setText(before.text);
          setTemplate(before.template);
        },
      });
  };
  const [recapping, setRecapping] = useState(false);
  /** The amounts of the case, added to the message: what is written stays. */
  const addRecap = async () => {
    if (!caseId) return;
    const before = { subject, text };
    setRecapping(true);
    try {
      const next = await withRecap(caseId, text);
      setText(next);
      if (!subject.trim()) setSubject(RECAP.subject);
      toast({
        message: `${RECAP.name} ajouté : vérifiez les montants avant d’envoyer.`,
        undo: () => {
          setText(before.text);
          setSubject(before.subject);
        },
      });
    } catch {
      toast({ tone: 'danger', message: 'Les montants du dossier n’ont pas pu être lus. Réessayez dans un instant.' });
    } finally {
      setRecapping(false);
    }
  };
  const written = !!text.trim() || !!subject.trim();
  /** « Enregistrer le brouillon » and « Fermer »: kept, then closed. */
  const saveDraft = async () => {
    if (!attachment && written) {
      if (!(await save())) {
        toast({ message: 'Le brouillon n’a pas été enregistré. Votre texte est conservé à l’écran : réessayez.' });
        return;
      }
      toast({ message: 'Brouillon enregistré.' });
    }
    onClose();
  };
  /** « Annuler »: what was written goes, the draft kept meanwhile too; one resumed is as it was. Undone from the message. */
  const abandon = async () => {
    const values = { to, subject, text, caseId, creditorId };
    const changed = !attachment && JSON.stringify(values) !== JSON.stringify(first());
    if (!changed || (!written && !draft)) return onClose();
    const draftId = await stop();
    const put = (body: object) => change('/emails/drafts', { body, schema: draftSaved });
    try {
      if (draft) await put({ id: draft.id, ...first() });
      else if (draftId) await change(`/emails/drafts/${draftId}`, { method: 'DELETE' });
    } catch {
      resume();
      toast({ tone: 'danger', message: 'Le message n’a pas été abandonné. Réessayez.' });
      return;
    }
    toast({
      message: draft ? 'Changements abandonnés.' : 'Message abandonné.',
      undo: () =>
        void put({ ...(draft ? { id: draft.id } : {}), ...values }).then(
          () => toast({ message: 'Message remis dans « Brouillons ».' }),
          () => toast({ tone: 'danger', message: 'Le message n’a pas pu être remis dans « Brouillons ».' }),
        ),
    });
    onClose();
  };
  return (
    <Carte title="Nouveau message" description={`Envoyé depuis ${sender.address}, votre adresse`} actionLabel="Fermer" onAction={() => void saveDraft()}>
      <div className={css.writingFrame} onKeyDownCapture={sendWithKeys(valid, send)}>
        <div className={css.writing}>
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
                          ? `Rattaché au dossier ${companyName(known.label)} · ${caseLabel(known.siret, known.reference ?? '')}.`
                          : `Rattaché au créancier ${companyName(known.label)}.`
                        : (nothing ??
                          (looking ? 'Recherche parmi les adresses connues…' : null) ??
                          'Cherchez un débiteur, un SIRET ou une référence de dossier, ou saisissez une adresse.')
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
              <Champ label="Objet" required value={subject} maxLength={150} onChange={setSubject} />
            </div>
            <span role="status" className={css.said}>
              {nothing}
            </span>
            {offered.length > 0 && (
              <div role="group" aria-label="Modèles proposés" className={layout.tightStack}>
                <span className={layout.strong}>Modèles proposés</span>
                <div className={layout.chips}>
                  {offered.map((item) => (
                    <BoutonLibre key={item.id} className={layout.chip} aria-pressed={template === item.id} onClick={() => pick(item.id)}>
                      {item.name}
                    </BoutonLibre>
                  ))}
                  {caseId && (
                    <BoutonLibre className={layout.chip} disabled={recapping} onClick={() => void addRecap()}>
                      {RECAP.name}
                    </BoutonLibre>
                  )}
                </div>
                {!audience && <span className={layout.hint}>{RECAP.name} : choisissez d’abord un débiteur, ses montants se remplissent seuls.</span>}
              </div>
            )}
            <EditeurTexte
              label="Message"
              required
              value={text}
              help="Gras, italique, listes, tableau et lien avec la barre d’outils ; Entrée commence un nouveau paragraphe, Ctrl + Entrée envoie."
              onChange={setText}
            />
          </div>
          <aside aria-label="Ce qui part avec le message" className={css.beside}>
            {/* The account statement of the case the message is filed with (question 240). */}
            {(attachment || caseId) && (
              <div role="group" aria-label="Pièce jointe" className={layout.tightStack}>
                <span className={layout.strong}>Pièce jointe</span>
                {attachment ? (
                  <span className={layout.muted}>{attachment.fileName}</span>
                ) : (
                  <Case label="Joindre le relevé de compte" checked={statement} onToggle={setStatement} />
                )}
              </div>
            )}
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
            {!attachment && <SubjectAssistant on={subjectAi} caseId={caseId} text={text} subject={subject} onSubject={setSubject} onDraft={setSubjectDraft} />}
          </aside>
        </div>
        <div className={layout.stack}>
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
          <div className={css.writingFoot}>
            <span className={css.writingState}>
              {missing.length > 0 && <span className={layout.hint}>À compléter : {missing.join(', ')}.</span>}
              {!attachment && (keptAt || notKept) && (
                <span role="status" className={layout.hint}>
                  {notKept ? 'Le brouillon n’est pas enregistré : nouvel essai au prochain changement.' : `Brouillon enregistré à ${keptAt}`}
                </span>
              )}
            </span>
            <Bouton variant="secondary" label="Annuler" onPress={() => void abandon()} />
            {/* A draft keeps no attachment: the invoice or the credit note is sent at once, or again from Facturation. */}
            {!attachment && <Bouton variant="secondary" label="Enregistrer le brouillon" disabled={!written} onPress={() => void saveDraft()} />}
            <Bouton label="Envoyer" icon="send" disabled={!valid} onPress={send} />
          </div>
        </div>
      </div>
    </Carte>
  );
}
