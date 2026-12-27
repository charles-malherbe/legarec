import {
  BATCH_TEMPLATE_LABELS,
  batchTemplate,
  BODACC_LEVELS,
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
  CASE_GAP_LABELS,
  type CaseFilter,
  type CaseListItem,
  type ReminderPreview,
  directs,
  caseLabel,
} from '@legarec/contracts';
import { euros } from './amounts';
import {
  MenuActions,
  Avatar,
  Badge,
  Bouton,
  PageHeader,
  Pagination,
  Tableau,
  TexteIdentifiants,
  Toolbar,
  useConfirm,
  useToast,
  useDebouncedValue,
  BoutonLibre,
} from '@legarec/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { use, useState, type MouseEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api } from '../../app/api';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi, useChange } from '../../app/data';
import { useExport } from '../../app/exportFile';
import { HostContext } from '../../app/host';
import { useCurrentUser } from '../../app/session';
import { useTabParam } from '../../app/tabs';
import layout from '@legarec/ui/layout.module.css';
import { counted, isBigGroup, namesOf } from '../../shared/groupAction';
import { listState } from '../../shared/listState';
import { officerOptions } from '../../shared/officers';
import { STATUS_TONE } from '../dashboard/DashboardPage';
import { BODACC_TONE } from './BodaccCard';
import { DepositsTab } from './DepositsTab';
import { InvoicesBubble } from './InvoicesBubble';

