import { companyName, EMAIL_CATEGORIES, emailText, formatCents, fullName, caseLabel, type EmailThread, type MessageTemplate } from '@legarec/contracts';
import { Alerte, Badge, Bouton, Icone, TexteIdentifiants } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { AiAnalysis } from './AiAnalysis';
import css from './Emails.module.css';
import { ForwardMessage } from './ForwardMessage';
import { LinkToCase } from './LinkToCase';
import { TONE, type ReplyKeeper, type Sender } from './mailbox';
import panes from './MailWindow.module.css';
import { SUBJECT_ID } from './Reader';
import { Address } from './parts';
import { ReplyPanel } from './ReplyPanel';
import { answerable, forwardable, useArchive } from './useMailActions';

/** What is written under the message. */
export type Writing = 'reply' | 'forward' | null;

interface MessagePaneProps {
  mail: EmailThread;
  sender: Sender;
  templates: MessageTemplate[];
  drafting: boolean;
  onDraftAsked: () => void;
  replies: ReplyKeeper;
  writing: Writing;
  onWriting: (writing: Writing) => void;
}

/**
 * The message read in the desktop application (27/12/2026): its subject, its case and its actions stay in sight, the text has
 * its own scroll, and the answer is written under it, with the message still there to be read.
 */
export function MessagePane({ mail, sender, templates, drafting, onDraftAsked, replies, writing, onWriting }: MessagePaneProps) {
  const archive = useArchive();
  const portal = mail.source === 'DEBTOR_PORTAL';
  const canAct = mail.canAct !== false;
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  /** Asked by a button, a key or the right click: ready to type. An answer kept from before is only shown. */
  const shown = useRef(writing);
  useEffect(() => {
    if (writing && shown.current !== writing) dock?.querySelector<HTMLElement>('[role="textbox"], textarea, select')?.focus();
    shown.current = writing;
  }, [writing, dock]);
  return (
    <article aria-labelledby={SUBJECT_ID} className={`${layout.card} ${panes.pane}`}>
      <header className={panes.head}>
        <div className={panes.top}>
          <h2 id={SUBJECT_ID} tabIndex={-1} className={panes.subject}>
            <TexteIdentifiants text={mail.subject} />
          </h2>
          <span className={panes.actions}>
            {answerable(mail) && <Bouton size="sm" icon="reply" label="Répondre" kbd="R" disabled={writing === 'reply'} onPress={() => onWriting('reply')} />}
            {/* The space of the debtor keeps its messages with the case: neither forwarded nor archived from here. */}
            {forwardable(mail) && (
              <>
                <Bouton
                  variant="secondary"
                  size="sm"
                  iconOnly
                  icon="forward"
                  label="Transférer"
                  disabled={writing === 'forward'}
                  onPress={() => onWriting('forward')}
                />
                <Bouton
                  variant="secondary"
                  size="sm"
                  iconOnly
                  icon={mail.archived ? 'inbox' : 'archive'}
                  label={mail.archived ? 'Désarchiver' : 'Archiver'}
                  onPress={() => void archive(mail)}
                />
              </>
            )}
          </span>
        </div>
        <span className={panes.from}>
          <strong>{mail.from}</strong>{' '}
          {mail.email && (
            <span className={layout.muted}>
              &lt;
              <Address value={emailText(mail.email)} />
              &gt;
            </span>
          )}
          <span className={layout.hint}>
            {portal && 'Espace paiement · '}
            <span className={layout.piece}>{mail.date}</span>
          </span>
        </span>
        <LinkedCase mail={mail} />
      </header>
      {/* Read with the keyboard too: the arrows scroll it once it has the focus. */}
      <div className={panes.read} role="region" aria-label="Message" tabIndex={0}>
        {portal && !mail.verified && (
          <Alerte tone="warning" compact text="Message envoyé sans code d’accès : « non vérifié ». Confirmez l’identité avant de répondre sur le dossier." />
        )}
        <div className={css.body}>
          <TexteIdentifiants text={mail.body} />
        </div>
        <LinkToCase mail={mail} />
        {mail.attachment && (
          <span className={css.attachment}>
            <Icone icon="file" />
            <span className={layout.hidden}>Pièce jointe : </span>
            <span className={css.attachmentName}>
              <TexteIdentifiants text={mail.attachment} />
            </span>
          </span>
        )}
        {mail.ai?.summary && <AiAnalysis mail={mail} ai={mail.ai} canAct={canAct} />}
        <ReplyPanel
          mail={mail}
          sender={sender}
          templates={templates}
          drafting={drafting}
          onDraftAsked={onDraftAsked}
          replies={replies}
          dock={{ place: dock, open: writing === 'reply', onClose: () => onWriting(null) }}
        />
      </div>
      <div ref={setDock} className={panes.dock} hidden={!writing}>
        {writing === 'forward' && (
          <ForwardMessage mail={mail} from={`${fullName(sender.name)} <${emailText(sender.address)}>`} onClose={() => onWriting(null)} />
        )}
      </div>
    </article>
  );
}

/** One line: the case, its creditor, the amount due and the category; or the creditor; or the reference typed, never checked. */
function LinkedCase({ mail }: { mail: EmailThread }) {
  const tag = <Badge label={EMAIL_CATEGORIES[mail.category].tag} tone={TONE[mail.category]} />;
  if (mail.caseId)
    return (
      <div className={panes.case}>
        <span className={panes.caseName}>
          <Link to={`/debiteurs/${mail.caseId}`} className={layout.strong} aria-label={`Dossier lié : ${companyName(mail.debtor)}`}>
            {companyName(mail.debtor)}
          </Link>{' '}
          <span className={layout.hint}>
            <TexteIdentifiants text={caseLabel(mail.siret, mail.reference)} /> · {companyName(mail.creditor)}
          </span>
        </span>
        <span className={panes.due}>
          <Link to={`/debiteurs/${mail.caseId}?onglet=echanges`}>Voir les échanges</Link>
          <span>
            <span className={layout.hint}>Montant dû </span>
            <strong className={layout.num}>{formatCents(mail.due)}</strong>
          </span>
          {tag}
        </span>
      </div>
    );
  return (
    <div className={panes.case}>
      <span className={panes.caseName}>
        {mail.creditorId ? (
          <>
            Créancier lié : <Link to={`/creanciers/${mail.creditorId}`}>{companyName(mail.creditor)}</Link>
          </>
        ) : mail.reference ? (
          <>
            Référence indiquée par l’expéditeur : <strong>{mail.reference}</strong>
          </>
        ) : (
          'Aucun dossier lié'
        )}
      </span>
      {tag}
    </div>
  );
}
