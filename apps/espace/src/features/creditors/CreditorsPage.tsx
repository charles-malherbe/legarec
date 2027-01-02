import { companyName, creditorListItem, type CreditorListItem, creditorFigures, formatCents, fullName, sirenText, directs } from '@legarec/contracts';
import { AffichageCompact, Badge, Tableau, TexteIdentifiants, Carte, Chiffre, EtatListe, PageHeader, Progression, Toolbar, usePages } from '@legarec/ui';
import { use, useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { useApi } from '../../app/data';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import { listState, matches } from '../../shared/listState';
import css from './Creditors.module.css';

const SORTS = [
  ['outstanding', 'Encours'],
  ['rate', 'Taux'],
  ['name', 'Nom'],
] as const;

export function CreditorsPage() {
  const user = useCurrentUser();
  const canCreate = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  const compact = use(AffichageCompact);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<(typeof SORTS)[number][0]>('outstanding');
  const { data = [], isPending, error, refetch } = useApi(z.array(creditorListItem), '/creditors');
  // Rate, mean fee, mandates in force and year: computed by the API on what the person may read, never typed here.
  const { data: figures, isPending: figuresPending } = useApi(creditorFigures, '/creditors/figures');
  const recoveredLabel = figures ? `Recouvré en ${figures.year}` : 'Recouvré cette année';
  const rows = data
    .filter((item) => matches(query, item.name, item.sector, item.siren))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, 'fr') : b[sort] - a[sort]));
  const pages = usePages(rows, 'créanciers', 'Pagination des créanciers', [query, sort].join('|'), undefined, true);
  const state = listState({
    pending: isPending,
    error,
    count: rows.length,
    query,
    empty: 'Aucun créancier',
    emptyText: 'Ajoutez un créancier pour lui confier des dossiers.',
    onRetry: () => void refetch(),
    onClear: () => setQuery(''),
  });
  const sum = (key: 'debtors' | 'invoices' | 'outstanding' | 'recovered') => data.reduce((total, item) => total + item[key], 0);
  return (
    <>
      <PageHeader
        title="Créanciers"
        loading={isPending || figuresPending}
        statsLabel="Portefeuille des créanciers"
        description={isPending || !figures ? ' ' : `${figures.activeMandates} mandats actifs · ${sum('debtors')} débiteurs`}
        stats={[
          {
            label: 'Encours confié',
            value: formatCents(sum('outstanding'), { decimals: 'never' }),
            sub: `${sum('invoices').toLocaleString('fr-FR')} factures`,
          },
          {
            label: recoveredLabel,
            value: formatCents(sum('recovered'), { decimals: 'never' }),
            sub: figures?.recoveryRate == null ? ' ' : `${figures.recoveryRate} % du montant confié`,
            tone: 'success',
          },
          {
            label: 'Commission moyenne',
            value: figures?.meanFeeBp == null ? '—' : `${(figures.meanFeeBp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} % HT`,
            sub: 'sur les sommes encaissées',
          },
          {
            label: 'Conventions à renouveler',
            value: String(data.filter((item) => item.status === 'RENEWAL').length),
            sub: data.find((item) => item.status === 'RENEWAL')?.statusLabel ?? ' ',
            tone: 'warning',
          },
        ]}
        actions={[
          // The Director imports a file of invoices (30/11/2026); the creditor is chosen on the page.
          ...(directs(user.role) ? [{ label: 'Importer', icon: 'upload' as const, iconOnly: true, href: '/debiteurs/import' }] : []),
          ...(canCreate
            ? [
                compact
                  ? { label: 'Nouveau créancier', icon: 'plus' as const, iconOnly: true, primary: true, kbd: 'N', href: '/creanciers/nouveau' }
                  : { label: 'Nouveau', primary: true, kbd: 'N', href: '/creanciers/nouveau' },
              ]
            : []),
        ]}
      />
      {/* The status bar of the application counts them. */}
      {data.length > 0 && !compact && (
        <>
          <div className={css.path}>
            {['Votre cabinet', `${data.length} créanciers`, `${sum('debtors')} débiteurs`, `${sum('invoices').toLocaleString('fr-FR')} factures`].map(
              (label, index) => (
                <span key={label} className={layout.inline}>
                  {index > 0 && (
                    <span aria-hidden className={layout.muted}>
                      →
                    </span>
                  )}
                  <span className={css.pathItem} data-rank={index}>
                    {label}
                  </span>
                </span>
              ),
            )}
          </div>
        </>
      )}
      <Toolbar
        main
        label="Filtrer les créanciers"
        placeholder="Créancier, SIREN, secteur…"
        query={query}
        onQuery={setQuery}
        // In the application the heads of the columns sort the list.
        {...(compact ? {} : { views: SORTS.map(([id, label]) => ({ label, selected: id === sort, pick: () => setSort(id) })), note: 'Trier par' })}
      />
      {state ? (
        <div className={layout.card}>
          <EtatListe {...state} />
        </div>
      ) : compact ? (
        <CreditorTable rows={pages.shown} year={figures?.year} />
      ) : (
        <section aria-label="Liste des créanciers" className={layout.grid}>
          {pages.shown.map((item) => (
            <Carte
              key={item.id}
              fill
              href={`/creanciers/${item.id}`}
              media={
                <span aria-hidden className={layout.initials} data-dark>
                  {item.initials}
                </span>
              }
              title={companyName(item.name)}
              // Under the name, the SIREN in place of the sector (03/12/2026); no SIRET since 05/12/2026.
              description={`SIREN ${sirenText(item.siren)}`}
              tools={<Badge label={item.statusLabel} tone={item.status === 'ACTIVE' ? 'success' : 'warning'} />}
              footer={`Honoraires ${item.fee} · ${fullName(item.owner)}`}
            >
              <div className={layout.stack}>
                <dl className={css.figures}>
                  {(
                    [
                      ['Débiteurs', item.debtors],
                      ['Factures impayées', item.invoices],
                      ['Encours confié', formatCents(item.outstanding, { decimals: 'never' })],
                      [figures ? `Recouvré ${figures.year}` : 'Recouvré cette année', formatCents(item.recovered, { decimals: 'never' })],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>
                        <Chiffre value={String(value)} />
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className={layout.tightStack}>
                  <span className={layout.between}>
                    <span className={layout.muted}>Taux de recouvrement</span>
                    <strong className={layout.num}>{item.rate} %</strong>
                  </span>
                  <Progression value={item.rate} tone="marine" size="md" label={`Taux de recouvrement de ${companyName(item.name)}`} />
                </div>
              </div>
            </Carte>
          ))}
        </section>
      )}
      {!state && pages.bar}
    </>
  );
}

const euros = (cents: number) => formatCents(cents, { decimals: 'never' });
/** Every creditor on one row in the desktop application (27/12/2026), what the cards of the web application say side by side. */
function CreditorTable({ rows, year }: { rows: CreditorListItem[]; year?: number }) {
  return (
    <Carte padding="none">
      <Tableau
        caption="Liste des créanciers"
        hideCaption
        opens="name"
        tight="fit"
        bordered={false}
        narrowCards="wide"
        rows={rows}
        rowId={(row) => row.id}
        columns={[
          {
            key: 'name',
            label: 'Créancier',
            sortValue: (row) => row.name,
            render: (row) => (
              <span className={layout.text}>
                <Link to={`/creanciers/${row.id}`} className={layout.strong}>
                  {companyName(row.name)}
                </Link>
                <span className={layout.hint}>
                  <TexteIdentifiants text={`SIREN ${sirenText(row.siren)}`} />
                </span>
              </span>
            ),
          },
          { key: 'debtors', label: 'Débiteurs', align: 'right', sortValue: (row) => row.debtors, value: (row) => row.debtors.toLocaleString('fr-FR') },
          {
            key: 'invoices',
            label: 'Factures impayées',
            align: 'right',
            sortValue: (row) => row.invoices,
            value: (row) => row.invoices.toLocaleString('fr-FR'),
          },
          {
            key: 'outstanding',
            label: 'Encours confié',
            align: 'right',
            sortValue: (row) => row.outstanding,
            value: (row) => ({ text: euros(row.outstanding), strong: true }),
          },
          {
            key: 'recovered',
            label: year ? `Recouvré ${year}` : 'Recouvré cette année',
            align: 'right',
            sortValue: (row) => row.recovered,
            value: (row) => euros(row.recovered),
          },
          {
            key: 'rate',
            label: 'Taux',
            sortValue: (row) => row.rate,
            render: (row) => (
              <span className={layout.inline} style={{ flexWrap: 'nowrap' }}>
                <Progression value={row.rate} tone="marine" size="md" label={`Taux de recouvrement de ${companyName(row.name)}`} layout={{ width: 64 }} />
                <strong className={layout.num} style={{ whiteSpace: 'nowrap' }}>
                  {row.rate} %
                </strong>
              </span>
            ),
          },
          { key: 'owner', label: 'Gestionnaire', sortValue: (row) => row.owner, value: (row) => ({ text: fullName(row.owner), sub: `Honoraires ${row.fee}` }) },
          { key: 'status', label: 'Mandat', render: (row) => <Badge label={row.statusLabel} tone={row.status === 'ACTIVE' ? 'success' : 'warning'} /> },
        ]}
      />
    </Carte>
  );
}
