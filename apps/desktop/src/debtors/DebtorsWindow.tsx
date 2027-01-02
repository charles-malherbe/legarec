import { caseChoices, depositsData, directs, fullName, type CaseFilter, type CaseListItem } from '@legarec/contracts';
import { useCreditorScope } from '@legarec/espace/src/app/creditorScope';
import { useApi } from '@legarec/espace/src/app/data';
import { useExport } from '@legarec/espace/src/app/exportFile';
import { useCurrentUser } from '@legarec/espace/src/app/session';
import { useTabParam } from '@legarec/espace/src/app/tabs';
import {
  AGES,
  debtorName,
  GAPS,
  GroupActions,
  portfolioFigures,
  SCORES,
  SLUGS,
  TABS,
  useCaseRoles,
  useCaseSearch,
  type Tab,
} from '@legarec/espace/src/features/cases/caseList';
import { DepositsTab } from '@legarec/espace/src/features/cases/DepositsTab';
import { listState } from '@legarec/espace/src/shared/listState';
import { officerOptions } from '@legarec/espace/src/shared/officers';
import { BoutonLibre, PageHeader, Toolbar, useDebouncedValue } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { hasCasePane } from '../frame/pane';
import { DebtorList } from './DebtorList';
import { DebtorPane } from './DebtorPane';
import { nextSort, sorted, type Sort } from './rows';

/** Beside the debtor chosen, the shorter words of the mock-up of the application: the tabs hold on one line. */
const SHORT: Partial<Record<CaseFilter, string>> = { promise: 'Promesse', dispute: 'Contestés' };

/**
 * « Débiteurs » in the desktop application, written for its window (28/12/2026, « en partant de zéro »): the bar of the
 * page with the statuses and the filters, the list on one line a debtor, the debtor chosen beside it. The rules are those
 * of the web application, read from the same place (`features/cases/caseList`): who sees which tab, who may select what,
 * what is done to several cases at once. The words typed in the search of the window filter the list.
 */
