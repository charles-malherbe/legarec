import {
  agenda as agendaSchema,
  caseChoices,
  companyName,
  handlesAsManager,
  REMINDER_LABELS,
  reminderType,
  type Reminder,
  type ReminderType,
  directs,
} from '@legarec/contracts';
import { AffichageCompact, Alerte, Avis, BoutonLibre, Carte, Champ, EtatListe, PageHeader, Toolbar } from '@legarec/ui';
import { use, useMemo, useRef, useState } from 'react';
import { useCreditorScope } from '../../app/creditorScope';
import { useExport } from '../../app/exportFile';
import { useApi } from '../../app/data';
import { soonAt } from '../../app/features';
import layout from '@legarec/ui/layout.module.css';
import { matches } from '../../shared/listState';
import { officerOptions } from '../../shared/officers';
import { AgendaCalendar } from './AgendaCalendar';
import { DayPane } from './DayPane';
import { capital, fr, periodOf, VIEWS, weekNumber, weekOf, type View } from './days';
import { EditReminder } from './EditReminder';
import { TONE } from './kinds';
import { PlanReminder } from './PlanReminder';
import { UncertainSendings } from './UncertainSendings';
import { useReminderActions } from './useReminderActions';
import { useCurrentUser } from '../../app/session';
import css from './Reminders.module.css';

export function RemindersPage() {
  const { data, isPending, error, refetch } = useApi(agendaSchema, '/reminders');
  if (isPending)
    return (
      <>
        <PageHeader title="Relances" description="Ce qui est prévu pour vos dossiers" loading />
        <Carte padding="none">
          <EtatListe kind="loading" count={8} />
        </Carte>
      </>
    );
  if (error || !data)
    return (
      <>
        <PageHeader title="Relances" description="Ce qui est prévu pour vos dossiers" />
        <Carte padding="none">
          <EtatListe kind="error" title="Impossible de charger l’agenda" onAction={() => void refetch()} />
        </Carte>
      </>
    );
  return <Agenda today={data.today} items={data.items} weekly={data.weekly} />;
}

/**
 * The agenda (rewritten on 27/12/2026): the calendar and, beside it, the day chosen. In the desktop application the two fill
 * the window, the whole month in sight, and « Planifier » and « Modifier » take the place of the day; in a browser the page
 * scrolls, as the others do.
 */
