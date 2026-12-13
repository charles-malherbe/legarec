import {
  companyName,
  formatCents,
  fullName,
  formatDate,
  monthText,
  PLAN_STATE_LABELS,
  planApprovals,
  planDates,
  todayInParis,
  plansData,
  planSignatureProof,
  planSimulation,
  splitPlan,
  type PaymentPlan,
  type PlanSimulation,
  type SendingOutcome,
} from '@legarec/contracts';
import {
  Alerte,
  Badge,
  Bouton,
  Carte,
  Champ,
  EtatListe,
  PageHeader,
  Pagination,
  Progression,
  Tableau,
  TexteIdentifiants,
  Toolbar,
  useConfirm,
  useToast,
  type Tone,
} from '@legarec/ui';
import css from './Plans.module.css';
import { lazy, Suspense, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { z } from 'zod';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi, useChange } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import { counted, eachOf, namesOf } from '../../shared/groupAction';
import { pageOf } from '../../shared/paging';
import { listState, matches } from '../../shared/listState';
import { refusalOf } from '../cases/ReminderForm';
import { withSkipped } from '../documents/ComposePage';

// FullCalendar is only loaded when the calendar view is opened.
const PlansCalendar = lazy(() => import('./PlansCalendar').then((module) => ({ default: module.PlansCalendar })));
const VIEWS = [
  ['list', 'Liste'],
  ['calendar', 'Calendrier'],
] as const;

/** A private person by « Marie DUBREUIL », a company by its name, never all in capitals. */
const debtorName = (item: Pick<PaymentPlan, 'debtor' | 'identifier'>) => (item.identifier === 'Particulier' ? fullName(item.debtor) : companyName(item.debtor));

type Data = z.infer<typeof plansData>;
const TONE: Record<PaymentPlan['state'], Tone> = { ON_TRACK: 'success', DEFAULT: 'danger', WAITING_CREDITOR: 'info', WAITING_DEBTOR: 'info' };
const METHOD = { CHEQUE: 'Chèque', TRANSFER: 'Virement' } as const;
const FILTERS = [
  ['all', 'Tous', () => true],
  ['ok', 'À jour', (plan: PaymentPlan) => plan.state === 'ON_TRACK'],
  // In default from the first installment missed (question 145): « Retard / défaut » of the mockup becomes « En défaut ».
  ['late', 'En défaut', (plan: PaymentPlan) => plan.state === 'DEFAULT'],
  ['wait', 'À valider', (plan: PaymentPlan) => plan.state === 'WAITING_CREDITOR'],
] as const;
const paid = (plan: PaymentPlan) => plan.installments.filter((item) => item.state === 'PAID').length;
const missed = (plan: PaymentPlan) => plan.installments.filter((item) => item.state === 'MISSED').length;
const next = (plan: PaymentPlan) => plan.installments.find((item) => item.state === 'UPCOMING');