export function DebtorsWindow() {
  const user = useCurrentUser();
  const scope = useCreditorScope();
  const navigate = useNavigate();
  const { validates, groups, manages, assignsOnly } = useCaseRoles();
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query, 250);
  // The tab is in the address: « Dépôts à valider » for the Director and the manager, « Sans gestionnaire » for the manager.
  const [asked, setTab] = useTabParam(SLUGS, 'all');
  const tab = (asked === 'deposits' && !validates) || (asked === 'unassigned' && !manages) ? 'all' : asked;
  const deposits = useApi(depositsData, '/deposits', { enabled: validates });
  const choices = useApi(caseChoices, '/cases/choices', { enabled: validates });
  const colleagues = (choices.data?.officers ?? []).map((person) => ({ value: person.id, label: fullName(person.name) }));
  const colleaguesOptions = officerOptions(user, choices.data?.officers ?? []);
  const [age, setAge] = useState('all');
  const [score, setScore] = useState('');
  const [missing, setMissing] = useState('');
  // The colleague is in the address (`?gestionnaire=`), so that « Performance des collaborateurs » opens their cases.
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
  // An account closed since, or not loaded yet: an option is added, rather than a filter unseen.
  const officers = colleaguesOptions.some((item) => item.value === officer)
    ? colleaguesOptions
    : [...colleaguesOptions, { value: officer, label: 'Gestionnaire choisi' }];
  const [selected, setSelected] = useState<string[]>([]);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort | null>(null);
  // A tab picked, or opened by a link, starts with nothing selected.
  const [shown, setShown] = useState(tab);
  if (shown !== tab) {
    setShown(tab);
    setSelected([]);
  }
  const status = tab === 'deposits' ? 'all' : tab;
  // The filters of the risk score and of the blanks are sent only once chosen.
  const filters = { creditor: scope.id, status, age, officer, ...(score ? { score } : {}), ...(missing ? { missing } : {}) };
  const params = new URLSearchParams(filters);
  const { data, isPending, error, refetch } = useCaseSearch(`/cases/search?${params}`, search);
  const { exporting, exportFile } = useExport();
  const items = data?.items;
  const rows = useMemo(() => sorted(items ?? [], sort), [items, sort]);
  const beside = rows.find((row) => row.id === chosenId) ?? rows[0];
  const tabs: [Tab, string][] = [
    ...(manages && (data?.counts.unassigned || tab === 'unassigned') ? [['unassigned', 'Sans gestionnaire'] as [CaseFilter, string]] : []),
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
  /** A filter starts again with nothing selected. */
  const narrow = (apply: (value: string) => void) => (value: string) => {
    apply(value);
    setSelected([]);
  };
  const open = (row: CaseListItem) => void navigate(`/debiteurs/${row.id}`);
  const stats = data?.stats;
  return (
    <>
      <PageHeader
        title="Débiteurs"
        loading={isPending}
        statsLabel="Indicateurs du portefeuille"
        description={data ? `${data.counts.all} débiteurs · ${stats?.invoices.toLocaleString('fr-FR')} factures impayées` : ' '}
        stats={portfolioFigures(stats)}
        actions={[
          // The Director imports a file for a creditor (30/11/2026).
          ...(directs(user.role) ? [{ label: 'Importer', icon: 'upload' as const, iconOnly: true, href: '/debiteurs/import' }] : []),
          {
            label: 'Exporter',
            icon: 'download',
            iconOnly: true,
            loading: exporting,
            items: [
              { label: 'Fichier Excel', onPress: () => void exportFile(`/cases/export?${params}`, { query: search }) },
              { label: 'Fichier CSV', onPress: () => void exportFile(`/cases/export?${params}&format=csv`, { query: search }) },
            ],
          },
          ...(user.role === 'CLAIMS_OFFICER'
            ? []
            : [{ label: 'Nouveau débiteur', icon: 'plus' as const, iconOnly: true, primary: true, kbd: 'N', href: '/debiteurs/nouveau' }]),
        ]}
      />
      <Toolbar
        main
        label="Filtrer les débiteurs"
        tabsLabel="Statut"
        placeholder="Débiteur, SIRET, facture…"
        query={query}
        onQuery={narrow(setQuery)}
        tabs={TABS.map(([id, label]) => ({ label: SHORT[id] ?? label, count: countOf(id), selected: id === tab, pick: () => setTab(id) }))}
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
        {tabs.map(([id, label]) => (
          <BoutonLibre key={id} aria-pressed={id === tab} className={layout.chip} onClick={() => setTab(id === tab ? 'all' : id)}>
            {label} <span className={layout.hint}>{countOf(id)}</span>
          </BoutonLibre>
        ))}
      </Toolbar>
      {tab === 'deposits' ? (
        <DepositsTab data={deposits.data} pending={deposits.isPending} error={deposits.error} onRetry={() => void deposits.refetch()} />
      ) : (
        <DebtorList
          rows={rows}
          total={data?.total ?? rows.length}
          state={state}
          selection={
            assignsOnly && rows.length > 0
              ? { selected, onChange: setSelected }
              : groups && rows.some((row) => row.canAct)
                ? { selected, onChange: setSelected, canSelect: (row) => row.canAct }
                : undefined
          }
          chosenId={beside?.id}
          // Without room for the pane, a click opens the case.
          onChoose={(row) => (hasCasePane() ? setChosenId(row.id) : open(row))}
          onOpen={open}
          sort={sort}
          onSort={(key) => setSort(nextSort(sort, key))}
          gaps={!!missing}
        />
      )}
      <GroupActions rows={rows} selected={selected} onSelected={setSelected} colleagues={colleagues} />
      {beside && !state && tab !== 'deposits' && <DebtorPane row={beside} name={debtorName(beside)} chosen={beside.id === chosenId} />}
    </>
  );
}
