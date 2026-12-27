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
import {
  Faits,
  ligneCliquable,
  AffichageCompact,
  lignesEgales,
  Alerte,
  Avis,
  Badge,
  Bouton,
  Carte,
  Champ,
  EtatListe,
  Icone,
  PageHeader,
  Toolbar,
  useConfirm,
  useToast,
  type Tone,
  BoutonLibre,
} from '@legarec/ui';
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
import { use, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCreditorScope } from '../../app/creditorScope';
import { useExport } from '../../app/exportFile';
import { useApi, useChange } from '../../app/data';
import { soonAt } from '../../app/features';
import layout from '@legarec/ui/layout.module.css';
import { matches } from '../../shared/listState';
import { officerOptions } from '../../shared/officers';
import { EditReminder } from './EditReminder';
import { PlanReminder } from './PlanReminder';
import { UncertainSendings } from './UncertainSendings';
import { useCurrentUser } from '../../app/session';
import css from './Reminders.module.css';

const TONE: Record<ReminderType, Tone> = { EMAIL: 'info', SMS: 'teal', CALL: 'marine', LETTER: 'warning', INSTALLMENT: 'success', COURT_DEADLINE: 'danger' };
const VIEWS = {
  month: ['Mois', 'dayGridMonth'],
  week: ['Semaine', 'timeGridWeek'],
  day: ['Jour', 'timeGridDay'],
  list: ['Liste', 'listMonth'],
} as const;
/** Week and day are drawn by the hour; month and list by the day. */
const hourly = (view: keyof typeof VIEWS) => view === 'week' || view === 'day';
const fr = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...options }).format(new Date(`${iso}T00:00:00Z`));
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const shift = (iso: string, months: number) => {
  const date = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
};
const addDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const weekOf = (iso: string) => {
  const date = new Date(`${iso}T00:00:00Z`);
  const start = addDays(iso, -((date.getUTCDay() + 6) % 7));
  return [start, addDays(start, 6)] as const;
};
const statusOf = (item: Reminder, today: string) =>
  item.done ? (item.type === 'INSTALLMENT' ? 'Payée' : 'Fait') : item.automatic ? 'Envoi automatique' : item.date < today ? 'En retard' : 'À faire';
const ctaOf = (item: Reminder) =>
  ({ CALL: 'Appeler', INSTALLMENT: 'Pointer', COURT_DEADLINE: 'Ouvrir', EMAIL: 'Envoyer', SMS: 'Envoyer', LETTER: 'Rédiger' })[item.type];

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

