import { companyName, EMAIL_CATEGORIES, type EmailThread } from '@legarec/contracts';
import { Avatar, Badge, ElementChoix, EtatListe, ListeElements, Pagination, TexteIdentifiants, type EtatListeProps } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { Fragment, type KeyboardEvent, type ReactNode, type Ref } from 'react';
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

/** The day of a message, from the time its list gives: an hour is today's (`listTime` of the API). */
const dayOf = ({ time }: EmailThread) => (/^\d{1,2}:\d{2}$/u.test(time) ? 'Aujourd’hui' : time === 'Hier' ? time : 'Plus ancien');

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
          {rows.map((item, index) => {
            const row = { item, current: item.id === currentId, onOpen: () => onOpen(item) };
            if (!pane) return <MessageRow key={item.id} {...row} />;
            const day = dayOf(item);
            return (
              <Fragment key={item.id}>
                {(index === 0 || dayOf(rows[index - 1]!) !== day) && (
                  <li data-free className={panes.day}>
                    <h3>{day}</h3>
                  </li>
                )}
                <PaneRow {...row} onMenu={pane.onMenu} />
              </Fragment>
            );
          })}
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

interface RowProps {
  item: EmailThread;
  current: boolean;
  onOpen: () => void;
}

/** The subject of the message, proposed by the assistant until someone confirms it. */
function Category({ item }: { item: EmailThread }) {
  const proposed = item.ai?.categoryProposed;
  return (
    <Badge
      label={EMAIL_CATEGORIES[item.category].tag}
      tone={TONE[item.category]}
      icon={proposed ? 'sparkle' : undefined}
      title={proposed ? 'Catégorie proposée par l’IA' : undefined}
    />
  );
}

/**
 * A message in the desktop application (29/12/2026): three lines of one height, whatever their texts. The subject and the
 * creditor keep to one line: the message, whole, is beside the list, and the pointer gives the rest.
 */
function PaneRow({ item, current, onOpen, onMenu }: RowProps & { onMenu: ((item: EmailThread) => void) | null }) {
  const unread = item.unread || undefined;
  const creditor = item.creditor && companyName(item.creditor);
  return (
    <ElementChoix
      data-id={item.id}
      aria-current={current}
      onClick={onOpen}
      onContextMenu={
        onMenu
          ? (event) => {
              event.preventDefault();
              onMenu(item);
            }
          : undefined
      }
      // For the eye only: the name is written beside it.
      media={
        <span aria-hidden className={panes.face}>
          <Avatar title={item.from} size={32} tone={item.unread ? 'marine' : 'neutral'} />
        </span>
      }
      title={
        <span className={panes.oneLine} data-unread={unread} title={item.from}>
          {item.from}
          {item.unread && <span className={layout.hidden}> (non lu)</span>}
        </span>
      }
      // Under « Hier », the hour says more than the day once again.
      aside={<span className={`${layout.hint} ${css.time}`}>{item.time === 'Hier' ? item.date.split(', ').at(-1) : item.time}</span>}
    >
      <span className={panes.about}>
        <span className={panes.oneLine} data-unread={unread} title={item.subject}>
          <TexteIdentifiants text={item.subject} />
        </span>
        {item.unread && <span aria-hidden className={css.unreadDot} data-unread />}
      </span>
      <span className={panes.tags}>
        <Category item={item} />
        {item.source === 'DEBTOR_PORTAL' && <Badge label="Espace paiement" tone="teal" />}
        {creditor && (
          <span className={`${layout.hint} ${panes.oneLine}`} title={creditor}>
            {creditor}
          </span>
        )}
      </span>
    </ElementChoix>
  );
}

function MessageRow({ item, current, onOpen }: RowProps) {
  const unread = item.unread || undefined;
  return (
    <ElementChoix
      data-id={item.id}
      aria-current={current}
      onClick={onOpen}
      // The accent of the mock-up, never the only sign: the name is bold, « non lu » is read.
      media={
        <span aria-hidden>
          <Avatar title={item.from} size={32} tone={unread ? 'marine' : 'neutral'} />
        </span>
      }
      // The name wraps beside the time, which keeps its place on the right.
      title={
        <span className={css.from} data-unread={unread}>
          {item.from}
          {item.unread && <span className={layout.hidden}> (non lu)</span>}
        </span>
      }
      aside={
        <span className={`${layout.hint} ${css.time}`} data-unread={unread}>
          {unread && <span aria-hidden className={css.unreadDot} data-unread />}
          {item.time}
        </span>
      }
    >
      {/* Whole: a subject often carries an amount or a reference, never cut. Only the excerpt is. */}
      <span className={css.itemSubject} data-unread={unread}>
        <TexteIdentifiants text={item.subject} />
      </span>
      <span className={`${layout.muted} ${layout.ellipsis}`} data-excerpt>
        <TexteIdentifiants text={excerptOf(item.body)} />
      </span>
      <span className={css.tags}>
        <Category item={item} />
        {item.creditor && <span className={layout.hint}>{companyName(item.creditor)}</span>}
        {item.source === 'DEBTOR_PORTAL' && <Badge label="Espace paiement" tone="teal" />}
      </span>
    </ElementChoix>
  );
}
