import { filterPlans, monthText, PLAN_DUE_FILTERS, PLAN_TABS, plansData, todayInParis, type PlanDueFilter, type PlanTab } from '@legarec/contracts';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { PagedList } from '../../features/PagedList';
import { PeriodBar } from '../../features/PeriodBar';
import { InstallmentLine, PlanLine } from '../../features/plans/PlanLines';
import { PlanRequests } from '../../features/plans/PlanRequests';
import { byUrgency, installmentsOf } from '../../features/plans/plans';
import { count, euros } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { byDay, longDay } from '../../lib/days';
import { useUser } from '../../lib/session';
import { Select } from '../../ui/forms';
import { Chips, css, SearchField, Stat, Txt } from '../../ui/kit';

type Method = 'all' | 'TRANSFER' | 'CHEQUE';
const NO_FILTER = { method: 'all', officer: 'all', due: 'all' } as const;

export default function Plans() {
  const { role } = useUser();
  const { data, error, isPending, isRefetching, refetch } = useApi(plansData, '/payment-plans');
  const today = todayInParis();
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const [tab, setTab] = useState<PlanTab>('all');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<{ method: Method; officer: string; due: PlanDueFilter }>(NO_FILTER);
  const [month, setMonth] = useState(today);

  const plans = useMemo(() => data?.plans ?? [], [data]);
  const rows = useMemo(() => filterPlans(plans, { tab, creditor: 'all', ...filters, query }, today).sort(byUrgency), [plans, tab, filters, query, today]);
  const days =
    view === 'calendar'
      ? byDay(
          installmentsOf(rows).filter(({ item }) => item.date.startsWith(month.slice(0, 7))),
          ({ item }) => item.date,
        )
      : [];
  const due = days.filter((row) => row.item).length;
  const officers = [...new Map(plans.flatMap((plan) => (plan.officerId && plan.officer ? [[plan.officerId, plan.officer] as const] : [])))].sort((a, b) =>
    a[1].localeCompare(b[1], 'fr'),
  );
  const stats = data?.stats;
  const header = (
    <View style={{ paddingVertical: 12, gap: 12 }}>
      <View style={{ paddingHorizontal: 16, gap: 12 }}>
        {data && stats && (
          <>
            <Txt kind="small">
              {count(stats.active)} actifs · {euros(stats.remaining)} à percevoir
            </Txt>
            <View style={[css.wrap, { alignItems: 'stretch' }]}>
              <Stat
                label={`À percevoir en ${monthText(today, 1, { year: false })}`}
                value={euros(stats.nextMonth)}
                sub={`Échéances : ${stats.nextMonthCount}`}
              />
              <Stat
                label="Plans en défaut"
                value={count(stats.defaults)}
                sub={`Après ${data.days.tolerance} jour${data.days.tolerance > 1 ? 's' : ''} de tolérance`}
                tone="danger"
              />
              <Stat label="Échéances honorées" value={`${stats.honored} %`} sub="sur les échéances échues" />
            </View>
            <PlanRequests data={data} />
          </>
        )}
        <SearchField value={query} onChange={setQuery} placeholder="Débiteur, SIRET, n° de plan…" />
      </View>
      <Chips<'list' | 'calendar'>
        label="Affichage"
        value={view}
        onChange={setView}
        choices={[
          { value: 'list', label: 'Liste' },
          { value: 'calendar', label: 'Calendrier' },
        ]}
      />
      <Chips<PlanTab>
        label="État des plans"
        value={tab}
        onChange={setTab}
        choices={PLAN_TABS.map(([value, label]) => ({
          value,
          label,
          count: filterPlans(plans, { ...NO_FILTER, tab: value, creditor: 'all', query: '' }, today).length,
        }))}
      />
      <View style={{ paddingHorizontal: 16, gap: 12 }}>
        <Select
          label="Échéance"
          value={filters.due}
          options={PLAN_DUE_FILTERS.map(([value, label]) => ({ value, label }))}
          onChange={(value) => setFilters({ ...filters, due: value })}
        />
        {role !== 'CLAIMS_OFFICER' && (
          <Select
            label="Gestionnaire"
            value={filters.officer}
            options={[
              { value: 'all', label: 'Tous les gestionnaires' },
              ...officers.map(([value, label]) => ({ value, label })),
              { value: 'none', label: 'Sans gestionnaire' },
            ]}
            onChange={(officer) => setFilters({ ...filters, officer })}
          />
        )}
        <Select<Method>
          label="Mode de paiement"
          value={filters.method}
          options={[
            { value: 'all', label: 'Tous les modes' },
            { value: 'TRANSFER', label: 'Virement' },
            { value: 'CHEQUE', label: 'Chèque' },
          ]}
          onChange={(method) => setFilters({ ...filters, method })}
        />
      </View>
      {view === 'calendar' && (
        <>
          <PeriodBar span="month" day={month} today={today} onChange={setMonth} />
          <Txt kind="small" style={css.center}>
            {due} échéance{due > 1 ? 's' : ''} ce mois-ci
          </Txt>
        </>
      )}
    </View>
  );
  const shared = { header, pending: isPending, error: data ? null : error, refreshing: isRefetching, onRefresh: () => void refetch() };
  const nothing = query
    ? { title: 'Aucun résultat', text: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.' }
    : { title: 'Aucun échéancier', text: 'Les plans de paiement créés depuis le simulateur ou proposés par les débiteurs apparaissent ici.' };
  return view === 'list' ? (
    <PagedList key="list" {...shared} items={rows} empty={nothing} row={(plan) => <PlanLine plan={plan} today={today} />} />
  ) : (
    <PagedList
      key="calendar"
      {...shared}
      items={days}
      empty={rows.length ? { title: 'Aucune échéance ce mois-ci' } : nothing}
      row={({ day, item }) => (item ? <InstallmentLine {...item} today={today} /> : <Txt kind="heading">{longDay(day)}</Txt>)}
    />
  );
}
