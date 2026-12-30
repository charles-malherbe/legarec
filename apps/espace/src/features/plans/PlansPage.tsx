import {
  filterPlans,
  formatCents,
  monthText,
  OPEN_PLAN_STATES,
  PLAN_DUE_FILTERS,
  PLAN_TABS,
  plansData,
  todayInParis,
  type PaymentPlan,
  type PlanDueFilter,
  type PlanTab,
} from '@legarec/contracts';
import { AffichageCompact, Carte, EtatListe, lazyPart, PageHeader, Toolbar, VoletDetail } from '@legarec/ui';
import { Suspense, use, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi } from '../../app/data';
import { useExport } from '../../app/exportFile';
import { useCurrentUser } from '../../app/session';
import { counted } from '../../shared/groupAction';
import { listState } from '../../shared/listState';
import { NewPlanDialog } from './NewPlanDialog';
import { PlanCard } from './PlanCard';
import { PlanDialog } from './PlanDialog';
import { PlanRequests } from './PlanRequests';
import { PlansList } from './PlansList';

// FullCalendar is only loaded when the calendar view is opened.
const PlansCalendar = lazyPart(() => import('./PlansCalendar'), 'PlansCalendar', { ask: true });
const VIEWS = [
  ['list', 'Liste'],
  ['calendar', 'Calendrier'],
] as const;

/** The tabs in the address (`?onglet=`), so that a link (a notification) opens one. */
const TAB_SLUGS: Record<PlanTab, string> = { all: 'tous', ok: 'a-jour', late: 'en-defaut', wait: 'a-valider', signature: 'signature', ended: 'clos' };
const tabOf = (slug: string | null): PlanTab => (Object.entries(TAB_SLUGS).find(([, value]) => value === slug)?.[0] as PlanTab | undefined) ?? 'all';
const NO_FILTER = { method: 'all', officer: 'all', due: 'all' } as const;

/**
 * Échéanciers, rewritten on 22/12/2026: what waits for an answer, then the plans, the ones in default first, each opening
 * its detail under its row. The window of the simulator is the one of the debtor (`PlanDialog`).
 */
