import { companyName, emailText, fullName, type EmailThread, type MessageTemplate, caseLabel } from '@legarec/contracts';
import { Alerte, Bouton, Case, Champ, ChampChoix, EditeurTexte, Icone, useConfirm, useToast } from '@legarec/ui';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ApiError } from '../../app/api';
import { isContactCap, PlafondAtteint } from '../../app/contactCap';
import { useChange } from '../../app/data';
import css from './Emails.module.css';
import { PORTAL_TEXT, QUOTA_WARNING, type ReplyKeeper, type Sender } from './mailbox';
import { MessageSignature } from './MessageSignature';
import panes from './MailWindow.module.css';
import { Address } from './parts';
import { RECAP, withRecap } from './recap';
import { refusalText } from './refusals';
import { sendWithKeys } from './sendKeys';

interface ReplyPanelProps {
  mail: EmailThread;
  sender: Sender;
  templates: MessageTemplate[];
  /** The draft of the assistant is asked and not written yet. */
  drafting: boolean;
  onDraftAsked: () => void;
  /** Keeps the answer being written while another message is read. */
  replies: ReplyKeeper;
  /** The desktop application (27/12/2026): the answer is written there, under the message, once `open`. Else after the text. */
  dock?: { place: HTMLElement | null; open: boolean; onClose: () => void };
}

/** The label of « Brouillon IA », from asked to inserted. */
function draftLabel(ai: NonNullable<EmailThread['ai']>, drafted: boolean, drafting: boolean) {
  if (ai.draft) return drafted ? 'Brouillon IA inséré' : 'Brouillon IA';
  if (drafting) return 'Brouillon IA en préparation…';
  return ai.draftable ? 'Brouillon IA' : 'Brouillon IA indisponible';
}

/**
 * The answers already sent (a failed one tried again), then the answer being written: from the professional mailbox of
 * the author (OVH), or in the space of the debtor for a message written with the access code. Confirmed with a summary.
 */
