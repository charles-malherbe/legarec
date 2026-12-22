import {
  companyName,
  formatCents,
  formatDate,
  monthText,
  ENDED_PLAN_STATES,
  filterPlans,
  PLAN_DUE_FILTERS,
  PLAN_STATE_LABELS,
  PLAN_TABS,
  todayInParis,
  plansData,
  type PaymentPlan,
  type PlanDueFilter,
  type PlanTab,
  type SendingOutcome,
  directs,
} from '@legarec/contracts';
import {
  Badge,
  Bouton,
  Carte,
  EtatListe,
  PageHeader,
  Pagination,
  Progression,
  Tableau,
  TexteIdentifiants,
  Toolbar,
  useConfirm,
  useToast,
  lazyPart,
} from '@legarec/ui';
import css from './Plans.module.css';
import { Suspense, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { z } from 'zod';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi, useChange } from '../../app/data';
import { useExport } from '../../app/exportFile';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import { counted, eachOf, namesOf } from '../../shared/groupAction';
import { pageOf } from '../../shared/paging';
import { listState } from '../../shared/listState';
import { refusalOf } from '../cases/ReminderForm';
import { withSkipped } from '../documents/ComposePage';
import { debtorName, METHOD, missed, next, paid, paidAmount, PLAN_TONE, remindable, useDiscardPlan } from './PlanCard';
import { PlanDialog } from './PlanDialog';
import { PlanCard } from './PlanCard';

// FullCalendar is only loaded when the calendar view is opened.
const PlansCalendar = lazyPart(() => import('./PlansCalendar'), 'PlansCalendar', { ask: true });
const VIEWS = [
  ['list', 'Liste'],
  ['calendar', 'Calendrier'],
] as const;

type Data = z.infer<typeof plansData>;
/** The tabs in the address (`?onglet=`), so that a link (a notification) opens one. */
const TAB_SLUGS: Record<PlanTab, string> = { all: 'tous', ok: 'a-jour', late: 'en-defaut', wait: 'a-valider', signature: 'signature', ended: 'clos' };
const tabOf = (slug: string | null): PlanTab => (Object.entries(TAB_SLUGS).find(([, value]) => value === slug)?.[0] as PlanTab | undefined) ?? 'all';