function Agenda({ today, items, weekly }: { today: string; items: Reminder[]; weekly: { emails: number; sms: number; letters: number } }) {
  const Notice = use(AffichageCompact) ? Avis : Alerte;
  const scope = useCreditorScope();
  const user = useCurrentUser();
  const change = useChange();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const toast = useToast();
  const [view, setView] = useState<keyof typeof VIEWS>('month');
  const [selected, setSelected] = useState(today);
  const [hidden, setHidden] = useState<ReminderType[]>([]);
  const [query, setQuery] = useState('');
  const [officer, setOfficer] = useState('all');
  // The Director and the manager filter by colleague, among the active accounts of the firm; an officer sees their own.
  const validates = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  const choices = useApi(caseChoices, '/cases/choices', { enabled: validates });
  const [planning, setPlanning] = useState(false);
  const [editing, setEditing] = useState<Reminder | null>(null);
  const { exporting, exportFile } = useExport();
  const month = selected.slice(0, 7);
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
  const ofDay = visible.filter((item) => item.date === selected);
  const todays = items.filter((item) => item.date === today);
  const [from, to] = weekOf(today);
  const limits = visible.filter((item) => item.limit && !item.done);

  const postpone = async (item: Reminder) => {
    const next = addDays(item.date, 1);
    await change(`/reminders/${item.id}`, { method: 'PUT', body: { date: next } });
    toast({
      message: `Relance reportée au ${fr(next, { day: '2-digit', month: '2-digit', year: 'numeric' })}.`,
      undo: () => void change(`/reminders/${item.id}`, { method: 'PUT', body: { date: item.date } }),
    });
  };
  /** Dragged to another day or hour in the calendar: the same change as « Reporter », with « Annuler ». */
  const move = async (item: Reminder, date: string, time: string | null | undefined, revert: () => void) => {
    const before = { date: item.date, ...(item.time ? { time: item.time } : {}) };
    try {
      await change(`/reminders/${item.id}`, { method: 'PUT', body: { date, ...(time ? { time } : {}) } });
    } catch {
      revert();
      toast({ message: 'La relance n’a pas pu être déplacée.' });
      return;
    }
    toast({
      message: `Relance déplacée au ${fr(date, { day: '2-digit', month: '2-digit', year: 'numeric' })}${time ? ` à ${time}` : ''}.`,
      undo: () => void change(`/reminders/${item.id}`, { method: 'PUT', body: before }),
    });
  };
  /** The agenda sends nothing itself: a reminder already made is only noted as done (27/12/2026). */
  const finish = (item: Reminder) =>
    confirm({
      title: `Marquer comme faite la relance de ${companyName(item.debtor)} ?`,
      body: 'Rien n’est envoyé : la relance est notée comme faite dans l’historique du dossier. Elle ne pourra plus être modifiée.',
      confirmLabel: 'Marquer comme faite',
      details: [
        { k: 'Débiteur', v: companyName(item.debtor) },
        { k: 'Créancier', v: companyName(item.creditor) },
        { k: 'Canal', v: REMINDER_LABELS[item.type] },
        { k: 'Objet', v: item.title },
      ],
      onConfirm: async () => {
        await change(`/reminders/${item.id}`, { method: 'PUT', body: { done: true } });
        toast({ message: 'Relance marquée comme faite.' });
      },
    });
  /** Planned by hand and not done: « Modifier » and « Supprimer » (19/12/2026); never an installment nor an automatic send. */
  const ownedBy = (item: Reminder) => !item.automatic && !item.done && item.canAct && item.type !== 'INSTALLMENT' && item.type !== 'COURT_DEADLINE';
  const remove = (item: Reminder) =>
    confirm({
      title: `Supprimer cette relance de ${companyName(item.debtor)} ?`,
      body: 'Elle sort de l’agenda ; l’historique du dossier garde la trace de sa suppression.',
      tone: 'danger',
      confirmLabel: 'Supprimer',
      details: [
        { k: 'Débiteur', v: companyName(item.debtor) },
        { k: 'Canal', v: REMINDER_LABELS[item.type] },
        { k: 'Date', v: `${fr(item.date, { day: '2-digit', month: '2-digit', year: 'numeric' })}${item.time ? ` à ${item.time}` : ''}` },
        { k: 'Objet', v: item.title },
      ],
      onConfirm: async () => {
        await change(`/reminders/${item.id}`, { method: 'DELETE' });
        toast({ message: 'Relance supprimée.' });
      },
    });
  const point = async (item: Reminder) => {
    await change(`/reminders/${item.id}`, { method: 'PUT', body: { done: true } });
    toast({ message: 'Échéance pointée.', undo: () => void change(`/reminders/${item.id}`, { method: 'PUT', body: { done: false } }) });
  };
  const action = (item: Reminder) =>
    item.type === 'CALL' ? (
      // Without the calls page, « Appeler » says « Bientôt » and leads to its page.
      <Bouton size="sm" label="Appeler" ariaLabel={`Appeler ${companyName(item.debtor)}`} href="/appels" soon={soonAt('/appels')} />
    ) : item.type === 'COURT_DEADLINE' ? (
      <Bouton size="sm" label="Ouvrir" ariaLabel={`Ouvrir ${companyName(item.debtor)}`} href="/contentieux" />
    ) : item.type === 'INSTALLMENT' ? (
      <Bouton size="sm" label={ctaOf(item)} ariaLabel={`${ctaOf(item)} : ${companyName(item.debtor)}`} onPress={() => void point(item)} />
    ) : (
      <>
        <Bouton
          variant="secondary"
          size="sm"
          label="Marquer comme faite"
          ariaLabel={`Marquer comme faite : ${companyName(item.debtor)}`}
          onPress={() => finish(item)}
        />
        {/* Where it is written, checked and sent, on its debtor: the letter page, or the window of a reminder of the case. */}
        {item.caseId &&
          (item.type === 'LETTER' ? (
            <Bouton
              size="sm"
              label={ctaOf(item)}
              ariaLabel={`${ctaOf(item)} : ${companyName(item.debtor)}`}
              href={`/documents/rediger?dossier=${encodeURIComponent(item.caseId)}`}
              soon={soonAt('/documents/rediger')}
            />
          ) : (
            <Bouton
              size="sm"
              label={ctaOf(item)}
              ariaLabel={`${ctaOf(item)} : ${companyName(item.debtor)}`}
              onPress={() => void navigate(`/debiteurs/${item.caseId}`, { state: { panel: 'reminder', channel: item.type } })}
            />
          ))}
      </>
    );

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
            sub: 'semaine 47',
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
          // « Exporter l'agenda » (13/12/2026): a file for Outlook, Google Agenda or Calendrier, the reminders of one's own cases.
          { label: 'Exporter l’agenda', loading: exporting, onPress: () => void exportFile('/reminders/calendar') },
          { label: 'Démarrer ma session d’appels', href: '/appels', soon: soonAt('/appels') },
          { label: 'Rédiger un courrier', href: '/documents/rediger', soon: soonAt('/documents/rediger') },
          { label: 'Planifier une relance', primary: true, kbd: 'N', expanded: planning, onPress: () => setPlanning(!planning) },
        ]}
      />
      {planning && (
        <PlanReminder
          today={today}
          date={selected}
          onDone={(date) => {
            setPlanning(false);
            setSelected(date);
          }}
        />
      )}
      <Toolbar
        main
        label="Naviguer dans l'agenda"
        placeholder="Débiteur, SIRET…"
        query={query}
        onQuery={setQuery}
        period={
          view === 'day'
            ? {
                // The day view goes from one day to the next.
                label: capital(fr(selected, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })),
                prev: () => setSelected(addDays(selected, -1)),
                next: () => setSelected(addDays(selected, 1)),
                today: () => setSelected(today),
                prevLabel: 'Jour précédent',
                nextLabel: 'Jour suivant',
              }
            : {
                label: capital(fr(`${month}-01`, { month: 'long', year: 'numeric' })),
                prev: () => setSelected(shift(selected, -1)),
                next: () => setSelected(shift(selected, 1)),
                today: () => setSelected(today),
                prevLabel: 'Mois précédent',
                nextLabel: 'Mois suivant',
              }
        }
        filters={
          validates ? [{ label: 'Gestionnaire', value: officer, options: officerOptions(user, choices.data?.officers ?? []), onChange: setOfficer }] : []
        }
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : (inScope[0]?.creditor ?? 'Créancier'),
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
        views={(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((id) => ({ label: VIEWS[id][0], selected: view === id, pick: () => setView(id) }))}
      />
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
              {REMINDER_LABELS[type]} <span className={layout.hint}>{inScope.filter((item) => item.type === type && item.date.startsWith(month)).length}</span>
            </BoutonLibre>
          );
        })}
      </div>
      {/* The manager and the Director, and the Developer for the Director under the administrative delegation (question 410). */}
      {(directs(user.role) || handlesAsManager(user)) && <UncertainSendings />}
      {limits.length > 0 && (
        <Notice
          tone="warning"
          title={`${limits.length} relance${limits.length > 1 ? 's' : ''} hors des limites de contact`}
          text={limits.map((item) => `${companyName(item.debtor)} : ${item.limit}`).join(' · ')}
          actionLabel="Voir les limites"
          actionHref="/parametres/relances"
        />
      )}
      <div className={layout.columns}>
        <div className={layout.wide}>
          <section aria-label="Calendrier" className={`${layout.card} ${css.calendar}`}>
            <FullCalendar
              key={`${view}-${hourly(view) ? selected : month}`}
              plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin, classicTheme]}
              locale={frLocale}
              firstDay={1}
              initialView={VIEWS[view][1]}
              initialDate={hourly(view) ? selected : `${month}-01`}
              now={today}
              timeZone="UTC"
              headerToolbar={false}
              height="auto"
              fixedWeekCount={false}
              showNonCurrentDates={false}
              eventColor="transparent"
              dayMaxEvents={3}
              // Missing from the French locale of FullCalendar.
              timedText="Horaires"
              slotMinTime="08:00:00"
              slotMaxTime="20:00:00"
              slotDuration="00:30:00"
              events={visible.map((item) => ({
                id: item.id,
                title: hourly(view) || !item.time ? companyName(item.debtor) : `${item.time} ${companyName(item.debtor)}`,
                start: hourly(view) && item.time ? `${item.date}T${item.time}` : item.date,
                allDay: !hourly(view) || !item.time,
                // Moved like « Reporter » moves it: only one that can still be acted on.
                editable: !item.done && item.canAct,
                durationEditable: false,
              }))}
              eventDrop={(info) => {
                const item = visible.find((entry) => entry.id === info.event.id);
                const start = info.event.startStr;
                if (!item || !start) return info.revert();
                const date = start.slice(0, 10);
                const time = info.event.allDay ? item.time : start.slice(11, 16);
                if (date === item.date && time === item.time) return;
                void move(item, date, time, info.revert);
              }}
              eventContent={(info) => {
                const item = visible.find((entry) => entry.id === info.event.id);
                return item ? (
                  <span className={css.event} data-tone={TONE[item.type]} data-done={item.done || undefined}>
                    {item.limit && !item.done && (
                      <Icone icon="alert" size={12} label="Date limite" layout={{ marginRight: 'var(--sp-1)', verticalAlign: '-1px' }} />
                    )}
                    {info.event.title}
                    {view === 'list' && ` · ${item.title} · ${statusOf(item, today)}`}
                  </span>
                ) : null;
              }}
              dayHeaderInnerClass={css.dayHeader}
              dayCellTopInnerClass={css.dayNumber}
              moreLinkInnerClass={css.dayNumber}
              dayCellClass={(info) => (info.date.toISOString().slice(0, 10) === selected ? (css.selected ?? '') : '')}
              dateClick={(info) => setSelected(info.dateStr.slice(0, 10))}
              eventClick={(info) => {
                const item = visible.find((entry) => entry.id === info.event.id);
                if (item) setSelected(item.date);
              }}
            />
          </section>
          <div className={css.day}>
            <Champ
              label="Jour affiché à droite"
              type="date"
              value={selected}
              onChange={(day) => {
                if (day) setSelected(day);
              }}
            />
          </div>
        </div>
        <aside className={layout.aside} aria-label="Relances du jour">
          <Carte
            title={capital(fr(selected, { weekday: 'long', day: 'numeric', month: 'long' }))}
            badge={`${ofDay.length} relance${ofDay.length > 1 ? 's' : ''}`}
          >
            {ofDay.length === 0 ? (
              <p className={layout.body}>Aucune relance prévue ce jour-là.</p>
            ) : (
              <ul ref={lignesEgales} className={`${layout.list} ${layout.stack}`}>
                {ofDay.map((item) => (
                  <li key={item.id} className={css.item} {...ligneCliquable}>
                    <span className={layout.between}>
                      <Badge label={REMINDER_LABELS[item.type]} tone={TONE[item.type]} />
                      <span className={layout.hint}>
                        {item.time ?? '—'} · {item.automatic ? 'automatique' : 'manuel'}
                      </span>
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
                    <span className={layout.between}>
                      <strong className={item.done ? layout.success : css.status} data-auto={item.automatic || undefined}>
                        {statusOf(item, today)}
                      </strong>
                      {!item.done && item.canAct && (
                        <span className={layout.inline}>
                          <Bouton
                            variant="secondary"
                            size="sm"
                            label="Reporter"
                            ariaLabel={`Reporter : ${companyName(item.debtor)}`}
                            onPress={() => void postpone(item)}
                          />
                          {ownedBy(item) && (
                            <>
                              <Bouton
                                variant="secondary"
                                size="sm"
                                label="Modifier"
                                ariaLabel={`Modifier la relance : ${companyName(item.debtor)}`}
                                onPress={() => setEditing(item)}
                              />
                              <Bouton
                                variant="danger-outline"
                                size="sm"
                                label="Supprimer"
                                ariaLabel={`Supprimer la relance : ${companyName(item.debtor)}`}
                                onPress={() => remove(item)}
                              />
                            </>
                          )}
                          {action(item)}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Carte>
          <Carte title="Envois automatiques cette semaine">
            <div className={layout.stack}>
              <Faits
                items={[
                  ['E-mails de relance', weekly.emails],
                  ['SMS', weekly.sms],
                  ['Courriers à imprimer', weekly.letters],
                ]}
              />
              <Link to="/parametres/scenarios" className={layout.link}>
                Modifier les scénarios de relance →
              </Link>
            </div>
          </Carte>
        </aside>
      </div>
      {editing && <EditReminder item={editing} today={today} onClose={() => setEditing(null)} />}
    </>
  );
}
