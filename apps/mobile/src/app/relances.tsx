import { agenda, companyName, directs, handlesAsManager, REMINDER_LABELS, reminderType, type Reminder, type ReminderType } from '@legarec/contracts';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OfficerFilter } from '../features/OfficerFilter';
import { PagedList } from '../features/PagedList';
import { PeriodBar } from '../features/PeriodBar';
import { chosen, isLate } from '../features/reminders/agenda';
import { EditReminder } from '../features/reminders/EditReminder';
import { PlanReminder } from '../features/reminders/PlanReminder';
import { ReminderCard } from '../features/reminders/ReminderCard';
import { UncertainSendings } from '../features/reminders/UncertainSendings';
import { useApi } from '../lib/data';
import { byDay, longDay, spanOf, type Span } from '../lib/days';
import { useUser } from '../lib/session';
import { Sheet } from '../ui/feedback';
import { Select } from '../ui/forms';
import { Button, Chips, css, Floating, FLOATING_ROOM, Notice, SearchField, Txt } from '../ui/kit';

type Period = Span | 'late';
export default function Reminders() {
  const user = useUser();
  const { data, isPending, error, refetch, isRefetching } = useApi(agenda, '/reminders');
  const today = data?.today ?? '';
  const [period, setPeriod] = useState<Period>('day');
  const [picked, setPicked] = useState<string | null>(null);
  const [type, setType] = useState<ReminderType | 'all'>('all');
  const [officer, setOfficer] = useState('all');
  const [query, setQuery] = useState('');
  const [planning, setPlanning] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const { bottom } = useSafeAreaInsets();
  const active = Number(type !== 'all') + Number(officer !== 'all');
  const [editing, setEditing] = useState<Reminder | null>(null);
  const day = picked ?? today;

  const items = useMemo(() => chosen(data?.items ?? [], { officer, query }), [data, officer, query]);
  const late = items.filter((item) => isLate(item, today));
  const span = period === 'late' || !day ? null : spanOf(period, day);
  const within = span ? items.filter((item) => item.date >= span.from && item.date <= span.to) : late;
  const shown = within.filter((item) => type === 'all' || item.type === type);
  const beyond = shown.filter((item) => item.limit && !item.done);
  const todays = data?.items.filter((item) => item.date === today) ?? [];
  return (
    <View style={css.grow}>
      <PagedList
        room={FLOATING_ROOM}
        items={byDay(shown, (item) => item.date)}
        pending={isPending}
        error={data ? null : error}
        refreshing={isRefetching}
        onRefresh={() => void refetch()}
        empty={
          query
            ? { title: 'Aucun résultat', text: 'Aucune relance de cette période ne correspond à la recherche.' }
            : { title: period === 'late' ? 'Aucune relance en retard' : 'Aucune relance prévue sur cette période' }
        }
        row={({ day: date, item }) =>
          item ? (
            <ReminderCard item={item} today={today} onEdit={setEditing} />
          ) : (
            <Txt kind="heading" style={{ paddingTop: 6 }}>
              {longDay(date)}
            </Txt>
          )
        }
        header={
          <View style={{ paddingVertical: 12, gap: 12 }}>
            <View style={{ paddingHorizontal: 16, gap: 12 }}>
              {data && (
                <Txt kind="small">
                  Aujourd’hui, à faire : {todays.filter((item) => !item.done && !item.automatic).length}, envois automatiques :{' '}
                  {todays.filter((item) => item.automatic).length}, faites : {todays.filter((item) => item.done).length}
                </Txt>
              )}
              {/* The search and what narrows the list on one row: the first reminder is on the screen when the page opens. */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={css.grow}>
                  <SearchField value={query} onChange={setQuery} placeholder="Débiteur, créancier, objet…" />
                </View>
                <Button
                  compact
                  look="secondary"
                  label={active ? `Filtres · ${active}` : 'Filtres'}
                  spoken={active ? `Filtres, ${active} en cours` : undefined}
                  style={{ flexGrow: 0 }}
                  onPress={() => setFiltering(true)}
                />
              </View>
            </View>
            <Chips<Period>
              label="Période"
              value={period}
              onChange={setPeriod}
              choices={[
                { value: 'late', label: 'En retard', count: late.length },
                { value: 'day', label: 'Jour' },
                { value: 'week', label: 'Semaine' },
                { value: 'month', label: 'Mois' },
              ]}
            />
            {period !== 'late' && !!day && <PeriodBar span={period} day={day} today={today} onChange={setPicked} />}
            <View style={{ paddingHorizontal: 16, gap: 12 }}>
              {(directs(user.role) || handlesAsManager(user)) && <UncertainSendings />}
              {beyond.length > 0 && (
                <Notice
                  tone="warning"
                  title={`${beyond.length} relance${beyond.length > 1 ? 's' : ''} hors des limites de contact`}
                  text={[...beyond.slice(0, 5).map((item) => `${companyName(item.debtor)} : ${item.limit}`), ...(beyond.length > 5 ? ['…'] : [])].join(' · ')}
                />
              )}
            </View>
          </View>
        }
      />
      <Floating label="Planifier une relance" disabled={!data} bottom={bottom} onPress={() => setPlanning(true)} />
      {filtering && (
        <Sheet title="Filtrer les relances" onClose={() => setFiltering(false)} foot={<Button label="Voir les relances" onPress={() => setFiltering(false)} />}>
          <Select
            label="Type de relance"
            value={type}
            onChange={setType}
            options={[
              { value: 'all', label: 'Tous les types', hint: `${within.length} sur la période` },
              ...reminderType.options.map((value) => ({
                value,
                label: REMINDER_LABELS[value],
                hint: `${within.filter((item) => item.type === value).length} sur la période`,
              })),
            ]}
          />
          <OfficerFilter value={officer} onChange={setOfficer} />
          {active > 0 && (
            <Button
              look="link"
              label="Effacer les filtres"
              onPress={() => {
                setType('all');
                setOfficer('all');
              }}
            />
          )}
        </Sheet>
      )}
      {planning && (
        <PlanReminder
          date={day}
          today={today}
          onClose={(date) => {
            setPlanning(false);
            if (!date) return;
            setPicked(date);
            if (period === 'late') setPeriod('day');
          }}
        />
      )}
      {editing && <EditReminder item={editing} today={today} onClose={() => setEditing(null)} />}
    </View>
  );
}
