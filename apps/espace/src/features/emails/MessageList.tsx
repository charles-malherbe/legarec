import { companyName, EMAIL_CATEGORIES, type EmailThread } from '@legarec/contracts';
import { Avatar, Badge, ElementChoix, EtatListe, ListeElements, Pagination, TexteIdentifiants, type EtatListeProps } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import type { KeyboardEvent, ReactNode, Ref } from 'react';
import css from './Emails.module.css';
import { TONE } from './mailbox';
import panes from './MailWindow.module.css';
import { ListHead } from './parts';

interface MessageListProps {
  ref?: Ref<HTMLElement>;
  title: string;
  /** What the folder holds, beside its title: nothing while the mailbox is not read. */
  summary?: ReactNode;
  /** Above the rows: what the search could not do. */
  notice?: ReactNode;
  /** Loading, error, empty or no result: said instead of the rows. */
  state?: EtatListeProps;
  rows: EmailThread[];
  currentId?: string;
  paging?: { total: number; page: number; size: number; onPage: (page: number) => void; onSize: (size: number) => void };
  onOpen: (item: EmailThread) => void;
  /** The desktop application: beside the message, without its excerpt; the arrows show each message as they pass. */
  pane?: { onStep: (id: string) => void; onMenu: ((item: EmailThread) => void) | null };
}

/** Up and down arrows, Home and End move between the messages; Enter or Space opens the one that has the focus. */
function moveFocus(event: KeyboardEvent<HTMLUListElement>, onStep?: (id: string) => void) {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(event.key)) return;
  const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-id]')];
  if (buttons.length === 0) return;
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const last = buttons.length - 1;
  const next =
    event.key === 'Home' ? 0 : event.key === 'End' ? last : event.key === 'ArrowDown' ? Math.min(at + 1, last) : at === -1 ? last : Math.max(at - 1, 0);
  event.preventDefault();
  buttons[next]?.focus();
  const id = buttons[next]?.dataset.id;
  if (id) onStep?.(id);
}

/** The conversations of a folder, a page at a time: sender and time, whole subject, excerpt, then labels. */
export function MessageList({ ref, title, summary, notice, state, rows, currentId, paging, onOpen, pane }: MessageListProps) {
  return (
    <section ref={ref} aria-label="Liste des e-mails" className={`${layout.card} ${pane ? panes.list : css.listPane}`}>
      <ListHead title={title}>{summary}</ListHead>
      {notice}
      {state ? (
        <EtatListe {...state} />
      ) : (
        <ListeElements label="Messages" scrolls className={`${layout.scroll} ${css.messages}`} onKeyDown={(event) => moveFocus(event, pane?.onStep)}>
          {rows.map((item) => (
            <MessageRow key={item.id} item={item} current={item.id === currentId} onOpen={() => onOpen(item)} pane={pane} />
          ))}
        </ListeElements>
      )}
      {!state && paging && (
        <Pagination
          total={paging.total}
          page={paging.page}
          size={paging.size}
          unit="e-mails"
          label="Pagination des e-mails"
          onPage={paging.onPage}
          onSize={paging.onSize}
        />
      )}
    </section>
  );
}

/**
 * « Bonjour Madame Laurent, » says nothing of the message: its excerpt starts after it. Only a greeting and a name go,
 * never a word of the sentence that follows without a comma.
 */
const GREETING =
  /^\s*(?:(?:Bonjour|Bonsoir)(?:[ \t]+(?:à tous|Madame|Monsieur|Mme|M\.|Maître))?(?:[ \t]+\p{Lu}[\p{L}'’-]*){0,3}[ \t]*[,!\n]|Madame, Monsieur,|Madame,|Monsieur,)\s*/u;
const excerptOf = (body: string) => (body.replace(GREETING, '') || body).replace(/\s+/g, ' ');

function MessageRow({ item, current, onOpen, pane }: { item: EmailThread; current: boolean; onOpen: () => void; pane: MessageListProps['pane'] }) {
  const unread = item.unread || undefined;
  return (
    <ElementChoix
      data-id={item.id}
      aria-current={current}
      onClick={onOpen}
      onContextMenu={
        pane?.onMenu
          ? (event) => {
              event.preventDefault();
              pane.onMenu?.(item);
            }
          : undefined
      }
      // The accent of the mock-up, never the only sign: the name is bold, « non lu » is read.
      media={
        pane ? (
          <span aria-hidden className={css.unreadDot} data-unread={unread} />
        ) : (
          <span aria-hidden>
            <Avatar title={item.from} size={32} tone={unread ? 'marine' : 'neutral'} />
          </span>
        )
      }
      // The name wraps beside the time, which keeps its place on the right.
      title={
        <span className={css.from} data-unread={unread}>
          {item.from}
          {item.unread && <span className={layout.hidden}> (non lu)</span>}
        </span>
      }
      aside={
        <span className={`${layout.hint} ${css.time}`} data-unread={pane ? undefined : unread}>
          {!pane && unread && <span aria-hidden className={css.unreadDot} data-unread />}
          {item.time}
        </span>
      }
    >
      {/* Whole: a subject often carries an amount or a reference, never cut. Only the excerpt is. */}
      <span className={css.itemSubject} data-unread={unread}>
        <TexteIdentifiants text={item.subject} />
      </span>
      {!pane && (
        <span className={`${layout.muted} ${layout.ellipsis}`} data-excerpt>
          <TexteIdentifiants text={excerptOf(item.body)} />
        </span>
      )}
      <span className={pane ? panes.tags : css.tags}>
        <Badge
          label={EMAIL_CATEGORIES[item.category].tag}
          tone={TONE[item.category]}
          icon={item.ai?.categoryProposed ? 'sparkle' : undefined}
          title={item.ai?.categoryProposed ? 'Catégorie proposée par l’IA' : undefined}
        />
        {item.creditor && <span className={layout.hint}>{companyName(item.creditor)}</span>}
        {item.source === 'DEBTOR_PORTAL' && <Badge label="Espace paiement" tone="teal" />}
      </span>
    </ElementChoix>
  );
}
