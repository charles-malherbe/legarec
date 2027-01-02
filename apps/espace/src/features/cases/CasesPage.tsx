import { BODACC_LEVELS, caseChoices, caseLabel, CASE_GAP_LABELS, depositsData, directs, formatCents, fullName, type CaseFilter } from '@legarec/contracts';
import { Avatar, Badge, PageHeader, Pagination, Tableau, TexteIdentifiants, Toolbar, useDebouncedValue } from '@legarec/ui';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useCreditorScope } from '../../app/creditorScope';
import { useApi } from '../../app/data';
import { useExport } from '../../app/exportFile';
import { useCurrentUser } from '../../app/session';
import { useTabParam } from '../../app/tabs';
import layout from '@legarec/ui/layout.module.css';
import { listState } from '../../shared/listState';
import { officerOptions } from '../../shared/officers';
import { STATUS_TONE } from '../dashboard/DashboardPage';
import { BODACC_TONE } from './BodaccCard';
import { AGES, debtorName, GAPS, GroupActions, portfolioFigures, SCORES, SLUGS, TABS, useCaseRoles, useCaseSearch, type Tab } from './caseList';
import { DepositsTab } from './DepositsTab';
import { InvoicesBubble } from './InvoicesBubble';

/** The list of the debtors of the web application; the desktop application writes its own for its window (28/12/2026). */
export function CasesPage() {
  const user = useCurrentUser();
  const scope = useCreditorScope();
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query, 250);
  const { validates, groups, manages, assignsOnly } = useCaseRoles();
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
  // The colleague is in the address (`?gestionnaire=`, an identifier), so that « Performance des collaborateurs » of Rapports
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
  // A tab picked, or opened by a link, starts on its first page with nothing selected.
  const [shown, setShown] = useState(tab);
  if (shown !== tab) {
    setShown(tab);
    setPage(1);
    setSelected([]);
  }
  const status = tab === 'deposits' ? 'all' : tab;
  // The filters of the risk score and of the blanks are sent only once chosen.
  const filters = { creditor: scope.id, status, age, officer, ...(score ? { score } : {}), ...(missing ? { missing } : {}) };
  const params = new URLSearchParams({ ...filters, page: String(page), size: String(size) });
  const { data, isPending, error, refetch } = useCaseSearch(`/cases/search?${params}`, search);
  const { exporting, exportFile } = useExport();
  // The whole list as filtered, beyond the page shown.
  const exportParams = new URLSearchParams(filters);
  const rows = data?.items ?? [];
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
        stats={portfolioFigures(s)}
        actions={[
          // The Director imports a file for a creditor (30/11/2026).
          ...(directs(user.role) ? [{ label: 'Importer', icon: 'upload' as const, iconOnly: true, href: '/debiteurs/import' }] : []),
          {
            label: 'Exporter',
            icon: 'download',
            iconOnly: true,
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
        tabs={tabs.map(([id, label]) => ({
          label,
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
      />
      {tab === 'deposits' && <DepositsTab data={deposits.data} pending={deposits.isPending} error={deposits.error} onRetry={() => void deposits.refetch()} />}
      <section aria-label="Liste des dossiers" className={layout.card} hidden={tab === 'deposits'}>
        <Tableau
          caption="Dossiers"
          opens="name"
          hideCaption
          narrowCards="wide"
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
                  <Link to={`/debiteurs/${row.id}`} className={layout.strong}>
                    {debtorName(row)}
                  </Link>
                  {/* The name, then the SIRET; the number of the case for a person, or while the SIRET is missing (26/12/2026). */}
                  <span className={layout.hint}>
                    <TexteIdentifiants text={caseLabel(row.identifier, row.reference)} />
                    {/* On the same line, so the row of a person is no higher than the others (26/12/2026). */}
                    {caseLabel(row.identifier, '') === '' && row.identifier && ` · ${row.identifier}`}
                  </span>
                  {/* Said only when the blanks are looked for (23/12/2026): the list stays as light as it was. */}
                  {missing && row.missing.length > 0 && (
                    <span className={layout.hint}>À compléter : {row.missing.map((gap) => CASE_GAP_LABELS[gap]).join(', ')}</span>
                  )}
                </span>
              ),
            },
            // No « Créancier » in the list (21/12/2026, asked by the user): it stays on the debtor page, in the scope and in the export.
            {
              key: 'invoices',
              label: 'Factures',
              render: (row) => <InvoicesBubble caseId={row.id} name={debtorName(row)} label={row.invoicesLabel} />,
            },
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
            {
              // The level drawn from the BODACC, companies only: its pill alone, the score out of 100 on the debtor page (22/12/2026).
              key: 'bodacc',
              label: 'Score de risque',
              sortValue: (row) => row.bodaccScore ?? -1,
              render: (row) =>
                row.bodaccScore !== null && row.bodaccLevel ? (
                  <Badge label={BODACC_LEVELS[row.bodaccLevel]} tone={BODACC_TONE[row.bodaccLevel]} />
                ) : (
                  <span className={layout.muted}>{row.identifier === 'Particulier' ? 'Non applicable' : '—'}</span>
                ),
            },
            // No « Prochaine action » in the list (17/12/2026, asked by the user): it stays on the debtor page.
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
      <GroupActions rows={rows} selected={selected} onSelected={setSelected} colleagues={colleagues} />
    </>
  );
}
