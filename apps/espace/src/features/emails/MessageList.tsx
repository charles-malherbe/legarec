import { companyName, EMAIL_CATEGORIES, type EmailThread } from '@legarec/contracts';
import { Badge, EtatListe, Pagination, TexteIdentifiants, type EtatListeProps, BoutonLibre } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import type { KeyboardEvent, ReactNode, Ref } from 'react';
import css from './Emails.module.css';
import { TONE } from './mailbox';
import { ListHead } from './parts';

interface MessageListProps {
  ref?: Ref<HTMLElement>;
  title: string;
  /** What the folder holds, beside its title: nothing while the mailbox is not read. */
  summary?: ReactNode;
  /** Loading, error, empty or no result: said instead of the rows. */
  state?: EtatListeProps;
  rows: EmailThread[];
  currentId?: string;
  paging?: { total: number; page: number; size: number; onPage: (page: number) => void; onSize: (size: number) => void };
  onOpen: (item: EmailThread) => void;
}

/** Up and down arrows, Home and End move between the messages; Enter or Space opens the one that has the focus. */
function moveFocus(event: KeyboardEvent<HTMLUListElement>) {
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
}

/** The conversations of a folder, a page at a time: sender and time, whole subject, excerpt, then labels. */
export function MessageList({ ref, title, summary, state, rows, currentId, paging, onOpen }: MessageListProps) {
  return (
    <section ref={ref} aria-label="Liste des e-mails" className={`${layout.card} ${css.listPane}`}>
      <ListHead title={title}>{summary}</ListHead>
      {state ? (
        <EtatListe {...state} />
      ) : (
        <ul className={`${layout.scroll} ${css.messages}`} tabIndex={0} aria-label="Messages" onKeyDown={moveFocus}>
          {rows.map((item) => (
            <li key={item.id}>
              <MessageRow item={item} current={item.id === currentId} onOpen={() => onOpen(item)} />
            </li>
          ))}
        </ul>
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

function MessageRow({ item, current, onOpen }: { item: EmailThread; current: boolean; onOpen: () => void }) {
  const unread = item.unread || undefined;
  return (
    <BoutonLibre data-id={item.id} className={layout.rowButton} aria-current={current} onClick={onOpen}>
      {/* The accent of the mock-up, never the only sign: the name is bold, « non lu » is read. */}
      <span aria-hidden className={css.unreadDot} data-unread={unread} />
      <span className={css.item}>
        {/* The name wraps beside the time, which keeps its place on the right. */}
        <span className={css.itemHead}>
          <strong className={css.from} data-unread={unread}>
            {item.from}
            {item.unread && <span className={layout.hidden}> (non lu)</span>}
          </strong>
          <span className={`${layout.hint} ${css.time}`}>{item.time}</span>
        </span>
        {/* Whole: a subject often carries an amount or a reference, never cut. Only the excerpt is. */}
        <span className={css.itemSubject} data-unread={unread}>
          <TexteIdentifiants text={item.subject} />
        </span>
        <span className={`${layout.muted} ${layout.ellipsis}`} data-excerpt>
          <TexteIdentifiants text={item.body.replace(/\s+/g, ' ')} />
        </span>
        <span className={css.tags}>
          <Badge
            label={EMAIL_CATEGORIES[item.category].tag}
            tone={TONE[item.category]}
            icon={item.ai?.categoryProposed ? 'sparkle' : undefined}
            title={item.ai?.categoryProposed ? 'Catégorie proposée par l’IA' : undefined}
          />
          {item.creditor && <Badge label={companyName(item.creditor)} />}
          {item.source === 'DEBTOR_PORTAL' && <Badge label="Espace paiement" tone="teal" />}
        </span>
      </span>
    </BoutonLibre>
  );
}
