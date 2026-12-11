import {
  BATCH_TEMPLATE_LABELS,
  CASE_EXCHANGE_CHANNEL_LABELS,
  CASE_EXCHANGE_PERIOD_LABELS,
  DELIVERY_LABELS,
  batchTemplate,
  canAccessBilling,
  caseChoices,
  caseList,
  companyName,
  depositsData,
  formatCents,
  fullName,
  monthText,
  personName,
  reminderPreview,
  sendingOutcome,
  skippedText,
  todayInParis,
  type CaseFilter,
  type CaseListItem,
  type ReminderPreview,
} from '@legarec/contracts';
import { Avatar, Badge, Bouton, Champ, PageHeader, Pagination, Tableau, Toolbar, useConfirm, useToast } from '@legarec/ui';
import { useDebouncedValue } from '@mantine/hooks';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../../app/api';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi, useChange } from '../../app/data';
import { useExport } from '../../app/exportFile';
import { useCurrentUser } from '../../app/session';
import { useTabParam } from '../../app/tabs';
import layout from '@legarec/ui/layout.module.css';
import { counted, isBigGroup, namesOf } from '../../shared/groupAction';
import { listState } from '../../shared/listState';
import { officerOptions } from '../../shared/officers';
import { STATUS_TONE } from '../dashboard/DashboardPage';
import { CaseExchangesTab } from './CaseExchangesTab';
import { DepositsTab } from './DepositsTab';

const TABS: [CaseFilter, string][] = [
  ['all', 'Tous'],
  ['overdue', 'En retard'],
  ['reminder', 'En relance'],
  ['promise', 'Promesse / échéancier'],
  ['dispute', 'Litige'],
  ['settled', 'Réglés'],
];
type Tab = CaseFilter | 'deposits' | 'exchanges';
/** The tabs in the address: `/debiteurs?onglet=en-retard`. */
const SLUGS: Record<Tab, string> = {
  all: 'tous',
  overdue: 'en-retard',
  reminder: 'en-relance',
  promise: 'promesse',
  dispute: 'litige',
  settled: 'regles',
  unassigned: 'sans-gestionnaire',
  deposits: 'depots',
  exchanges: 'echanges',
};
/** The filters of « Échanges » (10/12/2026). */
const options = (all: string, labels: Record<string, string>) => [{ value: 'all', label: all }, ...Object.entries(labels).map(([value, label]) => ({ value, label }))];
const EXCHANGE_CHANNELS = options('Tous les canaux', CASE_EXCHANGE_CHANNEL_LABELS);
const EXCHANGE_DIRECTIONS = options('Envoyés et reçus', { OUT: 'Envoyés', IN: 'Reçus' });
const EXCHANGE_STATES = options('Tous les états', DELIVERY_LABELS);
const EXCHANGE_PERIODS = Object.entries(CASE_EXCHANGE_PERIOD_LABELS).map(([value, label]) => ({ value, label }));
const AGES = [
  ['all', 'Toute ancienneté'],
  ['0-30', '0 – 30 j'],
  ['31-60', '31 – 60 j'],
  ['61-90', '61 – 90 j'],
  ['90+', '+ 90 j'],
].map(([value, label]) => ({ value: value ?? '', label: label ?? '' }));
/** A person « Marie DUBREUIL », a company never all in capitals. */
const debtorName = (row: Pick<CaseListItem, 'name' | 'identifier'>) => (row.identifier === 'Particulier' ? fullName(row.name) : companyName(row.name));