export function ReplyPanel({ mail, sender, templates, drafting, onDraftAsked, replies, dock }: ReplyPanelProps) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [reply, setReply] = useState(() => replies.of(mail.id)?.text ?? '');
  /** The answer starts from the draft of the assistant (its journal, docs/ia.md). */
  const [drafted, setDrafted] = useState(() => replies.of(mail.id)?.drafted ?? false);
  useEffect(() => replies.keep(mail.id, { text: reply, drafted }), [replies, mail.id, reply, drafted]);
  const [template, setTemplate] = useState('');
  const [statement, setStatement] = useState(false);
  /** The answer the cap of contacts stopped (question 241): a message received more than 7 days ago. Nothing has left. */
  const [capped, setCapped] = useState<string | null>(null);
  /** Why the API refused the answer, said under it; nothing has left. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const portal = mail.source === 'DEBTOR_PORTAL';
  /** Answered in the space of the debtor; a message written without the access code is answered by e-mail. */
  const inSpace = portal && mail.verified;
  /** Without the access code and without an address: nothing can be answered from here. */
  const unreachable = portal && !mail.verified && !mail.email;
  const canAct = mail.canAct !== false;
  const quotaLeft = sender.hourlyQuota - sender.sentThisHour;
  const quotaReached = !inSpace && quotaLeft <= 0;
  /** The account statement goes with an e-mail of a case only (question 240): never in the space, nor without a case. */
  const statementOffered = !portal && !!mail.caseId;
  const caseText = mail.caseId ? `${companyName(mail.debtor)} · ${caseLabel(mail.siret, mail.reference)}` : null;

  /** Sent, or refused with its reason said under the answer (the confirmation closes); an unknown failure keeps it open. */
  const post = async (text: string, capOverride?: string) => {
    setRefusal(null);
    try {
      await change(`/emails/${mail.id}/replies`, {
        body: { text, statement: statementOffered && statement, ...(capOverride ? { capOverride } : {}), ...(drafted ? { aiDraft: true } : {}) },
      });
    } catch (error) {
      if (isContactCap(error)) {
        setCapped(text);
        return;
      }
      const reason = refusalText(error);
      if (reason === null) throw error;
      setCapped(null);
      setRefusal(reason);
      return;
    }
    setCapped(null);
    setReply('');
    setTemplate('');
    setStatement(false);
    setDrafted(false);
    dock?.onClose();
    toast({ message: capOverride ? 'Réponse envoyée, en dérogation au plafond de contacts.' : 'Réponse envoyée.' });
  };
  const send = (text: string) =>
    confirm({
      title: inSpace ? 'Répondre dans l’espace paiement ?' : `Envoyer cette réponse à ${mail.from} ?`,
      body: inSpace
        ? 'La réponse apparaît dans l’espace paiement ; un e-mail l’avertit sans reprendre le contenu.'
        : mail.caseId
          ? 'Le message part de votre boîte OVH avec votre signature ; une copie est ajoutée à l’historique du dossier.'
          : 'Le message part de votre boîte OVH avec votre signature.',
      confirmLabel: 'Envoyer',
      details: [
        { k: 'Destinataire', v: inSpace ? `${companyName(mail.debtor)} (espace paiement)` : emailText(mail.email) },
        ...(inSpace ? [] : [{ k: 'Expéditeur', v: `${fullName(sender.name)} <${emailText(sender.address)}>` }]),
        ...(caseText ? [{ k: 'Dossier', v: caseText }] : []),
        ...(statementOffered && statement ? [{ k: 'Pièce jointe', v: 'Relevé de compte' }] : []),
      ],
      onConfirm: () => post(text),
    });
  /** « Brouillon IA » without a draft yet: asked to the assistant, written by the worker, shown here a moment later. */
  const askDraft = async () => {
    try {
      await change(`/emails/${mail.id}/ai-draft`);
      onDraftAsked();
      toast({ message: 'Brouillon IA demandé : il s’affiche ici dans quelques instants.' });
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : null;
      toast({
        tone: 'danger',
        message:
          code === 'AI_OFF'
            ? 'Les brouillons de l’IA sont désactivés.'
            : error instanceof ApiError && error.status === 429
              ? 'Trop de demandes en une heure : réessayez plus tard.'
              : 'La demande n’a pas abouti. Réessayez dans un instant.',
      });
    }
  };
  /** Asked first, then inserted by a click once written: never put in the answer by itself. */
  const insertDraft = () => {
    if (!mail.ai?.draft) return void askDraft();
    setReply(mail.ai.draft);
    setDrafted(true);
    setTemplate('');
  };
  /** The amounts of the case, added after the answer; in the space of the debtor, a plain text, no table. */
  const recapOffered = !inSpace && !!mail.caseId;
  const addRecap = async (caseId: string) => {
    const before = reply;
    try {
      setReply(await withRecap(caseId, before));
      toast({ message: `${RECAP.name} ajouté : vérifiez les montants avant d’envoyer.`, undo: () => setReply(before) });
    } catch {
      toast({ tone: 'danger', message: 'Les montants du dossier n’ont pas pu être lus. Réessayez dans un instant.' });
    }
  };
  const pickTemplate = (id: string) => {
    if (id === RECAP.id) return void (mail.caseId && addRecap(mail.caseId));
    const before = { reply, drafted };
    setTemplate(id);
    const next = templates.find((item) => item.id === id);
    if (!next) return;
    setReply(next.text);
    // The text no longer comes from the AI.
    setDrafted(false);
    if (before.reply.trim())
      toast({
        message: `Modèle « ${next.name} » inséré.`,
        undo: () => {
          setReply(before.reply);
          setDrafted(before.drafted);
          setTemplate('');
        },
      });
  };

  const composer = (
    // The answer, apart from the message read: a line above it and its own title.
    <section aria-labelledby="reponse-titre" className={css.composer} onKeyDownCapture={sendWithKeys(!!reply.trim() && !quotaReached, () => send(reply))}>
      <div className={css.composerHead}>
        <h3 id="reponse-titre" className={css.composerTitle}>
          Répondre à {mail.from}
          {/* The space stays out of the span: kept in the name read by a screen reader. */}
          {!inSpace && (
            <>
              {' '}
              <span className={css.composerFrom}>
                · de{' '}
                <strong>
                  <Address value={emailText(sender.address)} />
                </strong>
              </span>
            </>
          )}
        </h3>
        {mail.ai && (
          <Bouton
            variant="ai"
            size="sm"
            icon="sparkle"
            label={draftLabel(mail.ai, drafted, drafting)}
            disabled={mail.ai.draft ? drafted : drafting || !mail.ai.draftable}
            onPress={insertDraft}
          />
        )}
        {dock && <Bouton variant="ghost" size="sm" iconOnly icon="chevron-down" label="Réduire la réponse" onPress={dock.onClose} />}
      </div>
      <div className={dock && panes.template}>
        <ChampChoix
          label="Modèle"
          value={template}
          options={[
            { value: '', label: 'Aucun (message libre)' },
            ...templates.map((item) => ({ value: item.id, label: item.name })),
            ...(recapOffered ? [{ value: RECAP.id, label: RECAP.name }] : []),
          ]}
          onChange={pickTemplate}
        />
      </div>
      {inSpace ? (
        // The portal of payment shows a plain text: no marks there.
        <Champ label="Votre réponse" type="textarea" rows={6} maxLength={PORTAL_TEXT} value={reply} onChange={setReply} />
      ) : (
        <div className={dock && panes.editor}>
          <EditeurTexte label="Votre réponse" value={reply} onChange={setReply} end={<MessageSignature />} />
        </div>
      )}
      {capped !== null && (
        <PlafondAtteint
          what="Cet e-mail"
          details={[{ k: 'Destinataire', v: emailText(mail.email) }, ...(caseText ? [{ k: 'Dossier', v: caseText }] : [])]}
          onOverride={(reason) => post(capped, reason)}
          onDismiss={() => setCapped(null)}
        />
      )}
      {drafted && (
        // In the violet of the assistant, with its sparkle, as the mockup.
        <span role="status" className={css.aiNote}>
          <Icone icon="sparkle" size={14} />
          <span>Brouillon proposé par l’IA : relisez et complétez avant d’envoyer. Les mentions obligatoires sont ajoutées par le modèle.</span>
        </span>
      )}
      {!inSpace && quotaLeft <= QUOTA_WARNING && (
        <Alerte
          tone={quotaReached ? 'danger' : 'warning'}
          compact
          text={
            quotaReached
              ? `Quota OVH atteint pour ${emailText(sender.address)} (${sender.hourlyQuota} e-mails par heure). Réessayez dans l’heure ; le message est conservé.`
              : `Encore ${quotaLeft} envois possibles cette heure depuis votre boîte.`
          }
        />
      )}
      {refusal && <Alerte tone="danger" compact title="Réponse non envoyée" text={refusal} />}
      {/* « Envoyer » stays at the end of the line, even under the box once the line is too short. */}
      <div className={css.composerFoot}>
        {statementOffered && <Case label="Joindre le relevé de compte" checked={statement} onToggle={setStatement} />}
        <Bouton label="Envoyer" icon="send" disabled={!reply.trim() || quotaReached} onPress={() => send(reply)} />
      </div>
    </section>
  );
  return (
    <>
      {mail.replies.map((item) => (
        <Alerte
          key={item.id}
          tone={item.status === 'SENT' ? 'neutral' : 'danger'}
          title={item.status === 'SENT' ? `Votre réponse · ${item.when}` : 'Échec de l’envoi par OVH'}
          text={item.status === 'SENT' ? item.text : `${item.text} — Le message n’est pas parti ; il n’est pas envoyé par un autre service.`}
          actionLabel={item.status === 'FAILED' && canAct ? 'Nouvelle tentative' : undefined}
          onAction={() => send(item.text)}
        />
      ))}
      {!canAct && <Alerte tone="info" compact icon="lock" text="Lecture seule : ce dossier est suivi par un autre collaborateur." />}
      {unreachable && <Alerte tone="info" compact text="Aucune adresse e-mail laissée : rien ne peut être répondu d’ici." />}
      {canAct && !unreachable && mail.category !== 'BOUNCE' && (!dock ? composer : dock.open && dock.place && createPortal(composer, dock.place))}
    </>
  );
}