function Agenda({ today, items, weekly }: { today: string; items: Reminder[]; weekly: { emails: number; sms: number; letters: number } }) {
  const compact = use(AffichageCompact);
  const scope = useCreditorScope();
  const user = useCurrentUser();
  const [view, setView] = useState<View>('month');
  const [selected, setSelected] = useState(today);
  const [current, setCurrent] = useState<string | null>(null);
  const [hidden, setHidden] = useState<ReminderType[]>([]);
  const [query, setQuery] = useState('');
  const [officer, setOfficer] = useState('all');
  // The Director and the manager filter by colleague, among the active accounts of the firm; an officer sees their own.
  const validates = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  const choices = useApi(caseChoices, '/cases/choices', { enabled: validates });
  const [planning, setPlanning] = useState(false);
  const [editing, setEditing] = useState<Reminder | null>(null);
  const { exporting, exportFile } = useExport();
  const beside = useRef<HTMLElement>(null);
  const select = (day: string, reminder: string | null = null) => {
    setSelected(day);
    setCurrent(reminder);
  };
  const plan = (day = selected) => {
    select(day);
    setEditing(null);
    setPlanning(true);
  };
  const actions = useReminderActions({
    today,
    onEdit: (item) => {
      setPlanning(false);
      setEditing(item);
    },
  });
  const period = periodOf(view, selected);
  // On one line with the buttons in the application, where the pane writes the day in full.
  const label = compact && view === 'day' ? capital(fr(selected, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })) : period.label;
  const inScope = useMemo(
    () =>
      items.filter(
        (item) =>
          (scope.id === 'all' || item.creditorId === scope.id) &&
          (officer === 'all' || item.officerId === officer) &&
          matches(query, item.debtor, item.creditor, item.title),
      ),
    [items, scope.id, officer, query],
  );
  const visible = inScope.filter((item) => !hidden.includes(item.type));
  const todays = items.filter((item) => item.date === today);
  const [from, to] = weekOf(today);
  const limits = visible.filter((item) => item.limit && !item.done);

  const filters = validates
    ? [{ label: 'Gestionnaire', value: officer, options: officerOptions(user, choices.data?.officers ?? []), onChange: setOfficer }]
    : [];
  const types = (
    <div role="group" aria-label="Types de relance affichés" className={layout.chips}>
      {reminderType.options.map((type) => {
        const on = !hidden.includes(type);
        return (
          <BoutonLibre
            key={type}
            aria-pressed={on}
            className={layout.chip}
            onClick={() => setHidden(on ? [...hidden, type] : hidden.filter((item) => item !== type))}
          >
            <span aria-hidden className={css.swatch} data-tone={on ? TONE[type] : undefined} />
            {REMINDER_LABELS[type]}{' '}
            <span className={layout.hint}>{inScope.filter((item) => item.type === type && item.date >= period.from && item.date <= period.to).length}</span>
          </BoutonLibre>
        );
      })}
    </div>
  );
  const Notice = compact ? Avis : Alerte;
  const notices = (
    <>
      {/* The manager and the Director, and the Developer for the Director under the administrative delegation (question 410). */}
      {(directs(user.role) || handlesAsManager(user)) && <UncertainSendings />}
      {limits.length > 0 && (
        <Notice
          tone="warning"
          title={`${limits.length} relance${limits.length > 1 ? 's' : ''} hors des limites de contact`}
          // In the application, on one line: each reminder says why in the day beside the calendar.
          text={compact ? undefined : limits.map((item) => `${companyName(item.debtor)} : ${item.limit}`).join(' · ')}
          actionLabel="Voir les limites"
          actionHref="/parametres/relances"
        />
      )}
    </>
  );
  const form = planning && (
    <PlanReminder
      today={today}
      date={selected}
      onDone={(date) => {
        setPlanning(false);
        select(date);
      }}
    />
  );
  const edit = editing && <EditReminder key={editing.id} item={editing} today={today} inPage={compact} onClose={() => setEditing(null)} />;
  const calendar = (
    <AgendaCalendar
      view={view}
      today={today}
      selected={selected}
      items={visible}
      actions={actions}
      fill={compact}
      onSelect={select}
      onView={setView}
      onPlan={plan}
      onEnter={() => beside.current?.querySelector<HTMLElement>('a[href], button')?.focus()}
    />
  );
  // What is left to do first.
  const ofDay = visible.filter((item) => item.date === selected).sort((a, b) => Number(a.done) - Number(b.done));
  const day = <DayPane day={selected} today={today} items={ofDay} weekly={weekly} current={current} actions={actions} />;

  return (
    <>
      <PageHeader
        title="Relances"
        description="Ce qui est prévu pour vos dossiers"
        statsLabel="Aujourd'hui"
        stats={[
          {
            label: 'Aujourd’hui',
            value: capital(fr(today, { weekday: 'short', day: 'numeric', month: 'short' })).replaceAll(' ', '\u00a0'),
            sub: `semaine ${weekNumber(today)}`,
          },
          {
            label: 'À faire',
            value: String(todays.filter((item) => !item.done && !item.automatic).length),
            sub: 'appels et courriers manuels',
            tone: 'warning',
          },
          { label: 'Envois automatiques', value: String(todays.filter((item) => item.automatic).length), sub: 'e-mails et SMS du jour' },
          { label: 'Faits', value: String(todays.filter((item) => item.done).length), sub: 'depuis 8:00', tone: 'success' },
          { label: 'Cette semaine', value: String(items.filter((item) => item.date >= from && item.date <= to).length), sub: 'relances planifiées' },
        ]}
        actions={[
          // « Exporter » (13/12/2026): a file for Outlook, Google Agenda or Calendrier, the reminders of one's own cases.
          { label: 'Exporter', icon: 'download', iconOnly: true, loading: exporting, onPress: () => void exportFile('/reminders/calendar') },
          { label: 'Démarrer ma session d’appels', icon: 'phone', small: true, href: '/appels', soon: soonAt('/appels') },
          { label: 'Rédiger un courrier', icon: 'file', small: true, href: '/documents/rediger', soon: soonAt('/documents/rediger') },
          { label: 'Planifier une relance', primary: true, kbd: 'N', expanded: planning, onPress: () => (planning ? setPlanning(false) : plan()) },
        ]}
      />
      {!compact && form}
      <Toolbar
        main
        label="Naviguer dans l'agenda"
        placeholder="Débiteur, SIRET…"
        query={query}
        onQuery={setQuery}
        period={{ ...period, label, prev: () => select(period.go(-1)), next: () => select(period.go(1)), today: () => select(today) }}
        filters={compact ? [] : filters}
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : (inScope[0]?.creditor ?? 'Créancier'),
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
        views={(Object.keys(VIEWS) as View[]).map((id) => ({ label: VIEWS[id][0], selected: view === id, pick: () => setView(id) }))}
      />
      {compact ? (
        <>
          <Toolbar label="Filtrer l'agenda" noSearch filters={filters}>
            {types}
          </Toolbar>
          <div className={css.notices}>{notices}</div>
          <div data-panes="any" className={css.workspace}>
            {calendar}
            <aside ref={beside} aria-label="Relances du jour" className={css.beside}>
              {form || edit || day}
            </aside>
          </div>
        </>
      ) : (
        <>
          {types}
          {notices}
          <div className={layout.columns}>
            <div className={layout.wide}>
              {calendar}
              <div className={css.day}>
                <Champ
                  label="Jour affiché à droite"
                  type="date"
                  value={selected}
                  onChange={(value) => {
                    if (value) select(value);
                  }}
                />
              </div>
            </div>
            <aside ref={beside} className={layout.aside} aria-label="Relances du jour">
              {day}
            </aside>
          </div>
          {edit}
        </>
      )}
    </>
  );
}