export function CasesPage() {
  const user = useCurrentUser();
  const scope = useCreditorScope();
  const confirm = useConfirm();
  const toast = useToast();
  const change = useChange();
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query, 250);
  const validates = user.role === 'DIRECTOR' || user.role === 'COLLECTION_MANAGER';
  /** Group actions on the list: the Director's alone (06/12/2026). */
  const groups = user.role === 'DIRECTOR';
  const manages = user.role === 'COLLECTION_MANAGER';
  /** Assigning: the Director, or whoever holds the administrative delegation, on their behalf (CLAUDE.md, « Rôles »). */
  const mayAssign = canAccessBilling(user);
  /** The manager with the delegation selects the cases they read, to assign them only (07/12/2026). */
  const assignsOnly = manages && mayAssign;
  // The tab is in the address. « Dépôts à valider » (question 155), opened from the dashboard by `?onglet=depots`, is
  // for the Director and the manager; « Sans gestionnaire » for the manager.
  const [asked, setTab] = useTabParam(SLUGS, 'all');
  const tab = (asked === 'deposits' && !validates) || (asked === 'unassigned' && !manages) ? 'all' : asked;
  const deposits = useApi(depositsData, '/deposits', { enabled: validates });
  // The colleagues of the firm as they are (06/12/2026), for the filter and « Attribuer à… »: active accounts only.
  const choices = useApi(caseChoices, '/cases/choices', { enabled: validates });
  const colleagues = (choices.data?.officers ?? []).map((person) => ({ value: person.id, label: fullName(person.name) }));
  const colleaguesOptions = officerOptions(user, choices.data?.officers ?? []);
  const [age, setAge] = useState('all');
  // The colleague is in the address (`?gestionnaire=`, an identifier), so that « Performance des gestionnaires » of Rapports
  // opens their cases. While the colleagues load, or for an account closed since, the filter
  // has no such option: one is added, rather than a filter unseen.
  const [address, setAddress] = useSearchParams();
  const officer = (validates && address.get('gestionnaire')) || 'all';
  const setOfficer = (next: string) =>
    setAddress(
      (current) => {
        const kept = new URLSearchParams(current);
        if (next === 'all') kept.delete('gestionnaire');
        else kept.set('gestionnaire', next);
        return kept;
      },
      { replace: true, preventScrollReset: true },
    );
  const officers = colleaguesOptions.some((item) => item.value === officer)
    ? colleaguesOptions
    : [...colleaguesOptions, { value: officer, label: 'Gestionnaire choisi' }];
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [selected, setSelected] = useState<string[]>([]);
  const [target, setTarget] = useState('');
  const exchanges = tab === 'exchanges';
  const [channel, setChannel] = useState('all');
  const [direction, setDirection] = useState('all');
  const [delivery, setDelivery] = useState('all');
  const [period, setPeriod] = useState('90');
  const exchangeParams = new URLSearchParams({ creditor: scope.id, channel, direction, state: delivery, period });
  // A tab picked, or opened by a link, starts on its first page with nothing selected.
  const [shown, setShown] = useState(tab);
  if (shown !== tab) {
    setShown(tab);
    setPage(1);
    setSelected([]);
  }
  // The search may hold a name or a SIRET: it is sent in the body, never in the URL.
  const status = tab === 'deposits' || tab === 'exchanges' ? 'all' : tab;
  const params = new URLSearchParams({ creditor: scope.id, status, age, officer, page: String(page), size: String(size) });
  const { data, isPending, error, refetch } = useApiSearch(`/cases/search?${params}`, search);
  const { exporting, exportFile } = useExport();
  // The whole list as filtered, beyond the page shown.
  const exportParams = new URLSearchParams({ creditor: scope.id, status, age, officer });
  const rows = data?.items ?? [];
  const chosen = rows.filter((row) => selected.includes(row.id));
  const total = chosen.reduce((sum, row) => sum + row.amount, 0);
  const plural = chosen.length > 1 ? 's' : '';
  // Only what the summary shows may be acted upon.
  const ids = chosen.map((row) => row.id);
  const names = chosen.map(debtorName).join(', ');
  const tabs: [Tab, string][] = [
    ...(manages && (data?.counts.unassigned || tab === 'unassigned') ? [...TABS, ['unassigned', 'Sans gestionnaire'] as [CaseFilter, string]] : TABS),
    ...(validates && (deposits.data?.count || tab === 'deposits') ? [['deposits', 'Dépôts à valider'] as ['deposits', string]] : []),
    // Every letter, e-mail and SMS of the cases read (10/12/2026).
    ['exchanges', 'Échanges'],
  ];
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Aucun débiteur dans ce statut',
    emptyText: 'Les débiteurs apparaissent ici dès que leurs factures sont importées.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.',
    errorTitle: 'Impossible de charger les débiteurs',
    onRetry: () => void refetch(),
    onClear: () => setQuery(''),
  });

  /** What the API would send to each case now, then the confirmation of exactly that (question 220). */
  const sendReminders = async () => {
    let preview: ReminderPreview;
    try {
      preview = await api(reminderPreview, '/cases/reminders/preview', { method: 'POST', body: { ids } });
    } catch {
      toast({ message: 'Les relances n’ont pas pu être préparées. Réessayez.', tone: 'danger' });
      return;
    }
    const items = preview.items.flatMap(({ id, template }) => (template ? [{ id, template }] : []));
    const out = preview.items.flatMap(({ id, reason }) => (reason ? [{ id, reason }] : []));
    const leftOut = skippedText({ queued: 0, skipped: out });
    if (items.length === 0) {
      toast({ message: `Aucune relance ne peut partir. ${leftOut}.`, tone: 'danger' });
      return;
    }
    const receiving = rows.filter((row) => items.some((item) => item.id === row.id));
    const levels = batchTemplate.options
      .map((template) => [template, items.filter((item) => item.template === template).length] as const)
      .filter(([, count]) => count > 0)
      .map(([template, count]) => `${count} ${BATCH_TEMPLATE_LABELS[template][count > 1 ? 1 : 0]}`)
      .join(', ');
    confirm({
      title: `Envoyer une relance à ${items.length} débiteur${items.length > 1 ? 's' : ''} ?`,
      // What really leaves (question 220): the e-mail of the kit, never a text, never the formal notice.
      body: 'Chaque débiteur reçoit par e-mail la relance indiquée ci-dessous, à l’adresse e-mail principale de son dossier (à défaut, sa première adresse non invalidée). Si un dossier a changé entre-temps, sa relance ne part pas et le motif est donné.',
      details: [
        { k: 'Débiteurs', v: receiving.map(debtorName).join(', ') },
        { k: 'Relances', v: levels },
        ...(leftOut ? [{ k: 'Laissés de côté', v: leftOut }] : []),
      ],
      confirmLabel: 'Envoyer les relances',
      onConfirm: async () => {
        const outcome = await change('/cases/reminders', { body: { items }, schema: sendingOutcome });
        const skipped = [...out, ...outcome.skipped];
        const left = skippedText({ queued: outcome.queued, skipped });
        const queued = outcome.queued > 0 ? `${outcome.queued} relance(s) programmée(s) pour envoi immédiat.` : 'Aucune relance n’est partie.';
        toast({ message: left ? `${queued} ${left}.` : queued, ...(outcome.queued > 0 ? {} : { tone: 'danger' as const }) });
        // The cases left out stay selected: the colleague sees which ones.
        setSelected(skipped.map((item) => item.id));
      },
    });
  };
  const toLitigation = () =>
    confirm({
      tone: 'danger',
      title: `Passer ${chosen.length} dossier${plural} en contentieux ?`,
      body: 'Les relances amiables s’arrêtent. Quand le mandat du créancier exige son accord écrit, aucune étape qui engage des frais n’est possible avant que cet accord soit noté.',
      details: [
        { k: 'Débiteurs', v: names },
        { k: 'Montant total', v: formatCents(total) },
      ],
      reasonLabel: 'Motif du passage en contentieux',
      confirmLabel: 'Passer en contentieux',
      check: {
        label: 'Accord écrit du créancier reçu',
        description: 'Pour les créanciers dont le mandat exige un accord écrit. Sans cette case, l’accord reste à noter dans Contentieux.',
      },
      onConfirm: async (reason, consentReceived) => {
        await change('/cases/litigation', { body: { ids, reason, consentReceived } });
        toast({ message: `${chosen.length} dossier(s) transmis au contentieux.` });
        setSelected([]);
      },
    });
  /** Small, at once and undone by « Annuler »; from BIG_GROUP cases, after a confirmation (06/12/2026). */
  const assign = (officerId: string, name: string) => {
    const before = chosen.map((row) => ({ id: row.id, officerId: row.officerId }));
    const run = async () => {
      await change('/cases/assign', { body: { ids, officerId } });
      setSelected([]);
      setTarget('');
      // Back to whoever held each case; a case held by nobody cannot be given back to nobody.
      const undo = before.every((item) => item.officerId)
        ? () => {
            const groups = new Map<string, string[]>();
            for (const item of before) groups.set(item.officerId!, [...(groups.get(item.officerId!) ?? []), item.id]);
            void Promise.all([...groups].map(([previous, back]) => change('/cases/assign', { body: { ids: back, officerId: previous } })));
          }
        : undefined;
      toast({ message: `${counted(before.length, 'dossier')} attribué${before.length > 1 ? 's' : ''} à ${name}.`, undo });
    };
    if (!isBigGroup(before.length)) return void run();
    confirm({
      title: `Attribuer ${chosen.length} dossier${plural} à ${name} ?`,
      body: 'Le changement de gestionnaire est noté dans l’historique de chaque dossier.',
      details: [
        { k: 'Débiteurs', v: namesOf(chosen.map(debtorName)) },
        { k: 'Nouveau gestionnaire', v: name },
      ],
      confirmLabel: 'Attribuer',
      onConfirm: run,
    });
  };
  /** A filter starts again from the first page, with nothing selected. */
  const narrow = (apply: (value: string) => void) => (value: string) => {
    apply(value);
    setPage(1);
    setSelected([]);
  };
  const s = data?.stats;
  return (
    <>
      <PageHeader
        title="Débiteurs"
        loading={isPending}
        statsLabel="Indicateurs du portefeuille"
        description={data ? `${data.counts.all} débiteurs · ${s?.invoices.toLocaleString('fr-FR')} factures impayées · identification par SIRET` : ' '}
        stats={[
          {
            label: 'Encours total',
            value: s ? formatCents(s.outstanding, { decimals: 'never' }) : '',
            sub: s ? `${s.invoices.toLocaleString('fr-FR')} factures` : ' ',
          },
          {
            label: 'En retard',
            value: String(s?.overdue ?? ''),
            tone: 'danger',
            sub: s ? `${formatCents(s.overdueAmount, { decimals: 'never' })} à plus de 60 j` : ' ',
          },
          { label: 'Promesses à contrôler', value: String(s?.promises ?? ''), tone: 'warning', sub: s ? `dont ${s.promisesToday} aujourd’hui` : ' ' },
          {
            // The API counts the payments received since the 1st of the month (06/12/2026).
            label: `Recouvré en ${monthText(todayInParis(), 0, { year: false })}`,
            value: s ? formatCents(s.recovered, { decimals: 'never' }) : '',
            tone: 'success',
            sub: s && s.targetRatio !== null ? `${s.targetRatio} % de l’objectif` : ' ',
          },
        ]}
        actions={[
          // The Director imports a file for a creditor (30/11/2026).
          ...(user.role === 'DIRECTOR' ? [{ label: 'Importer des factures', href: '/debiteurs/import' }] : []),
          {
            label: 'Exporter',
            loading: exporting,
            onPress: () =>
              void exportFile(exchanges ? `/cases/exchanges/export?${exchangeParams}` : `/cases/export?${exportParams}`, { query: search }),
          },
          ...(user.role === 'CLAIMS_OFFICER' ? [] : [{ label: '+ Nouveau débiteur', primary: true, kbd: 'N', href: '/debiteurs/nouveau' }]),
        ]}
      />
      <Toolbar
        label="Filtrer les débiteurs"
        tabsLabel="Statut"
        placeholder={exchanges ? 'Débiteur, référence, n° de suivi, adresse…' : 'Débiteur, SIRET, n° de facture…'}
        query={query}
        onQuery={(value) => {
          setQuery(value);
          setPage(1);
          setSelected([]);
        }}
        tabs={tabs.map(([id, label]) => ({
          label,
          count: id === 'deposits' ? (deposits.data?.count ?? '') : id === 'exchanges' ? '' : (data?.counts[id] ?? ''),
          selected: id === tab,
          pick: () => setTab(id),
        }))}
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : (rows[0]?.creditor ?? 'Créancier'),
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
        filters={
          exchanges
            ? [
                { label: 'Canal', value: channel, options: EXCHANGE_CHANNELS, onChange: narrow(setChannel) },
                { label: 'Sens', value: direction, options: EXCHANGE_DIRECTIONS, onChange: narrow(setDirection) },
                { label: 'État', value: delivery, options: EXCHANGE_STATES, onChange: narrow(setDelivery) },
                { label: 'Période', value: period, options: EXCHANGE_PERIODS, onChange: narrow(setPeriod) },
              ]
            : [
                { label: 'Ancienneté', value: age, options: AGES, onChange: narrow(setAge) },
                ...(validates ? [{ label: 'Gestionnaire', value: officer, options: officers, onChange: narrow(setOfficer) }] : []),
              ]
        }
      />
      {tab === 'deposits' && <DepositsTab data={deposits.data} pending={deposits.isPending} error={deposits.error} onRetry={() => void deposits.refetch()} />}
      {exchanges && (
        <CaseExchangesTab
          params={exchangeParams}
          query={search}
          page={page}
          size={size}
          onPage={setPage}
          onSize={(value) => {
            setSize(value);
            setPage(1);
          }}
          onClear={() => setQuery('')}
        />
      )}
      <section aria-label="Liste des dossiers" className={layout.card} hidden={tab === 'deposits' || exchanges}>
        <Tableau
          caption="Dossiers"
          hideCaption
          tight
          bordered={false}
          rows={rows}
          rowId={(row) => row.id}
          rowLabel={debtorName}
          state={state}
          selection={
            assignsOnly && rows.length > 0
              ? { selected, onChange: setSelected }
              : groups && rows.some((row) => row.canAct)
                ? { selected, onChange: (ids) => setSelected(ids.filter((id) => rows.find((row) => row.id === id)?.canAct)) }
                : undefined
          }
          columns={[
            {
              key: 'name',
              label: 'Débiteur',
              sortValue: (row) => row.name,
              render: (row) => (
                <span className={layout.text}>
                  <Link to={`/debiteurs/${row.id}`} className={layout.strong}>
                    {debtorName(row)}
                  </Link>
                  <span className={layout.hint}>
                    {row.reference} · {row.identifier}
                  </span>
                </span>
              ),
            },
            { key: 'creditor', label: 'Créancier', value: (row) => companyName(row.creditor) },
            { key: 'invoices', label: 'Factures', value: (row) => row.invoicesLabel },
            {
              key: 'amount',
              label: 'Montant dû',
              align: 'right',
              sortValue: (row) => row.amount,
              value: (row) => ({ text: formatCents(row.amount, { decimals: 'never' }), strong: true }),
            },
            {
              key: 'late',
              label: 'Retard',
              align: 'right',
              sortValue: (row) => row.daysLate ?? -1,
              render: (row) => (
                <span className={row.status === 'OVERDUE' || row.status === 'FORMAL_NOTICE' ? layout.danger : undefined}>
                  {row.daysLate === null ? '—' : `${row.daysLate} j`}
                </span>
              ),
            },
            { key: 'status', label: 'Statut', render: (row) => <Badge label={row.statusLabel} tone={STATUS_TONE[row.status]} /> },
            { key: 'next', label: 'Prochaine action', value: (row) => ({ text: row.nextAction, sub: row.nextDate }) },
            {
              key: 'officer',
              label: 'Gestionnaire',
              render: (row) => (row.officer ? <Avatar title={fullName(row.officer)} size={32} /> : <Badge label="À attribuer" tone="warning" />),
            },
          ]}
        />
        {!state && data && (
          <Pagination
            total={data.total}
            page={page}
            size={size}
            unit="débiteurs"
            label="Pagination des débiteurs"
            onPage={setPage}
            onSize={(value) => {
              setSize(value);
              setPage(1);
            }}
          />
        )}
      </section>
      {chosen.length > 0 && (
        <div role="region" aria-label="Actions groupées" data-dark className={layout.bulk}>
          <span>
            {chosen.length} sélectionné{plural} · {formatCents(total)}
          </span>
          {groups && <Bouton variant="dark" size="sm" label="Envoyer une relance" onPress={() => void sendReminders()} />}
          {mayAssign && (
            <>
              <Champ
                label="Attribuer à"
                hideLabel
                type="select"
                value={target}
                options={[{ value: '', label: 'Attribuer à…' }, { value: user.userId, label: 'Moi-même' }, ...colleagues]}
                onChange={setTarget}
              />
              <Bouton
                variant="dark"
                size="sm"
                label="Attribuer"
                disabled={!target}
                onPress={() =>
                  assign(
                    target,
                    target === user.userId ? personName(user.firstName, user.lastName) : (colleagues.find((item) => item.value === target)?.label ?? ''),
                  )
                }
              />
            </>
          )}
          {groups && <Bouton variant="danger" size="sm" label="Passer en contentieux" onPress={toLitigation} />}
          <Bouton variant="dark" size="sm" label="Désélectionner" onPress={() => setSelected([])} />
        </div>
      )}
    </>
  );
}

function useApiSearch(path: string, query: string) {
  return useQuery({ queryKey: [path, query], queryFn: () => api(caseList, path, { method: 'POST', body: { query } }), placeholderData: keepPreviousData });
}