export function PlansPage() {
  const scope = useCreditorScope();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const discard = useDiscardPlan();
  const { data, isPending, error, refetch } = useApi(plansData, '/payment-plans');
  const { exporting, exportFile } = useExport();
  const [query, setQuery] = useState('');
  const [method, setMethod] = useState<'all' | 'TRANSFER' | 'CHEQUE'>('all');
  /** Filters « Gestionnaire » and « Échéance » (17/12/2026). */
  const [officer, setOfficer] = useState('all');
  const [due, setDue] = useState<PlanDueFilter>('all');
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('list');
  const [selected, setSelected] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  /** Why the API refused the reminder of a plan (409): said under that plan, until its next sending. */
  const [refusals, setRefusals] = useState<Record<string, string | null>>({});
  /** Group actions on the list: the Director's alone (06/12/2026). */
  const role = useCurrentUser().role;
  const groups = directs(role);
  const detail = useRef<HTMLElement>(null);
  // Under the table when the page is narrow: the detail of the plan picked is brought into view.
  const pick = (id: string) => {
    setSelected(id);
    const box = detail.current?.getBoundingClientRect();
    if (box && box.top > window.innerHeight) detail.current?.scrollIntoView({ block: 'start' });
  };
  const [params, setParams] = useSearchParams();
  const filter = tabOf(params.get('onglet'));
  const setFilter = (tab: PlanTab) =>
    setParams(
      (before) => {
        const after = new URLSearchParams(before);
        if (tab === 'all') after.delete('onglet');
        else after.set('onglet', TAB_SLUGS[tab]);
        return after;
      },
      { replace: true },
    );
  const [simulate, setSimulate] = useState<string | null>(params.get('dossier'));
  /** « Modifier le plan » of a plan still open: the simulator writes a new version that replaces it (17/12/2026). */
  const [revising, setRevising] = useState<PaymentPlan | null>(null);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const today = todayInParis();
  const filters = { tab: filter, method, officer, due, creditor: scope.id, query };
  const scoped = (data?.plans ?? []).filter((plan) => scope.id === 'all' || plan.creditorId === scope.id);
  const rows = filterPlans(data?.plans ?? [], filters, today);
  const current = data?.plans.find((plan) => plan.id === selected) ?? rows[0];
  /** « À valider »: the plans beyond the months of the mandate, for the Responsable; the debtors' requests apart. */
  const pending = data?.requests.filter((item) => item.kind === 'MANAGER' && !item.decision).length ?? 0;
  const waiting = data?.requests.filter((item) => !item.decision).length ?? 0;
  /** The officers of the plans read, for the filter « Gestionnaire »: an officer reads only theirs. */
  const officers = [
    ...new Map((data?.plans ?? []).flatMap((plan) => (plan.officerId && plan.officer ? [[plan.officerId, plan.officer] as const] : []))).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
  const exportParams = new URLSearchParams({ tab: filter, method, officer, due, creditor: scope.id });
  const openSimulator = (caseId: string | null, plan: PaymentPlan | null = null) => {
    setRevising(plan);
    setSimulate(caseId);
  };
  const paged = pageOf(rows, page, size);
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
  const decide = (request: Data['requests'][number], decision: 'APPROVED' | 'REFUSED') => {
    const ok = decision === 'APPROVED';
    confirm({
      tone: ok ? 'primary' : 'danger',
      title: `${ok ? 'Valider' : 'Refuser'} l’échéancier de ${companyName(request.debtor)} ?`,
      body: ok
        ? 'Le plan est proposé au débiteur, qui le signe dans son espace de paiement (« Signer l’échéancier ») avec un code reçu par SMS ou par e-mail ; les relances automatiques sont suspendues tant qu’il est respecté.'
        : 'Le gestionnaire est prévenu et les relances reprennent selon le scénario du créancier.',
      confirmLabel: ok ? 'Valider l’échéancier' : 'Refuser la demande',
      reasonLabel: ok ? undefined : 'Motif du refus',
      reasonPlaceholder: 'Ex. : capacité de remboursement insuffisante, accord créancier refusé…',
      details: [
        { k: 'Débiteur', v: companyName(request.debtor) },
        { k: 'Créancier', v: companyName(request.creditor) },
        { k: 'Plan', v: request.plan },
        { k: 'Origine', v: request.origin },
      ],
      onConfirm: async (reason) => {
        await change(`/payment-plans/requests/${request.id}`, { method: 'PUT', body: { decision, reason, version: request.version } });
        toast({
          message: ok
            ? `Échéancier de ${companyName(request.debtor)} validé et proposé au débiteur.`
            : `Demande de ${companyName(request.debtor)} refusée, le gestionnaire est prévenu.`,
        });
      },
    });
  };
  /** Question 221: by e-mail only, for the next installment, as it was shown; the API refuses one that has changed. */
  const picked = scoped.filter((plan) => chosen.includes(plan.id) && remindable(plan));
  /** A sending: always confirmed, whatever the number (06/12/2026). */
  const remindMany = () =>
    confirm({
      title: `Envoyer un rappel à ${counted(picked.length, 'débiteur')} ?`,
      body: 'Chaque débiteur reçoit par e-mail le rappel de sa prochaine échéance, à l’adresse principale du dossier, avec le lien de l’espace paiement.',
      confirmLabel: 'Envoyer les rappels',
      details: [
        { k: 'Débiteurs', v: namesOf(picked.map(debtorName)) },
        { k: 'Échéances rappelées', v: formatCents(picked.reduce((sum, plan) => sum + (next(plan)?.amount ?? 0), 0)) },
      ],
      onConfirm: async () => {
        // Refused by a rule (409): not a failure, its reason is said as for the grouped reminders of Débiteurs.
        const skipped: SendingOutcome['skipped'] = [];
        const { done, failed } = await eachOf(picked, async (plan) => {
          const due = next(plan)!;
          try {
            await change(`/payment-plans/${plan.id}/reminder`, { body: { number: due.number, amount: due.amount } });
          } catch (error) {
            const reason = refusalOf(error);
            if (reason) skipped.push({ id: plan.id, reason: reason.code });
            throw error;
          }
        });
        // Refused or failed, a plan stays selected.
        setChosen(failed.map((plan) => plan.id));
        // Any other failure is told as before; the refusals follow, counted by reason (« 2 non envoyés : … »).
        const broken = failed.length - skipped.length;
        toast({
          message: withSkipped(
            { queued: done.length, skipped },
            broken
              ? `${counted(done.length, 'rappel')} envoyé${done.length > 1 ? 's' : ''} ; ${counted(broken, 'rappel')} n’${broken > 1 ? 'ont' : 'a'} pas pu partir, ${broken > 1 ? 'ils restent sélectionnés' : 'il reste sélectionné'}.`
              : done.length
                ? `${counted(done.length, 'rappel')} d’échéance envoyé${done.length > 1 ? 's' : ''} par e-mail.`
                : 'Aucun rappel n’est parti.',
          ),
          tone: broken || !done.length ? 'danger' : undefined,
        });
      },
    });
  const s = data?.stats;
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
            label: `À percevoir en ${monthText(todayInParis(), 1, { year: false })}`,
            value: s ? formatCents(s.nextMonth, { decimals: 'never' }) : '',
            sub: s ? `${s.nextMonthCount} ${s.nextMonthCount > 1 ? 'échéances' : 'échéance'}` : ' ',
          },
          { label: 'Échéances honorées', value: s ? `${s.honored} %` : '', sub: 'sur les échéances échues' },
          {
            label: 'Plans en défaut',
            value: String(s?.defaults ?? ''),
            sub: data ? `Après ${counted(data.days.tolerance, 'jour')} de tolérance` : ' ',
            tone: 'danger',
          },
          { label: 'À valider', value: String(pending), sub: 'par un responsable', tone: 'warning' },
        ]}
        actions={[
          { label: 'Voir dans l’agenda', href: '/relances' },
          { label: 'Exporter', loading: exporting, onPress: () => void exportFile(`/payment-plans/export?${exportParams}`, { query }) },
          ...(data?.simulation
            ? [
                {
                  label: simulate ? 'Fermer le simulateur' : 'Nouvel échéancier',
                  primary: !simulate,
                  kbd: 'N',
                  expanded: !!simulate,
                  onPress: () => openSimulator(simulate ? null : (data?.simulation?.caseId ?? null)),
                },
              ]
            : []),
        ]}
      />
      <Toolbar
        label="Filtrer les échéanciers"
        tabsLabel="État des plans"
        placeholder="Débiteur, SIRET, n° de plan…"
        query={query}
        onQuery={setQuery}
        tabs={PLAN_TABS.map(([id, label]) => ({
          label,
          count: filterPlans(data?.plans ?? [], { ...filters, query: '', method: 'all', officer: 'all', due: 'all' }, today, id).length,
          selected: id === filter,
          pick: () => setFilter(id),
        }))}
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : (scoped[0]?.creditor ?? 'Créancier'),
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
        filters={[
          {
            label: 'Mode de paiement',
            value: method,
            options: [
              { value: 'all', label: 'Tous les modes' },
              { value: 'TRANSFER', label: 'Virement' },
              { value: 'CHEQUE', label: 'Chèque' },
            ],
            onChange: (value) => setMethod(value as typeof method),
          },
          ...(role !== 'CLAIMS_OFFICER'
            ? [
                {
                  label: 'Gestionnaire',
                  value: officer,
                  options: [
                    { value: 'all', label: 'Tous les gestionnaires' },
                    ...officers.map(([id, name]) => ({ value: id, label: name })),
                    { value: 'none', label: 'Sans gestionnaire' },
                  ],
                  onChange: setOfficer,
                },
              ]
            : []),
          {
            label: 'Échéance',
            value: due,
            options: PLAN_DUE_FILTERS.map(([value, label]) => ({ value, label })),
            onChange: (value: string) => setDue(value as PlanDueFilter),
          },
        ]}
        views={VIEWS.map(([id, label]) => ({ label, selected: view === id, pick: () => setView(id) }))}
      />
      {data && data.requests.length > 0 && (
        <Carte
          title="Demandes à valider"
          description="Échéanciers au-delà de la durée « Échéancier sans accord » du mandat, ou demandés par le débiteur depuis son espace"
          badge={`${waiting} en attente`}
          badgeTone="warning"
          padding="none"
        >
          <ul className={layout.list}>
            {data.requests.map((request) => (
              <li key={request.id} style={{ flexWrap: 'wrap' }}>
                <span className={`${layout.text} ${layout.grow}`}>
                  <span>
                    <strong>{companyName(request.debtor)}</strong> <span className={layout.muted}>· {companyName(request.creditor)}</span>
                  </span>
                  <span>{request.plan}</span>
                  <span className={layout.hint}>{request.origin}</span>
                </span>
                <Badge label={request.flag} tone={request.tone} />
                {request.kind === 'DEBTOR' ? (
                  request.canAct ? (
                    <Bouton
                      size="sm"
                      label="Proposer un échéancier"
                      ariaLabel={`Proposer un échéancier à ${companyName(request.debtor)}`}
                      onPress={() => openSimulator(request.caseId)}
                    />
                  ) : (
                    <span className={layout.muted}>En attente du gestionnaire</span>
                  )
                ) : request.decision ? (
                  <span role="status" className={request.decision === 'APPROVED' ? layout.success : layout.danger}>
                    {request.decision === 'APPROVED' ? 'Validé · plan proposé au débiteur' : 'Refusé · le gestionnaire est prévenu'}
                  </span>
                ) : data.canValidate ? (
                  <span className={layout.inline}>
                    <Bouton
                      variant="secondary"
                      size="sm"
                      label="Refuser"
                      ariaLabel={`Refuser l’échéancier de ${companyName(request.debtor)}`}
                      onPress={() => decide(request, 'REFUSED')}
                    />
                    <Bouton
                      size="sm"
                      label="Valider"
                      ariaLabel={`Valider l’échéancier de ${companyName(request.debtor)}`}
                      onPress={() => decide(request, 'APPROVED')}
                    />
                  </span>
                ) : (
                  <span className={layout.muted}>En attente du Responsable</span>
                )}
              </li>
            ))}
          </ul>
        </Carte>
      )}
      <div className={layout.columns}>
        <div className={css.plans}>
          <Carte
            title="Plans de paiement"
            description={`${rows.length} affichés · cliquez sur ${view === 'calendar' ? 'une échéance' : 'une ligne'} pour le détail`}
            padding="none"
          >
            {view === 'calendar' && !state ? (
              <Suspense fallback={<EtatListe kind="loading" compact />}>
                <PlansCalendar plans={rows} onPick={pick} />
              </Suspense>
            ) : (
              <>
                <Tableau
                  caption="Plans de paiement"
                  opens="debtor"
                  hideCaption
                  tight
                  narrowCards
                  bordered={false}
                  rows={paged.shown}
                  rowId={(row) => row.id}
                  rowLabel={debtorName}
                  selection={
                    groups && paged.shown.some(remindable)
                      ? { selected: chosen, onChange: (ids) => setChosen(ids.filter((id) => paged.shown.some((row) => row.id === id && remindable(row)))) }
                      : undefined
                  }
                  activeRowId={current?.id}
                  state={state}
                  columns={[
                    {
                      key: 'debtor',
                      label: 'Débiteur',
                      render: (row) => (
                        <button
                          type="button"
                          aria-pressed={row.id === current?.id}
                          onClick={() => pick(row.id)}
                          style={{ border: 0, padding: 0, background: 'none', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}
                          className={layout.text}
                        >
                          <span className={layout.strong}>{debtorName(row)}</span>
                          <span className={layout.hint}>
                            {companyName(row.creditor)} · <TexteIdentifiants text={row.identifier} />
                          </span>
                        </button>
                      ),
                    },
                    {
                      key: 'total',
                      label: 'Montant',
                      align: 'right',
                      sortValue: (row) => row.total,
                      value: (row) => ({ text: formatCents(row.total, { decimals: 'never' }), strong: true }),
                    },
                    {
                      key: 'progress',
                      label: 'Avancement',
                      render: (row) => (
                        <span className={layout.inline} style={{ flexWrap: 'nowrap' }}>
                          <Progression
                            value={(paid(row) / row.installments.length) * 100}
                            tone="marine"
                            size="md"
                            label={`Avancement de ${debtorName(row)}`}
                            layout={{ width: 72 }}
                          />
                          <span className={layout.text}>
                            <span className={`${layout.hint} ${css.count}`}>
                              {paid(row)} / {row.installments.length}
                            </span>
                            {/* What is already in, under the count (20/12/2026). */}
                            <span className={`${layout.hint} ${css.count}`}>{formatCents(paidAmount(row), { decimals: 'never' })} payés</span>
                          </span>
                        </span>
                      ),
                    },
                    {
                      key: 'next',
                      label: 'Prochaine échéance',
                      value: (row) =>
                        ENDED_PLAN_STATES.includes(row.state)
                          ? { text: '—', sub: row.endedOn ? `Clos le ${formatDate(row.endedOn)}` : undefined }
                          : row.state === 'DEFAULT'
                            ? { text: '—', sub: `${missed(row)} impayées` }
                            : {
                                text: next(row) ? formatDate(next(row)!.date) : '—',
                                sub: next(row) ? formatCents(next(row)!.amount, { decimals: 'never' }) : undefined,
                              },
                    },
                    { key: 'method', label: 'Mode', value: (row) => METHOD[row.method] },
                    {
                      key: 'state',
                      label: 'État',
                      // The bin of a plan never signed (22/12/2026), beside its state: no column of its own on a narrow screen.
                      render: (row) => (
                        <span className={css.state}>
                          <Badge label={PLAN_STATE_LABELS[row.state]} tone={PLAN_TONE[row.state]} />
                          {row.canDelete && (
                            <Bouton
                              label={`Supprimer l’échéancier de ${debtorName(row)}`}
                              icon="trash"
                              iconOnly
                              variant="ghost"
                              size="sm"
                              onPress={() => discard(row)}
                            />
                          )}
                        </span>
                      ),
                    },
                  ]}
                />
                {!state && s && (
                  <Pagination
                    total={paged.total}
                    page={paged.current}
                    size={size}
                    unit="échéanciers"
                    label="Pagination des échéanciers"
                    onPage={setPage}
                    onSize={setSize}
                  />
                )}
              </>
            )}
          </Carte>
          {picked.length > 0 && (
            <div role="region" aria-label="Actions groupées" data-dark className={layout.bulk}>
              <span>
                {picked.length} sélectionné{picked.length > 1 ? 's' : ''}
              </span>
              <Bouton variant="dark" size="sm" label="Envoyer un rappel" onPress={remindMany} />
              <Bouton variant="dark" size="sm" label="Tout désélectionner" onPress={() => setChosen([])} />
            </div>
          )}
        </div>
        <aside ref={detail} className={layout.aside} aria-label="Détail et simulation">
          {current && (
            <PlanCard
              key={current.id}
              plan={current}
              onRevise={(plan) => openSimulator(plan.caseId, plan)}
              refusal={refusals[current.id]}
              onRefusal={(text) => setRefusals((before) => ({ ...before, [current.id]: text }))}
            />
          )}
        </aside>
        {simulate && data && (
          <PlanDialog
            key={`${simulate}:${revising?.id ?? ''}`}
            caseId={simulate}
            revising={revising}
            onClose={() => {
              setSimulate(null);
              setRevising(null);
              setParams({}, { replace: true });
            }}
            onDone={() => {
              setSimulate(null);
              setRevising(null);
              setParams({}, { replace: true });
            }}
          />
        )}
      </div>
    </>
  );
}
