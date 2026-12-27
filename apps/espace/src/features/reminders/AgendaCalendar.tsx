import { companyName, todayInParis, type Reminder } from '@legarec/contracts';
import { Icone } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import interactionPlugin from '@fullcalendar/react/interaction';
import listPlugin from '@fullcalendar/react/list';
import timeGridPlugin from '@fullcalendar/react/timegrid';
import frLocale from '@fullcalendar/react/locales/fr';
import classicTheme from '@fullcalendar/react/themes/classic';
import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/palette.css';
import '@fullcalendar/react/themes/classic/theme.css';
import { useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { addDays, hourly, periodOf, VIEWS, type View } from './days';
import { statusOf, TONE } from './kinds';
import type { ReminderActions } from './useReminderActions';
import css from './Reminders.module.css';

const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const parisTime = () => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(new Date());

interface Props {
  view: View;
  today: string;
  selected: string;
  items: Reminder[];
  actions: ReminderActions;
  /** Takes the height it is given, the whole month in sight, instead of the height of what it holds. */
  fill: boolean;
  onSelect: (day: string, reminder?: string) => void;
  onView: (view: View) => void;
  onPlan: (day: string) => void;
  /** « Entrée » on the day chosen: to its reminders. */
  onEnter: () => void;
}

/** The reminders by month, week, day or list (FullCalendar). The arrows go from day to day; a reminder is dragged to move it. */
export function AgendaCalendar({ view, today, selected, items, actions, fill, onSelect, onView, onPlan, onEnter }: Props) {
  const root = useRef<HTMLElement>(null);
  const byId = (id: string | null | undefined) => items.find((item) => item.id === id);
  const period = periodOf(view, selected);
  const live = hourly(view) && todayInParis() === today;

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.target as Element).closest('[role="dialog"]')) return;
    const days = STEPS[event.key];
    const pages = { PageUp: -1, PageDown: 1 }[event.key];
    const next = days ? addDays(selected, days) : pages ? period.go(pages) : event.key === 'Home' ? today : undefined;
    if (next) {
      event.preventDefault();
      // The calendar is drawn again for another month: the focus stays on what holds it.
      root.current?.focus({ preventScroll: true });
      onSelect(next);
    } else if (event.key === 'Enter' && event.target === event.currentTarget) {
      event.preventDefault();
      onEnter();
    }
  };
  const under = (event: MouseEvent) => {
    const target = event.target as Element;
    return {
      item: byId(target.closest('[data-reminder]')?.getAttribute('data-reminder')),
      day: target.closest('[data-date]')?.getAttribute('data-date')?.slice(0, 10),
    };
  };
  // The habits of a calendar installed on the computer, in the desktop application alone: a double click opens, a right click offers.
  const { menu, dayMenu } = actions;
  const asCalendar =
    menu && dayMenu
      ? {
          onContextMenu: (event: MouseEvent) => {
            const { item, day } = under(event);
            if (!item && !day) return;
            event.preventDefault();
            onSelect(item?.date ?? day!, item?.id);
            if (item) void menu(item);
            else void dayMenu(day!, { plan: () => onPlan(day!), hours: () => onView('day') });
          },
          onDoubleClick: (event: MouseEvent) => {
            if ((event.target as Element).closest('a, [aria-haspopup], [role="dialog"]') && !(event.target as Element).closest('[data-reminder]')) return;
            const { item, day } = under(event);
            if (item) actions.open(item);
            else if (day && day >= today) onPlan(day);
          },
        }
      : {};

  return (
    <section
      ref={root}
      aria-label="Calendrier"
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown PageUp PageDown Home Enter"
      tabIndex={0}
      className={`${layout.card} ${css.calendar}`}
      data-fill={fill || undefined}
      onKeyDown={onKeyDown}
      {...asCalendar}
    >
      <FullCalendar
        key={`${view}-${period.from}`}
        plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin, classicTheme]}
        locale={frLocale}
        firstDay={1}
        initialView={VIEWS[view][1]}
        initialDate={period.from}
        now={live ? () => `${todayInParis()}T${parisTime()}` : today}
        nowIndicator={live}
        timeZone="UTC"
        headerToolbar={false}
        height={fill ? '100%' : 'auto'}
        expandRows={fill}
        fixedWeekCount={false}
        showNonCurrentDates={fill}
        eventColor="transparent"
        dayMaxEvents={fill ? true : 3}
        // Missing from the French locale of FullCalendar.
        timedText="Horaires"
        slotMinTime="08:00:00"
        slotMaxTime="20:00:00"
        slotDuration="00:30:00"
        events={items.map((item) => ({
          id: item.id,
          title: hourly(view) || !item.time ? companyName(item.debtor) : `${item.time} ${companyName(item.debtor)}`,
          start: hourly(view) && item.time ? `${item.date}T${item.time}` : item.date,
          allDay: !hourly(view) || !item.time,
          // Moved like « Reporter » moves it: only one that can still be acted on.
          editable: !item.done && item.canAct,
          durationEditable: false,
        }))}
        eventDrop={(info) => {
          const item = byId(info.event.id);
          const start = info.event.startStr;
          if (!item || !start) return info.revert();
          const date = start.slice(0, 10);
          const time = info.event.allDay ? item.time : start.slice(11, 16);
          if (date === item.date && time === item.time) return;
          void actions.move(item, date, time, info.revert);
        }}
        eventContent={(info) => {
          const item = byId(info.event.id);
          return item ? (
            <span
              className={css.event}
              data-reminder={item.id}
              data-tone={TONE[item.type]}
              data-done={item.done || undefined}
              title={`${companyName(item.debtor)} · ${item.title}`}
            >
              {item.limit && !item.done && <Icone icon="alert" size={12} label="Date limite" layout={{ marginRight: 'var(--sp-1)', verticalAlign: '-1px' }} />}
              {info.event.title}
              {view === 'list' && ` · ${item.title} · ${statusOf(item, today)}`}
            </span>
          ) : null;
        }}
        dayHeaderInnerClass={css.dayHeader}
        eventInnerClass={css.eventBox}
        dayCellTopInnerClass={css.dayNumber}
        moreLinkInnerClass={css.dayNumber}
        dayCellClass={(info) => (info.date.toISOString().slice(0, 10) === selected ? (css.selected ?? '') : '')}
        dateClick={(info) => {
          root.current?.focus({ preventScroll: true });
          onSelect(info.dateStr.slice(0, 10));
        }}
        eventClick={(info) => {
          const item = byId(info.event.id);
          if (item) onSelect(item.date, item.id);
        }}
      />
    </section>
  );
}