export function PlansPage() {
  const scope = useCreditorScope();
  const { role } = useCurrentUser();
  const { data, isPending, error, refetch } = useApi(plansData, '/payment-plans');
  const { exporting, exportFile } = useExport();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<{ method: 'all' | 'TRANSFER' | 'CHEQUE'; officer: string; due: PlanDueFilter }>(NO_FILTER);
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('list');
  const [open, setOpen] = useState<string | null>(null);
  /** Why the API refused the reminder of a plan (409): said in its detail, until its next sending. */
  const [refusals, setRefusals] = useState<Record<string, string | null>>({});
  /** The window over the page: a debtor to choose, or the simulator of a case (« Modifier le plan »: with its plan). */
  const [asking, setAsking] = useState<'debtor' | { caseId: string; revising: PaymentPlan | null } | null>(
    params.get('dossier') ? { caseId: params.get('dossier')!, revising: null } : null,
  );
  const compact = use(AffichageCompact);
  const under = useRef<HTMLDivElement>(null);
  const today = todayInParis();
  const tab = tabOf(params.get('onglet'));
  const setParam = (name: string, value: string | null) =>
    setParams(
      (before) => {
        const after = new URLSearchParams(before);
        if (value === null) after.delete(name);
        else after.set(name, value);
        return after;
      },
      { replace: true },
    );
  const close = () => {
    setAsking(null);
    if (params.has('dossier')) setParam('dossier', null);
  };
  const plans = data?.plans ?? [];
  const chosen = { tab, creditor: scope.id, ...filters };
  const rows = filterPlans(plans, { ...chosen, query }, today);
  const current = rows.find((plan) => plan.id === open);
  /** The officers of the plans read, for the filter « Gestionnaire »: an officer reads only theirs. */
  const officers = [...new Map(plans.flatMap((plan) => (plan.officerId && plan.officer ? [[plan.officerId, plan.officer] as const] : [])))].sort((a, b) =>
    a[1].localeCompare(b[1], 'fr'),
  );
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Aucun échéancier',
    emptyText: 'Les plans de paiement créés depuis le simulateur ou proposés par les débiteurs apparaissent ici.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.',
    onRetry: () => void refetch(),
    onClear: () => setQuery(''),
  });
  const revise = (plan: PaymentPlan) => setAsking({ caseId: plan.caseId, revising: plan });
  const refuse = (id: string, text: string | null) => setRefusals((before) => ({ ...before, [id]: text }));
  const s = data?.stats;
  const list = (
    <Carte title={compact ? undefined : 'Plans de paiement'} padding="none">
      {view === 'calendar' && !state ? (
        <Suspense fallback={<EtatListe kind="loading" compact />}>
          <PlansCalendar
            plans={rows}
            onPick={(id) => {
              setOpen(id);
              // Under the calendar, out of sight: brought into view once drawn.
              requestAnimationFrame(() => under.current?.scrollIntoView({ block: 'nearest' }));
            }}
          />
        </Suspense>
      ) : (
        <PlansList plans={rows} state={state} open={open} onOpen={setOpen} onRevise={revise} refusals={refusals} onRefusal={refuse} beside={compact} />
      )}
    </Carte>
  );
  return (
    <>
      <PageHeader
        title="Échéanciers"
        loading={isPending}
        statsLabel="Indicateurs des échéanciers"
        description={s ? `${s.active} actifs · ${formatCents(s.remaining, { decimals: 'never' })} à percevoir` : ' '}
        stats={[
          // The API counts the installments of the next calendar month, and the share of those already due that were paid.
          {
            label: `À percevoir en ${monthText(today, 1, { year: false })}`,
            value: s ? formatCents(s.nextMonth, { decimals: 'never' }) : '',
            sub: s ? counted(s.nextMonthCount, 'échéance') : ' ',
          },
          { label: 'Échéances honorées', value: s ? `${s.honored} %` : '', sub: 'sur les échéances échues' },
          {
            label: 'Plans en défaut',
            value: String(s?.defaults ?? ''),
            sub: data ? `Après ${counted(data.days.tolerance, 'jour')} de tolérance` : ' ',
            tone: 'danger',
          },
          // The plans beyond the months of the mandate, for the Responsable; the debtors' requests apart.
          {
            label: 'À valider',
            value: String(data?.requests.filter((item) => item.kind === 'MANAGER' && !item.decision).length ?? 0),
            sub: 'par un responsable',
            tone: 'warning',
          },
        ]}
        actions={[
          {
            label: 'Exporter',
            icon: 'download',
            iconOnly: true,
            loading: exporting,
            onPress: () => void exportFile(`/payment-plans/export?${new URLSearchParams(chosen)}`, { query }),
          },
          ...(data?.simulation ? [{ label: 'Nouvel échéancier', primary: true, kbd: 'N', onPress: () => setAsking('debtor') }] : []),
        ]}
      />
      {data && <PlanRequests data={data} onPropose={(caseId) => setAsking({ caseId, revising: null })} />}
      <Toolbar
        main
        label="Filtrer les échéanciers"
        tabsLabel="État des plans"
        placeholder="Débiteur, SIRET, n° de plan…"
        query={query}
        onQuery={setQuery}
        tabs={PLAN_TABS.map(([id, label]) => ({
          label,
          count: filterPlans(plans, { ...NO_FILTER, tab: id, creditor: scope.id, query: '' }, today).length,
          selected: id === tab,
          pick: () => setParam('onglet', id === 'all' ? null : TAB_SLUGS[id]),
        }))}
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : (plans.find((plan) => plan.creditorId === scope.id)?.creditor ?? 'Créancier'),
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
        filters={[
          {
            label: 'Échéance',
            value: filters.due,
            options: PLAN_DUE_FILTERS.map(([value, label]) => ({ value, label })),
            onChange: (due) => setFilters({ ...filters, due: due as PlanDueFilter }),
          },
          ...(role !== 'CLAIMS_OFFICER'
            ? [
                {
                  label: 'Gestionnaire',
                  value: filters.officer,
                  options: [
                    { value: 'all', label: 'Tous les gestionnaires' },
                    ...officers.map(([value, label]) => ({ value, label })),
                    { value: 'none', label: 'Sans gestionnaire' },
                  ],
                  onChange: (officer: string) => setFilters({ ...filters, officer }),
                },
              ]
            : []),
          {
            label: 'Mode de paiement',
            value: filters.method,
            options: [
              { value: 'all', label: 'Tous les modes' },
              { value: 'TRANSFER', label: 'Virement' },
              { value: 'CHEQUE', label: 'Chèque' },
            ],
            onChange: (method) => setFilters({ ...filters, method: method as typeof filters.method }),
          },
        ]}
        views={VIEWS.map(([id, label]) => ({ label, selected: view === id, pick: () => setView(id) }))}
      />
      {compact ? (
        <VoletDetail
          label="Détail de l’échéancier"
          shown={open ?? undefined}
          onClose={() => setOpen(null)}
          detail={
            current && (
              <PlanCard
                key={current.id}
                plan={current}
                onRevise={revise}
                refusal={refusals[current.id] ?? null}
                onRefusal={(text) => refuse(current.id, text)}
              />
            )
          }
        >
          {list}
        </VoletDetail>
      ) : (
        list
      )}
      {!compact && view === 'calendar' && current && (
        <div ref={under}>
          <PlanCard key={current.id} plan={current} onRevise={revise} refusal={refusals[current.id] ?? null} onRefusal={(text) => refuse(current.id, text)} />
        </div>
      )}
      {asking === 'debtor' ? (
        <NewPlanDialog
          creditor={scope.id}
          running={plans.filter((plan) => OPEN_PLAN_STATES.includes(plan.state)).map((plan) => plan.caseId)}
          onClose={close}
          onPick={(caseId) => setAsking({ caseId, revising: null })}
        />
      ) : (
        asking && (
          <PlanDialog key={`${asking.caseId}:${asking.revising?.id ?? ''}`} caseId={asking.caseId} revising={asking.revising} onClose={close} onDone={close} />
        )
      )}
    </>
  );
}
