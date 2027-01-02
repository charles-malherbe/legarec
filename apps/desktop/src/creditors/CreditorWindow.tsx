import {
  canAccessBilling,
  companyName,
  creditorDetail,
  creditorPath,
  directs,
  formatDate,
  fullName,
  monthlyReports,
  sirenText,
  todayInParis,
} from '@legarec/contracts';
import { useKnownAddress } from '@legarec/espace/src/app/address';
import { useApi } from '@legarec/espace/src/app/data';
import { useCurrentUser } from '@legarec/espace/src/app/session';
import { useTabParam } from '@legarec/espace/src/app/tabs';
import { useStatementPdf } from '@legarec/espace/src/features/billing/billingPdf';
import { debtorName, useCaseSearch } from '@legarec/espace/src/features/cases/caseList';
import { CreditorCompanyCard } from '@legarec/espace/src/features/companies/CompanyFacts';
import { AgreementCard } from '@legarec/espace/src/features/creditors/AgreementCard';
import {
  ActivityCard,
  ContactCard,
  CREDITOR_SLUGS,
  CREDITOR_TABS,
  creditorFiguresOf,
  PayoutsCard,
  PayoutsList,
} from '@legarec/espace/src/features/creditors/CreditorPage';
import { MandateCard } from '@legarec/espace/src/features/creditors/MandateTerms';
import { listState } from '@legarec/espace/src/shared/listState';
import { Carte, EtatListe, Faits, PAGE_SIZES, PageHeader, Pagination, Toolbar, useDebouncedValue } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { use, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router';
import { DebtorList } from '../debtors/DebtorList';
import { DebtorPane } from '../debtors/DebtorPane';
import { nextSort, sorted, type Sort } from '../debtors/rows';
import { hasCasePane, PaneSlot } from '../frame/pane';
import css from './CreditorWindow.module.css';

/**
 * A creditor in the desktop application, written for its window (02/01/2027) on the model of « Débiteurs »: one bar with its
 * sections and its actions, all its debtors page by page on one line each, and beside them what was agreed with the creditor,
 * or the debtor chosen. What the sections say comes from the page of the web application.
 */
export function CreditorWindow() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const [tab, setTab] = useTabParam(CREDITOR_SLUGS, 'portfolio');
  const report = useStatementPdf();
  const [query, setQuery] = useState('');
  const { data, isPending, error, refetch } = useApi(creditorDetail, `/creditors/${id}`);
  useKnownAddress(id, data && creditorPath(data), { path: (key) => `/creditors/${key}`, data });
  if (isPending || error || !data)
    return (
      <div className={layout.card}>
        <EtatListe kind={isPending ? 'loading' : 'error'} onAction={isPending ? undefined : () => void refetch()} />
      </div>
    );
  const canChange = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  const name = companyName(data.name);
  const lastMonth = monthlyReports(todayInParis(), 1, null)[0]!;
  return (
    <>
      <PageHeader
        title={name}
        statsLabel="Chiffres du créancier"
        description={[`SIREN ${sirenText(data.siren)}`, data.statusLabel, data.sector, data.ownerName && `Gestionnaire : ${fullName(data.ownerName)}`]
          .filter(Boolean)
          .join(' · ')}
        stats={creditorFiguresOf(data)}
        actions={[
          ...(directs(user.role)
            ? [{ label: 'Importer des factures', icon: 'upload' as const, iconOnly: true, href: `/debiteurs/import?creancier=${data.id}` }]
            : []),
          ...(canAccessBilling(user)
            ? [
                {
                  label: 'Rapport créancier',
                  icon: 'file' as const,
                  iconOnly: true,
                  loading: report.pending === data.id,
                  onPress: () => void report.fetchStatement(data.id, data.id, { from: lastMonth.from, to: lastMonth.to }),
                },
              ]
            : []),
          ...(canChange
            ? [
                { label: 'Modifier', icon: 'edit' as const, iconOnly: true, href: `/creanciers/${creditorPath(data)}/modifier` },
                {
                  label: 'Ajouter un débiteur',
                  icon: 'plus' as const,
                  iconOnly: true,
                  primary: true,
                  kbd: 'N',
                  href: `/debiteurs/nouveau?creancier=${data.id}`,
                },
              ]
            : []),
        ]}
      />
      <Toolbar
        main
        label="Sections du créancier"
        tabsLabel="Sections du créancier"
        {...(tab === 'portfolio' ? { placeholder: 'Débiteur, SIRET, facture…', query, onQuery: setQuery } : {})}
        tabs={CREDITOR_TABS.map(([key, label]) => ({
          label,
          count: key === 'portfolio' ? data.totalDebtors : undefined,
          selected: key === tab,
          pick: () => setTab(key),
        }))}
      />
      {tab === 'portfolio' && <Portfolio key={data.id} creditorId={data.id} query={query} onClear={() => setQuery('')} creditor={data} canChange={canChange} />}
      {(tab === 'payouts' || tab === 'activity') && (
        <div className={css.section} data-panes="any">
          {tab === 'payouts' ? <PayoutsList data={data} /> : <ActivityCard data={data} />}
        </div>
      )}
      {tab === 'mandate' && (
        <div className={layout.file} data-panes="any">
          <div className={layout.filePanes}>
            <div>
              <MandateCard mandate={data.mandate} nextOn={data.nextMandateOn} />
            </div>
            <div>
              <AgreementCard creditorId={data.id} creditorName={name} canChange={canChange} />
              <PayoutsCard data={data} />
              <ContactCard data={data} canChange={canChange} />
              <CreditorCompanyCard company={data.company} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

type Creditor = Parameters<typeof creditorFiguresOf>[0];

/** Every debtor of the creditor, as « Débiteurs » lists them, page by page. */
function Portfolio({
  creditorId,
  query,
  onClear,
  creditor,
  canChange,
}: {
  creditorId: string;
  query: string;
  onClear: () => void;
  creditor: Creditor;
  canChange: boolean;
}) {
  const navigate = useNavigate();
  const slot = use(PaneSlot);
  const [search] = useDebouncedValue(query, 250);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(PAGE_SIZES[0]);
  const [sort, setSort] = useState<Sort | null>(null);
  const [chosenId, setChosenId] = useState<string>();
  const [searched, setSearched] = useState(search);
  if (searched !== search) {
    setSearched(search);
    setPage(1);
  }
  const params = new URLSearchParams({ creditor: creditorId, status: 'all', age: 'all', officer: 'all', page: String(page), size: String(size) });
  const { data, isPending, error, refetch } = useCaseSearch(`/cases/search?${params}`, search);
  const items = data?.items;
  const rows = useMemo(() => sorted(items ?? [], sort), [items, sort]);
  const chosen = rows.find((row) => row.id === chosenId);
  const open = (row: { id: string }) => void navigate(`/debiteurs/${row.id}`);
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Aucun dossier en cours',
    emptyText: canChange ? 'Ajoutez un débiteur pour confier un premier dossier à ce créancier.' : 'Aucun dossier de ce créancier ne vous est attribué.',
    errorTitle: 'Impossible de charger les débiteurs',
    onRetry: () => void refetch(),
    onClear,
  });
  return (
    <>
      <DebtorList
        rows={rows}
        total={data?.total ?? rows.length}
        state={state}
        chosenId={chosenId}
        // Without room for the pane, a click opens the case.
        onChoose={(row) => (hasCasePane() ? setChosenId(row.id) : open(row))}
        onOpen={open}
        sort={sort}
        onSort={(key) => setSort(nextSort(sort, key))}
        pages={
          <Pagination
            total={data?.total ?? 0}
            page={page}
            size={size}
            unit="débiteurs"
            label="Pagination des débiteurs"
            onPage={setPage}
            onSize={(next) => {
              setSize(next);
              setPage(1);
            }}
          />
        }
      />
      {chosen ? (
        <DebtorPane row={chosen} name={debtorName(chosen)} chosen onClose={() => setChosenId(undefined)} />
      ) : (
        slot &&
        createPortal(
          <aside aria-label="Mandat et contact" className={css.pane}>
            <Carte title="Convention de mandat" description={`Signée le ${formatDate(creditor.mandateSince)}`}>
              {creditor.mandateTerms.length === 0 ? (
                <p className={layout.muted}>Aucun mandat en vigueur.</p>
              ) : (
                <Faits items={creditor.mandateTerms.map((term) => [term.label, term.value])} />
              )}
            </Carte>
            <PayoutsCard data={creditor} />
            <ContactCard data={creditor} canChange={canChange} />
          </aside>,
          slot,
        )
      )}
    </>
  );
}
