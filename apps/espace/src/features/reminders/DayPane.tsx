import { companyName, REMINDER_LABELS, type Reminder } from '@legarec/contracts';
import { AffichageCompact, Badge, Bouton, Carte, Faits, ligneCliquable, lignesEgales } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { use, useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { soonAt } from '../../app/features';
import { capital, fr } from './days';
import { ctaOf, notedByHand, ownedBy, statusOf, TONE } from './kinds';
import type { ReminderActions } from './useReminderActions';
import css from './Reminders.module.css';

interface Props {
  day: string;
  today: string;
  items: Reminder[];
  weekly: { emails: number; sms: number; letters: number };
  /** Picked in the calendar: shown among the others of its day. */
  current: string | null;
  actions: ReminderActions;
}

/** The reminders of the day chosen, each with what can be done, and what the scenarios send this week. */
export function DayPane({ day, today, items, weekly, current, actions }: Props) {
  const compact = use(AffichageCompact);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (current) list.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [current, day]);

  const main = (item: Reminder) => {
    if (!actions.actable(item)) return null;
    const page = actions.pageOf(item);
    const label = ctaOf(item);
    const name = companyName(item.debtor);
    const leads = item.type === 'CALL' || item.type === 'COURT_DEADLINE';
    // Without the calls page, « Appeler » says « Bientôt » and leads to its page.
    return page ? (
      <Bouton
        size="sm"
        label={label}
        ariaLabel={leads ? `${label} ${name}` : `${label} : ${name}`}
        href={page}
        soon={item.type === 'COURT_DEADLINE' ? undefined : soonAt(page.split('?')[0]!)}
      />
    ) : (
      <Bouton size="sm" label={label} ariaLabel={`${label} : ${name}`} onPress={() => actions.act(item)} />
    );
  };
  const buttons = (item: Reminder) => (
    <span className={compact ? css.actions : layout.inline}>
      <Bouton
        variant="secondary"
        size="sm"
        label="Reporter"
        ariaLabel={`Reporter : ${companyName(item.debtor)}`}
        title="Reporter au lendemain"
        onPress={() => void actions.postpone(item)}
      />
      {notedByHand(item) && (
        <Bouton
          variant="secondary"
          size="sm"
          icon={compact ? 'check' : undefined}
          iconOnly={compact}
          label="Marquer comme faite"
          ariaLabel={`Marquer comme faite : ${companyName(item.debtor)}`}
          onPress={() => actions.finish(item)}
        />
      )}
      {ownedBy(item) && (
        <>
          <Bouton
            variant="secondary"
            size="sm"
            icon={compact ? 'edit' : undefined}
            iconOnly={compact}
            label="Modifier"
            ariaLabel={`Modifier la relance : ${companyName(item.debtor)}`}
            onPress={() => actions.edit(item)}
          />
          <Bouton
            variant="danger-outline"
            size="sm"
            icon={compact ? 'trash' : undefined}
            iconOnly={compact}
            label="Supprimer"
            ariaLabel={`Supprimer la relance : ${companyName(item.debtor)}`}
            onPress={() => actions.remove(item)}
          />
        </>
      )}
      {main(item)}
    </span>
  );
  const status = (item: Reminder) => (
    <strong className={item.done ? layout.success : css.status} data-auto={item.automatic || undefined}>
      {statusOf(item, today)}
    </strong>
  );
  const { menu } = actions;
  const reminders =
    items.length === 0 ? (
      <p className={layout.body}>Aucune relance prévue ce jour-là.</p>
    ) : (
      <ul ref={lignesEgales} className={`${layout.list} ${layout.stack}`}>
        {items.map((item) => (
          <li
            key={item.id}
            className={css.item}
            aria-current={item.id === current || undefined}
            {...ligneCliquable}
            onContextMenu={
              menu
                ? (event) => {
                    event.preventDefault();
                    void menu(item);
                  }
                : undefined
            }
          >
            <span className={layout.between}>
              <Badge label={REMINDER_LABELS[item.type]} tone={TONE[item.type]} />
              {compact ? (
                <span className={layout.inline}>
                  {item.time && <span className={layout.hint}>{item.time}</span>}
                  {status(item)}
                </span>
              ) : (
                <span className={layout.hint}>
                  {item.time ?? '—'} · {item.automatic ? 'automatique' : 'manuel'}
                </span>
              )}
            </span>
            <span className={layout.text}>
              {item.caseId ? (
                <Link to={`/debiteurs/${item.caseId}`} className={layout.strong} data-opens>
                  {companyName(item.debtor)}
                </Link>
              ) : (
                <strong className={layout.strong}>{companyName(item.debtor)}</strong>
              )}
              <span className={layout.muted}>
                {item.title} · {companyName(item.creditor)}
              </span>
            </span>
            {item.limit && !item.done && <span className={layout.danger}>{item.limit}</span>}
            {compact ? (
              !item.done && item.canAct && buttons(item)
            ) : (
              <span className={layout.between}>
                {status(item)}
                {!item.done && item.canAct && buttons(item)}
              </span>
            )}
          </li>
        ))}
      </ul>
    );
  const title = capital(fr(day, { weekday: 'long', day: 'numeric', month: 'long' }));
  const count = `${items.length} relance${items.length > 1 ? 's' : ''}`;
  const scenarios = (
    <Link to="/parametres/scenarios" className={layout.link}>
      Modifier les scénarios de relance →
    </Link>
  );
  const sends = (
    <>
      <Faits
        items={[
          ['E-mails de relance', weekly.emails],
          ['SMS', weekly.sms],
          ['Courriers à imprimer', weekly.letters],
        ]}
      />
      {scenarios}
    </>
  );
  if (compact)
    return (
      <div className={`${layout.card} ${css.pane}`}>
        <header className={css.paneHead}>
          <h2 className={css.paneTitle}>{title}</h2>
          <Badge label={count} tone="marine" />
        </header>
        <div ref={list} className={css.paneList}>
          {reminders}
        </div>
        <section aria-label="Envois automatiques cette semaine" className={css.paneFoot}>
          <h3 className={css.paneTitle}>Envois automatiques cette semaine</h3>
          <p className={css.sends}>
            {weekly.emails} e-mails · {weekly.sms} SMS · {weekly.letters} courriers
          </p>
          {scenarios}
        </section>
      </div>
    );
  return (
    <>
      <Carte title={title} badge={count}>
        <div ref={list}>{reminders}</div>
      </Carte>
      <Carte title="Envois automatiques cette semaine">
        <div className={layout.stack}>{sends}</div>
      </Carte>
    </>
  );
}
