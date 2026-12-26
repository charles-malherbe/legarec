import { companyName, formatCents, fullName, todayInParis, type PaymentPlan } from '@legarec/contracts';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import interactionPlugin from '@fullcalendar/react/interaction';
import frLocale from '@fullcalendar/react/locales/fr';
import classicTheme from '@fullcalendar/react/themes/classic';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/palette.css';
import '@fullcalendar/react/themes/classic/theme.css';
import { Bouton } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import css from './PlansCalendar.module.css';

type Installment = PaymentPlan['installments'][number];
const TONE: Record<Installment['state'], string> = { PAID: 'success', MISSED: 'danger', UPCOMING: 'info' };
const STATE: Record<Installment['state'], string> = { PAID: 'payée', MISSED: 'impayée', UPCOMING: 'à venir' };
const debtorName = (plan: PaymentPlan) => (plan.identifier === 'Particulier' ? fullName(plan.debtor) : companyName(plan.debtor));
const monthLabel = (month: string) => {
  const text = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${month}-01T00:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const shift = (month: string, months: number) => {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 7);
};

/** The installments of the plans shown, month by month (FullCalendar, loaded with this view only). A click opens the plan. */
export function PlansCalendar({ plans, onPick }: { plans: PaymentPlan[]; onPick: (id: string) => void }) {
  const today = todayInParis();
  const [month, setMonth] = useState(today.slice(0, 7));
  const events = plans.flatMap((plan) =>
    plan.installments.map((item) => ({
      id: `${plan.id}:${item.number}`,
      title: `${debtorName(plan)} · ${formatCents(item.amount, { decimals: 'never' })}`,
      start: item.date,
      allDay: true,
      extendedProps: { plan: plan.id, tone: TONE[item.state], label: `Échéance ${item.number}/${plan.installments.length} ${STATE[item.state]}` },
    })),
  );
  const count = events.filter((event) => event.start.startsWith(month)).length;
  return (
    <section aria-label="Calendrier des échéances" className={css.calendar}>
      <div className={css.head}>
        <span className={layout.inline}>
          <Bouton variant="secondary" size="sm" icon="chevron-left" iconOnly label="Mois précédent" onPress={() => setMonth(shift(month, -1))} />
          <strong aria-live="polite">{monthLabel(month)}</strong>
          <Bouton variant="secondary" size="sm" icon="chevron-right" iconOnly label="Mois suivant" onPress={() => setMonth(shift(month, 1))} />
          <Bouton variant="secondary" size="sm" label="Aujourd’hui" onPress={() => setMonth(today.slice(0, 7))} />
        </span>
        <span className={layout.hint}>
          {count} échéance{count > 1 ? 's' : ''} ce mois-ci
        </span>
      </div>
      <FullCalendar
        key={month}
        plugins={[dayGridPlugin, interactionPlugin, classicTheme]}
        locale={frLocale}
        firstDay={1}
        initialView="dayGridMonth"
        initialDate={`${month}-01`}
        now={today}
        timeZone="UTC"
        headerToolbar={false}
        height="auto"
        fixedWeekCount={false}
        showNonCurrentDates={false}
        eventColor="transparent"
        dayMaxEvents={3}
        events={events}
        eventContent={(info) => (
          <span
            className={css.event}
            data-tone={info.event.extendedProps.tone as string}
            title={`${info.event.title} · ${info.event.extendedProps.label as string}`}
          >
            {info.event.title}
          </span>
        )}
        dayHeaderInnerClass={css.dayHeader}
        dayCellTopInnerClass={css.dayNumber}
        moreLinkInnerClass={css.dayNumber}
        eventClick={(info) => onPick(info.event.extendedProps.plan as string)}
      />
      <p className={css.legend}>
        {(['UPCOMING', 'PAID', 'MISSED'] as const).map((state) => (
          <span key={state}>
            <span aria-hidden className={css.swatch} data-tone={TONE[state]} />
            Échéance {STATE[state]}
          </span>
        ))}
      </p>
    </section>
  );
}