export function PlansPage() {
  const scope = useCreditorScope();
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const { data, isPending, error, refetch } = useApi(plansData, '/payment-plans');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [method, setMethod] = useState('all');
  const [view, setView] = useState<(typeof VIEWS)[number][0]>('list');
  const [selected, setSelected] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  /** Why the API refused the reminder of a plan (409): said under the buttons of that plan, until the next sending. */
  const [refusal, setRefusal] = useState<{ id: string; text: string } | null>(null);
  /** Group actions on the list: the Director's alone (06/12/2026). */
  const groups = useCurrentUser().role === 'DIRECTOR';
  const detail = useRef<HTMLElement>(null);
  // Under the table when the page is narrow: the detail of the plan picked is brought into view.
  const pick = (id: string) => {
    setSelected(id);
    const box = detail.current?.getBoundingClientRect();
    if (box && box.top > window.innerHeight) detail.current?.scrollIntoView({ block: 'start' });
  };
  const [params, setParams] = useSearchParams();
  const [simulate, setSimulate] = useState<string | null>(params.get('dossier'));
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const scoped = (data?.plans ?? []).filter((plan) => scope.id === 'all' || plan.creditorId === scope.id);
  const test = FILTERS.find(([id]) => id === filter)?.[2] ?? (() => true);
  const rows = scoped.filter(
    (plan) => test(plan) && (method === 'all' || plan.method === method) && matches(query, plan.debtor, plan.identifier, plan.creditor, plan.id),
  );
  const current = data?.plans.find((plan) => plan.id === selected) ?? rows[0];
  const pending = data?.requests.filter((item) => !item.decision).length ?? 0;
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
  /** A plan whose next installment may be recalled: acted on, with one to come, not waiting for an answer. */
  const remindable = (plan: PaymentPlan) => plan.canAct && Boolean(next(plan)) && plan.state !== 'WAITING_DEBTOR' && plan.state !== 'WAITING_CREDITOR';
  const picked = scoped.filter((plan) => chosen.includes(plan.id) && remindable(plan));
  /** A sending: always confirmed, whatever the number (06/12/2026). */
  const remindMany = () =>
    confirm({
      title: `Envoyer un rappel à ${counted(picked.length, 'débiteur')} ?`,
      body: 'Chaque débiteur reçoit par e-mail le rappel de sa prochaine échéance, à l’adresse principale du dossier, avec le lien de l’espace débiteur.',
      confirmLabel: 'Envoyer les rappels',
      details: [
        { k: 'Débiteurs', v: namesOf(picked.map(debtorName)) },
        { k: 'Échéances rappelées', v: formatCents(picked.reduce((sum, plan) => sum + (next(plan)?.amount ?? 0), 0)) },
      ],
      onConfirm: async () => {
        setRefusal(null);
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
  const remind = (plan: PaymentPlan, due: NonNullable<ReturnType<typeof next>>) =>
    confirm({
      title: `Envoyer un rappel à ${debtorName(plan)} ?`,
      body: 'Un e-mail rappelle la prochaine échéance à l’adresse principale du dossier, avec le lien de l’espace débiteur.',
      confirmLabel: 'Envoyer le rappel',
      details: [
        { k: 'Débiteur', v: debtorName(plan) },
        { k: 'Plan', v: companyName(plan.creditor) },
        { k: 'Échéance', v: `${due.number}/${plan.installments.length} · ${formatDate(due.date)} · ${formatCents(due.amount)}` },
      ],
      onConfirm: async () => {
        setRefusal(null);
        try {
          await change(`/payment-plans/${plan.id}/reminder`, { body: { number: due.number, amount: due.amount } });
        } catch (error) {
          // Refused by a rule (409): nothing has left, and the reason stays under the buttons; any other failure, as before.
          const reason = refusalOf(error);
          if (!reason) throw error;
          setRefusal({ id: plan.id, text: reason.text });
          return;
        }
        toast({ message: `Rappel de l’échéance envoyé à ${debtorName(plan)} par e-mail.` });
      },
    });
  const s = data?.stats;
  return (
    <>
      <PageHeader
        title="Échéanciers"
        loading={isPending}
        statsLabel="Indicateurs des échéanciers"
        description={
          s ? `${s.active} plans de paiement actifs · ${formatCents(s.remaining, { decimals: 'never' })} restant à percevoir · tous créanciers` : ' '
        }
        stats={[
          // The API counts the installments of the next calendar month, and the share of those already due that were paid.
          {
            label: `À percevoir en ${monthText(todayInParis(), 1, { year: false })}`,
            value: s ? formatCents(s.nextMonth, { decimals: 'never' }) : '',
            sub: s ? `${s.nextMonthCount} ${s.nextMonthCount > 1 ? 'échéances' : 'échéance'}` : ' ',
          },
          { label: 'Échéances honorées', value: s ? `${s.honored} %` : '', sub: 'sur les échéances échues' },
          { label: 'Plans en défaut', value: String(s?.defaults ?? ''), sub: 'Dès 1 échéance impayée', tone: 'danger' },
          { label: 'À valider', value: String(pending), sub: 'par un responsable', tone: 'warning' },
        ]}
        actions={[
          { label: 'Voir dans l’agenda', href: '/relances' },
          ...(data?.simulation
            ? [
                {
                  label: simulate ? 'Fermer le simulateur' : '+ Nouvel échéancier',
                  primary: !simulate,
                  kbd: 'N',
                  expanded: !!simulate,
                  onPress: () => setSimulate(simulate ? null : (data?.simulation?.caseId ?? null)),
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
        tabs={FILTERS.map(([id, label, check]) => ({ label, count: scoped.filter(check).length, selected: id === filter, pick: () => setFilter(id) }))}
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
            onChange: setMethod,
          },
        ]}
        views={VIEWS.map(([id, label]) => ({ label, selected: view === id, pick: () => setView(id) }))}
      />
      {data && data.requests.length > 0 && (
        <Carte
          title="Demandes à valider"
          description={`Échéanciers au-delà de ${data.thresholdMonths} mois ou demandés par le débiteur depuis son espace`}
          badge={`${pending} en attente`}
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
                {request.decision ? (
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
                          <span className={`${layout.hint} ${css.count}`}>
                            {paid(row)} / {row.installments.length}
                          </span>
                        </span>
                      ),
                    },
                    {
                      key: 'next',
                      label: 'Prochaine échéance',
                      value: (row) =>
                        row.state === 'DEFAULT'
                          ? { text: '—', sub: `${missed(row)} impayées` }
                          : {
                              text: next(row) ? formatDate(next(row)!.date) : '—',
                              sub: next(row) ? formatCents(next(row)!.amount, { decimals: 'never' }) : undefined,
                            },
                    },
                    { key: 'method', label: 'Mode', value: (row) => METHOD[row.method] },
                    { key: 'state', label: 'État', render: (row) => <Badge label={PLAN_STATE_LABELS[row.state]} tone={TONE[row.state]} /> },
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
            <Carte
              title={debtorName(current)}
              description={`${companyName(current.creditor)} · ${formatCents(current.total)} en ${current.installments.length} mensualités`}
            >
              <div className={layout.stack}>
                <ol className={layout.list}>
                  {current.installments.map((item) => (
                    <li key={item.number} style={{ padding: 'var(--sp-2) 0' }}>
                      <span aria-hidden className={layout.step} data-state={item.state === 'PAID' ? 'DONE' : undefined}>
                        {item.number}
                      </span>
                      <span className={layout.grow}>{formatDate(item.date)}</span>
                      <strong className={layout.num}>{formatCents(item.amount)}</strong>
                      <span className={item.state === 'PAID' ? layout.success : item.state === 'MISSED' ? layout.danger : layout.hint}>
                        {{ PAID: 'Payée', MISSED: 'Impayée', UPCOMING: 'À venir' }[item.state]}
                      </span>
                    </li>
                  ))}
                </ol>
                {current.signature && <SignatureLine key={current.id} planId={current.id} signature={current.signature} />}
                {current.canAct && (
                  <div className={layout.inline}>
                    <Bouton variant="secondary" label="Modifier le plan" onPress={() => setSimulate(current.caseId)} />
                    <Bouton
                      variant="secondary"
                      label="Envoyer un rappel"
                      disabled={!next(current) || current.state === 'WAITING_DEBTOR' || current.state === 'WAITING_CREDITOR'}
                      title={next(current) ? undefined : 'Aucune échéance à venir'}
                      onPress={() => {
                        const due = next(current);
                        if (due) remind(current, due);
                      }}
                    />
                  </div>
                )}
                {refusal?.id === current.id && <Alerte tone="danger" compact text={`Le rappel n’est pas parti : ${refusal.text}.`} />}
              </div>
            </Carte>
          )}
          {simulate && data && (
            <CaseSimulator
              key={simulate}
              caseId={simulate}
              threshold={data.thresholdMonths}
              onDone={() => {
                setSimulate(null);
                setParams({}, { replace: true });
              }}
            />
          )}
        </aside>
      </div>
    </>
  );
}

/** Always simulates the case it was opened for, with the balance given by the API. */
/** « 28/09/2026 à 10:42:17 », at Paris. */
const signedText = (iso: string) =>
  `${formatDate(iso.slice(0, 10))} à ${new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Europe/Paris' }).format(new Date(iso))}`;

/**
 * Signed by its debtor (question 449): who, when, by which code; « Vérifier la signature » asks the API to compute again
 * the seal of the facts kept and the fingerprint of the PDF read.
 */
function SignatureLine({ planId, signature }: { planId: string; signature: NonNullable<PaymentPlan['signature']> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={layout.stack}>
      <p className={layout.hint}>
        Signé le {signedText(signature.signedAt)} par {signature.signer} · code par {signature.channel === 'SMS' ? 'SMS' : 'e-mail'}
      </p>
      {open ? (
        <SignatureProof planId={planId} />
      ) : (
        <div className={layout.inline}>
          <Bouton variant="secondary" size="sm" label="Vérifier la signature" onPress={() => setOpen(true)} />
        </div>
      )}
    </div>
  );
}

function SignatureProof({ planId }: { planId: string }) {
  const { data, error, isPending } = useApi(planSignatureProof, `/payment-plans/${encodeURIComponent(planId)}/signature`);
  if (isPending) return <p role="status">Vérification en cours…</p>;
  if (error || !data) return <Alerte tone="danger" compact text="La preuve de signature n’a pas pu être lue. Réessayez dans quelques instants." />;
  const valid = data.sealValid && data.documentValid;
  return (
    <div className={layout.stack}>
      <Alerte
        tone={valid ? 'success' : 'danger'}
        compact
        text={
          valid
            ? 'Signature vérifiée : le sceau correspond aux informations conservées et le PDF signé est intact.'
            : `Signature à contrôler : ${data.sealValid ? '' : 'le sceau ne correspond plus aux informations conservées. '}${data.documentValid ? '' : 'Le PDF lu ne correspond plus à son empreinte.'}`.trim()
        }
      />
      <dl className={layout.list}>
        {[
          ['Signataire', data.signer],
          ['Date et heure', signedText(data.signedAt)],
          ['Code reçu', `${data.channel === 'SMS' ? 'Par SMS' : 'Par e-mail'} au ${data.destination}`],
          ['Adresse IP', data.ip ?? 'Non relevée'],
          ['Navigateur', data.userAgent || 'Non relevé'],
          ['Engagement coché', `« ${data.consentText} » (version du ${formatDate(data.consentVersion)})`],
          ['Empreinte du PDF lu', data.documentSha256],
          ['Sceau', data.seal],
        ].map(([label, value]) => (
          <div key={label} style={{ padding: 'var(--sp-1) 0' }}>
            <dt className={layout.hint}>{label}</dt>
            <dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function CaseSimulator({ caseId, threshold, onDone }: { caseId: string; threshold: number; onDone: () => void }) {
  const { data, error, refetch } = useApi(planSimulation, `/payment-plans/simulation/${encodeURIComponent(caseId)}`);
  if (!data)
    return (
      <Carte title="Simuler un échéancier">
        {error ? (
          <EtatListe
            kind="error"
            compact
            title="Simulation impossible"
            text="Ce dossier n’est pas accessible ou n’est pas le vôtre."
            onAction={() => void refetch()}
          />
        ) : (
          <EtatListe kind="loading" compact />
        )}
      </Carte>
    );
  return <Simulator simulation={data} threshold={threshold} onDone={onDone} />;
}

function Simulator({ simulation, threshold, onDone }: { simulation: PlanSimulation; threshold: number; onDone: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [months, setMonths] = useState(4);
  const [method, setMethod] = useState<'TRANSFER' | 'CHEQUE'>('TRANSFER');
  const amounts = splitPlan(simulation.balance, months);
  const approvals = planApprovals(months, threshold, simulation.ownedByDirector);
  const last = `${planDates(months, todayInParis()).at(-1) ?? ''}T00:00:00Z`;
  const needs = approvals.length > 0;
  const submit = () =>
    confirm({
      title: needs ? `Demander l’accord de ${companyName(simulation.creditor)} ?` : `Proposer cet échéancier à ${companyName(simulation.debtor)} ?`,
      body: needs
        ? `Le plan dépasse ${threshold} mois : ${approvals.includes('COLLECTION_MANAGER') ? 'il part en validation chez le Responsable du recouvrement, puis' : 'il part'} chez le créancier, puis chez le débiteur.`
        : 'Le débiteur reçoit le plan par e-mail avec un lien pour le signer dans son espace.',
      confirmLabel: needs ? 'Envoyer la demande' : 'Envoyer au débiteur',
      details: [
        { k: 'Débiteur', v: companyName(simulation.debtor) },
        { k: 'Créancier', v: companyName(simulation.creditor) },
        { k: 'Montant', v: formatCents(simulation.balance) },
        { k: 'Mensualités', v: `${months} × ${formatCents(amounts[0] ?? 0)}` },
        { k: 'Mode de paiement', v: METHOD[method] },
      ],
      onConfirm: async () => {
        await change('/payment-plans', { body: { caseId: simulation.caseId, months, method, expected: simulation.balance } });
        toast({
          message: needs
            ? `Demande d’accord envoyée à ${companyName(simulation.creditor)}.`
            : `Échéancier proposé à ${companyName(simulation.debtor)}, en attente de signature.`,
        });
        onDone();
      },
    });
  return (
    <Carte title="Simuler un échéancier">
      <div className={layout.stack}>
        <div className={layout.text}>
          <span className={layout.muted}>
            {companyName(simulation.debtor)} · {companyName(simulation.creditor)} · solde à étaler
          </span>
          <strong className={layout.num}>{formatCents(simulation.balance)}</strong>
        </div>
        <div className={layout.text}>
          <span className={layout.muted} id="nb-mensualites">
            Nombre de mensualités
          </span>
          <div className={layout.inline} role="group" aria-labelledby="nb-mensualites">
            <Bouton
              variant="secondary"
              size="lg"
              icon="minus"
              iconOnly
              label="Une mensualité de moins"
              disabled={months <= 2}
              onPress={() => setMonths(months - 1)}
            />
            <strong aria-live="polite">{months}</strong>
            <Bouton
              variant="secondary"
              size="lg"
              icon="plus"
              iconOnly
              label="Une mensualité de plus"
              disabled={months >= 24}
              onPress={() => setMonths(months + 1)}
            />
          </div>
        </div>
        <dl className={layout.facts}>
          <div>
            <dt>Mensualité</dt>
            <dd>{formatCents(amounts[0] ?? 0)}</dd>
          </div>
          <div>
            <dt>Dernière échéance</dt>
            <dd>{formatDate(last)}</dd>
          </div>
        </dl>
        {needs && (
          <Alerte
            tone="warning"
            compact
            text={`Plus de ${threshold} mois : la convention de ${companyName(simulation.creditor)} exige son accord. Une demande lui sera envoyée${approvals.includes('COLLECTION_MANAGER') ? ' après validation du Responsable du recouvrement' : ''}.`}
          />
        )}
        <Champ
          label="Mode de paiement"
          type="select"
          value={method}
          options={[
            { value: 'TRANSFER', label: 'Virement' },
            { value: 'CHEQUE', label: 'Chèque' },
          ]}
          onChange={(value) => setMethod(value as 'TRANSFER' | 'CHEQUE')}
        />
        <Bouton size="lg" full label={needs ? 'Demander l’accord du créancier' : 'Proposer au débiteur'} onPress={submit} />
      </div>
    </Carte>
  );
}