const TABS: [CaseFilter, string][] = [
  ['all', 'Tous'],
  ['overdue', 'En retard'],
  ['reminder', 'En relance'],
  ['promise', 'Promesse / échéancier'],
  ['dispute', 'Contestés / bloqués'],
  ['settled', 'Réglés'],
];
/** Beside the debtor chosen, the shorter words of the mock-up of the application: the tabs hold on one line. */
const SHORT: Partial<Record<CaseFilter, string>> = { promise: 'Promesse', dispute: 'Contestés' };
type Tab = CaseFilter | 'deposits';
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
};
const AGES = [
  ['all', 'Toute ancienneté'],
  ['0-30', '0 – 30 j'],
  ['31-60', '31 – 60 j'],
  ['61-90', '61 – 90 j'],
  ['90+', '+ 90 j'],
].map(([value, label]) => ({ value: value ?? '', label: label ?? '' }));
/** « Score de risque » (« Score BODACC » until 22/12/2026): a level of the debtors' BODACC score, or those without one. */
const SCORES = [
  ['', 'Tout score de risque'],
  ['LOW', 'Faible'],
  ['MEDIUM', 'Moyen'],
  ['HIGH', 'Élevé'],
  ['CRITICAL', 'Critique'],
  ['NONE', 'Non applicable ou non lu'],
].map(([value, label]) => ({ value: value ?? '', label: label ?? '' }));
/** « Fiche » (23/12/2026): the open cases that still lack something. */
const GAPS = [
  ['', 'Toute fiche'],
  ['ANY', 'À compléter'],
  ['SIRET', 'Sans SIRET'],
  ['ADDRESS', 'Sans adresse'],
  ['EMAIL', 'Sans e-mail'],
  ['PHONE', 'Sans téléphone'],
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
  const validates = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  /** Group actions on the list: the Director's alone (06/12/2026). */
  const groups = directs(user.role);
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
  const [score, setScore] = useState('');
  const [missing, setMissing] = useState('');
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
  // The desktop application shows the debtor chosen beside the list (24/12/2026): one click chooses, two open the page.
  const { CasePane, hasCasePane = () => true } = use(HostContext);
  const navigate = useNavigate();
  const [chosenId, setChosenId] = useState<string | null>(null);
  // A tab picked, or opened by a link, starts on its first page with nothing selected.
  const [shown, setShown] = useState(tab);
  if (shown !== tab) {
    setShown(tab);
    setPage(1);
    setSelected([]);
  }
  // The search may hold a name or a SIRET: it is sent in the body, never in the URL.
  const status = tab === 'deposits' ? 'all' : tab;
  // The filters of the risk score and of the blanks are sent only once chosen.
  const filters = { creditor: scope.id, status, age, officer, ...(score ? { score } : {}), ...(missing ? { missing } : {}) };
  const params = new URLSearchParams({ ...filters, page: String(page), size: String(size) });
  const { data, isPending, error, refetch } = useApiSearch(`/cases/search?${params}`, search);
  const { exporting, exportFile } = useExport();
  // The whole list as filtered, beyond the page shown.
  const exportParams = new URLSearchParams(filters);
  const rows = data?.items ?? [];
  const chosen = rows.filter((row) => selected.includes(row.id));
  const total = chosen.reduce((sum, row) => sum + row.amount, 0);
  const beside = rows.find((row) => row.id === chosenId) ?? rows[0];
  const plural = chosen.length > 1 ? 's' : '';
  // Only what the summary shows may be acted upon.
  const ids = chosen.map((row) => row.id);
  const names = chosen.map(debtorName).join(', ');
  const tabs: [Tab, string][] = [
    ...(manages && (data?.counts.unassigned || tab === 'unassigned') ? [...TABS, ['unassigned', 'Sans gestionnaire'] as [CaseFilter, string]] : TABS),
    ...(validates && (deposits.data?.count || tab === 'deposits') ? [['deposits', 'Dépôts à valider'] as ['deposits', string]] : []),
  ];
  const countOf = (id: Tab) => (id === 'deposits' ? (deposits.data?.count ?? '') : (data?.counts[id] ?? ''));
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Aucun débiteur dans ce statut',
    emptyText: 'Les débiteurs apparaissent ici dès que leurs factures sont importées.',
    noResultText: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN, de facture ou de téléphone.',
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
        { k: 'Montant total', v: euros(total) },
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
        description={data ? `${data.counts.all} débiteurs · ${s?.invoices.toLocaleString('fr-FR')} factures impayées` : ' '}
        stats={
          CasePane
            ? []
            : [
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
              ]
        }
        actions={[
          // The Director imports a file for a creditor (30/11/2026).
          ...(directs(user.role) ? [{ label: 'Importer', href: '/debiteurs/import' }] : []),
          {
            label: 'Exporter',
            loading: exporting,
            // One button for the two files of the same list (22/12/2026).
            items: [
              { label: 'Fichier Excel', onPress: () => void exportFile(`/cases/export?${exportParams}`, { query: search }) },
              { label: 'Fichier CSV', onPress: () => void exportFile(`/cases/export?${exportParams}&format=csv`, { query: search }) },
            ],
          },
          ...(user.role === 'CLAIMS_OFFICER' ? [] : [{ label: 'Nouveau', primary: true, kbd: 'N', href: '/debiteurs/nouveau' }]),
        ]}
      />
      <Toolbar
        main
        label="Filtrer les débiteurs"
        tabsLabel="Statut"
        placeholder="Débiteur, SIRET, facture…"
        query={query}
        onQuery={(value) => {
          setQuery(value);
          setPage(1);
          setSelected([]);
        }}
        tabs={(CasePane ? TABS : tabs).map(([id, label]) => ({
          label: CasePane && id !== 'deposits' ? (SHORT[id] ?? label) : label,
          count: countOf(id),
          selected: id === tab,
          pick: () => setTab(id),
        }))}
        scope={{
          name: scope.id === 'all' ? 'Tous les créanciers' : (rows[0]?.creditor ?? 'Créancier'),
          onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
        }}
        filters={[
          { label: 'Ancienneté', value: age, options: AGES, onChange: narrow(setAge) },
          { label: 'Score de risque', value: score, options: SCORES, onChange: narrow(setScore) },
          { label: 'Fiche', value: missing, options: GAPS, onChange: narrow(setMissing) },
          ...(validates ? [{ label: 'Gestionnaire', value: officer, options: officers, onChange: narrow(setOfficer) }] : []),
        ]}
      >
        {CasePane &&
          tabs.slice(TABS.length).map(([id, label]) => (
            <BoutonLibre key={id} aria-pressed={id === tab} className={layout.chip} onClick={() => setTab(id === tab ? 'all' : id)}>
              {label} <span className={layout.hint}>{countOf(id)}</span>
            </BoutonLibre>
          ))}
      </Toolbar>
      {tab === 'deposits' && <DepositsTab data={deposits.data} pending={deposits.isPending} error={deposits.error} onRetry={() => void deposits.refetch()} />}
      <section aria-label="Liste des dossiers" className={layout.card} data-flush={CasePane ? '' : undefined} hidden={tab === 'deposits'}>
        <Tableau
          caption="Dossiers"
          {...(CasePane
            ? {
                activeRowId: beside?.id,
                onRow: (row: CaseListItem) => (hasCasePane() ? setChosenId(row.id) : void navigate(`/debiteurs/${row.id}`)),
                onRowOpen: (row: CaseListItem) => void navigate(`/debiteurs/${row.id}`),
              }
            : { opens: 'name' })}
          hideCaption
          // Beside its pane, the list has the few columns of the mock-up: rows down to 44rem, a screen of 1280 px included;
          // under that, two short lines each, three debtors in the smallest window rather than one (27/12/2026).
          narrowCards={CasePane ? 'compact' : 'wide'}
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
                ? { selected, onChange: setSelected, canSelect: (row) => row.canAct }
                : undefined
          }
          columns={[
            {
              key: 'name',
              label: 'Débiteur',
              card: 'title',
              sortValue: (row) => row.name,
              render: (row) => (
                <span className={layout.text}>
                  <Link
                    to={`/debiteurs/${row.id}`}
                    className={layout.strong}
                    {...(CasePane && {
                      // The mouse chooses the row, the keyboard opens its page (a click it makes counts none).
                      onClick: (event: MouseEvent) => {
                        if (event.detail === 0 || event.ctrlKey || event.metaKey || !hasCasePane()) return;
                        event.preventDefault();
                        setChosenId(row.id);
                      },
                      onFocus: () => setChosenId(row.id),
                    })}
                  >
                    {debtorName(row)}
                  </Link>
                  {/* The name, then the SIRET; the number of the case for a person, or while the SIRET is missing (26/12/2026). */}
                  {CasePane ? (
                    <span className={layout.hint}>
                      <TexteIdentifiants text={caseLabel(row.identifier, row.reference)} /> · {row.invoicesLabel}
                    </span>
                  ) : (
                    <span className={layout.hint}>
                      <TexteIdentifiants text={caseLabel(row.identifier, row.reference)} />
                      {/* On the same line, so the row of a person is no higher than the others (26/12/2026). */}
                      {caseLabel(row.identifier, '') === '' && row.identifier && ` · ${row.identifier}`}
                    </span>
                  )}
                  {/* Said only when the blanks are looked for (23/12/2026): the list stays as light as it was. */}
                  {missing && row.missing.length > 0 && (
                    <span className={layout.hint}>À compléter : {row.missing.map((gap) => CASE_GAP_LABELS[gap]).join(', ')}</span>
                  )}
                </span>
              ),
            },
            // No « Créancier » in the list (21/12/2026, asked by the user): it stays on the debtor page, in the scope and in the export.
            ...(CasePane
              ? []
              : [
                  {
                    key: 'invoices',
                    label: 'Factures',
                    render: (row: CaseListItem) => <InvoicesBubble caseId={row.id} name={debtorName(row)} label={row.invoicesLabel} />,
                  },
                ]),
            {
              key: 'amount',
              label: 'Montant dû',
              card: 'end',
              align: 'right',
              sortValue: (row) => row.amount,
              // To the nearest euro, as in every list (20/12/2026): the cents are read in the case.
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
            {
              key: 'status',
              label: 'Statut',
              // A company that ceased is said here, not under the name: beside the status, so no row gets higher for it (26/12/2026).
              render: (row) => (
                <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--sp-1)' }}>
                  <Badge label={row.statusLabel} tone={STATUS_TONE[row.status]} />
                  {row.companyCeased && <Badge label="Entreprise cessée" tone="danger" />}
                </span>
              ),
            },
            ...(CasePane
              ? []
              : [
                  {
                    // The level drawn from the BODACC, companies only: its pill alone, the score out of 100 on the debtor page (22/12/2026).
                    key: 'bodacc',
                    label: 'Score de risque',
                    sortValue: (row: CaseListItem) => row.bodaccScore ?? -1,
                    render: (row: CaseListItem) =>
                      row.bodaccScore !== null && row.bodaccLevel ? (
                        <Badge label={BODACC_LEVELS[row.bodaccLevel]} tone={BODACC_TONE[row.bodaccLevel]} />
                      ) : (
                        <span className={layout.muted}>{row.identifier === 'Particulier' ? 'Non applicable' : '—'}</span>
                      ),
                  },
                ]),
            // No « Prochaine action » in the list (17/12/2026, asked by the user): it stays on the debtor page.
            {
              key: 'officer',
              label: CasePane ? 'Suivi' : 'Gestionnaire',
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
            {chosen.length} sélectionné{plural} · {formatCents(total, { decimals: 'never' })}
          </span>
          {groups && <Bouton variant="dark" size="sm" label="Envoyer une relance" onPress={() => void sendReminders()} />}
          {mayAssign && (
            // One button (22/12/2026): the name picked is the assignment. A menu, not a list: the arrows go through the names, only a choice acts.
            <MenuActions
              variant="dark"
              size="sm"
              label="Attribuer à…"
              items={[{ value: user.userId, label: 'Moi-même', name: personName(user.firstName, user.lastName) }, ...colleagues].map((person) => ({
                label: person.label,
                onPress: () => assign(person.value, 'name' in person ? person.name : person.label),
              }))}
            />
          )}
          {groups && <Bouton variant="danger" size="sm" label="Passer en contentieux" onPress={toLitigation} />}
          <Bouton variant="dark" size="sm" label="Désélectionner" onPress={() => setSelected([])} />
        </div>
      )}
      {CasePane && beside && !state && tab !== 'deposits' && <CasePane row={beside} name={debtorName(beside)} chosen={beside.id === chosenId} />}
    </>
  );
}

function useApiSearch(path: string, query: string) {
  return useQuery({ queryKey: [path, query], queryFn: () => api(caseList, path, { method: 'POST', body: { query } }), placeholderData: keepPreviousData });
}
