import { companyName, EMAIL_CATEGORIES, emailText, formatCents, fullName, type EmailThread, type MessageTemplate, caseLabel } from '@legarec/contracts';
import { Alerte, Avatar, Badge, Bouton, Icone, TexteIdentifiants, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { Link } from 'react-router';
import { useChange } from '../../app/data';
import { soonAt } from '../../app/features';
import { AiAnalysis } from './AiAnalysis';
import css from './Emails.module.css';
import { ForwardMessage } from './ForwardMessage';
import { TONE, type ReplyKeeper, type Sender } from './mailbox';
import { Address } from './parts';
import { refusalText } from './refusals';
import { ReplyPanel } from './ReplyPanel';

/** The id of the subject of the message read: names the pane, and takes the focus when the pane replaces the list. */
export const SUBJECT_ID = 'mail-sujet';

interface ReaderProps {
  mail: EmailThread;
  sender: Sender;
  templates: MessageTemplate[];
  drafting: boolean;
  onDraftAsked: () => void;
  /** Back to the list, where the pane replaces it (one column, below 1280 px). */
  onBack: () => void;
  replies: ReplyKeeper;
}

/** The message read: its actions, sender, linked case, text, attachment, analysis, then the answers. */
export function Reader({ mail, sender, templates, drafting, onDraftAsked, onBack, replies }: ReaderProps) {
  const change = useChange();
  const toast = useToast();
  const [forwarding, setForwarding] = useState(false);
  const portal = mail.source === 'DEBTOR_PORTAL';
  const canAct = mail.canAct !== false;
  const archive = async (archived: boolean) => {
    try {
      await change(`/emails/${mail.id}/archive`, { method: 'PUT', body: { archived } });
    } catch (error) {
      toast({
        tone: 'danger',
        message: refusalText(error) ?? (archived ? 'Le message n’a pas été archivé. Réessayez.' : 'Le message n’a pas été remis dans la boîte. Réessayez.'),
      });
      return;
    }
    toast({
      message: archived ? 'Message archivé.' : 'Message remis dans la boîte.',
      undo: () => void change(`/emails/${mail.id}/archive`, { method: 'PUT', body: { archived: !archived } }),
    });
  };
  return (
    <article aria-labelledby={SUBJECT_ID} className={`${layout.card} ${css.readerPane}`}>
      <div className={css.readerBar}>
        {/* Shown only where the pane replaces the list. */}
        <span className={css.back}>
          <Bouton variant="link" size="sm" icon="arrow-left" label="Retour à la liste" onPress={onBack} />
        </span>
        <span className={css.readerActions}>
          {/* The space of the debtor keeps its messages with the case: neither forwarded nor archived from here. */}
          {canAct && !portal && <Bouton variant="secondary" size="sm" label="Transférer" disabled={forwarding} onPress={() => setForwarding(true)} />}
          {canAct && !portal && (
            <Bouton variant="secondary" size="sm" label={mail.archived ? 'Désarchiver' : 'Archiver'} onPress={() => void archive(!mail.archived)} />
          )}
        </span>
        <Bouton
          variant="secondary"
          size="sm"
          label="Appeler l'expéditeur"
          icon="phone"
          href="/appels"
          disabled={mail.category === 'BOUNCE'}
          soon={mail.category === 'BOUNCE' ? undefined : soonAt('/appels')}
        />
      </div>
      <div className={`${layout.stack} ${css.readerBody}`}>
        {forwarding && <ForwardMessage mail={mail} from={`${fullName(sender.name)} <${emailText(sender.address)}>`} onClose={() => setForwarding(false)} />}
        <MessageHeading mail={mail} />
        {portal && !mail.verified && (
          <Alerte tone="warning" compact text="Message envoyé sans code d’accès : « non vérifié ». Confirmez l’identité avant de répondre sur le dossier." />
        )}
        <LinkedCase mail={mail} />
        <div className={css.body}>
          <TexteIdentifiants text={mail.body} />
        </div>
        {mail.attachment && (
          // Its icon, then its whole name, which breaks rather than leaves the pane.
          <span className={css.attachment}>
            <Icone icon="file" />
            <span className={layout.hidden}>Pièce jointe : </span>
            <span className={css.attachmentName}>
              <TexteIdentifiants text={mail.attachment} />
            </span>
          </span>
        )}
        {mail.ai?.summary && <AiAnalysis mail={mail} ai={mail.ai} canAct={canAct} />}
        <ReplyPanel mail={mail} sender={sender} templates={templates} drafting={drafting} onDraftAsked={onDraftAsked} replies={replies} />
      </div>
    </article>
  );
}

/** Subject, then the sender with their address, the mailbox or the space it came by, and its date. */
function MessageHeading({ mail }: { mail: EmailThread }) {
  const portal = mail.source === 'DEBTOR_PORTAL';
  return (
    <div className={css.heading}>
      {/* Focusable by the screen only: where the pane replaces the list, the reading starts here. */}
      <h2 id={SUBJECT_ID} tabIndex={-1} className={css.subject}>
        <TexteIdentifiants text={mail.subject} />
      </h2>
      <div className={css.sender}>
        {/* The name follows in text: the initials are only a mark. */}
        <span aria-hidden>
          <Avatar title={mail.from} size={40} />
        </span>
        <span className={layout.text}>
          <span className={css.senderName}>
            <strong>{mail.from}</strong>{' '}
            <span className={layout.muted}>
              {mail.email && (
                // On its own line rather than begun at the end of the name's, when the line is too short for both.
                <span className={layout.piece}>
                  &lt;
                  <Address value={emailText(mail.email)} />
                  &gt;
                </span>
              )}
              {portal && (mail.email ? ' · via l’espace paiement' : 'via l’espace paiement')}
            </span>
          </span>
          <span className={layout.hint}>
            {portal ? (
              'Espace paiement'
            ) : (
              <>
                À : <Address value="recouvrement@legarec.fr" />
              </>
            )}{' '}
            · <span className={layout.piece}>{mail.date}</span>
          </span>
        </span>
      </div>
    </div>
  );
}

/** The case of the message with the amount due; or its creditor; or the reference the sender typed, never checked. */
function LinkedCase({ mail }: { mail: EmailThread }) {
  if (mail.caseId)
    return (
      <div className={css.caseCard}>
        <span className={`${layout.text} ${css.caseMain}`}>
          <span className={layout.hint}>Dossier lié</span>
          <Link to={`/debiteurs/${mail.caseId}`} className={layout.strong}>
            {/* The reference stays whole on its line, underlined with the link when links are. */}
            {companyName(mail.debtor)} ·{' '}
            <span className={css.caseRef}>
              <TexteIdentifiants text={caseLabel(mail.siret, mail.reference)} />
            </span>
          </Link>
          <span className={layout.hint}>Créancier : {companyName(mail.creditor)}</span>
        </span>
        <span className={css.caseDue}>
          <span className={layout.text}>
            <span className={layout.hint}>Montant dû</span>
            <strong className={layout.num}>{formatCents(mail.due)}</strong>
          </span>
          <Badge label={EMAIL_CATEGORIES[mail.category].tag} tone={TONE[mail.category]} />
        </span>
      </div>
    );
  // No case, but a creditor's contact picked in « Destinataire » (07/12/2026).
  if (mail.creditorId)
    return (
      <span className={layout.hint}>
        Créancier lié : <Link to={`/creanciers/${mail.creditorId}`}>{companyName(mail.creditor)}</Link>
      </span>
    );
  if (!mail.reference) return null;
  return (
    <span className={layout.hint}>
      Référence indiquée par l’expéditeur : <strong>{mail.reference}</strong>
    </span>
  );
}
