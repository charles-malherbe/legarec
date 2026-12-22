import { companyName, creditorListItem, creditorFigures, formatCents, fullName, sirenText, directs } from '@legarec/contracts';
import { ligneCliquable, Badge, Chiffre, EtatListe, Identifiant, PageHeader, Progression, Toolbar, usePages } from '@legarec/ui';
import { useState } from 'react';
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
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<(typeof SORTS)[number][0]>('outstanding');
  const { data = [], isPending, error, refetch } = useApi(z.array(creditorListItem), '/creditors');
  // Rate, mean fee, mandates in force and year: computed by the API on what the person may read, never typed here.
  const { data: figures, isPending: figuresPending } = useApi(creditorFigures, '/creditors/figures');
  const recoveredLabel = figures ? `Recouvré en ${figures.year}` : 'Recouvré cette année';
  const rows = data
    .filter((item) => matches(query, item.name, item.sector, item.siren))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, 'fr') : b[sort] - a[sort]));
  const pages = usePages(rows, 'créanciers', 'Pagination des créanciers', [query, sort].join('|'));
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
        description={
          isPending || !figures
            ? ' '
            : `${figures.activeMandates} mandats actifs · ${sum('debtors')} débiteurs · ${sum('invoices').toLocaleString('fr-FR')} factures impayées confiées`
        }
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
          ...(directs(user.role) ? [{ label: 'Importer des créances', href: '/debiteurs/import' }] : []),
          ...(canCreate ? [{ label: '+ Nouveau créancier', primary: true, kbd: 'N', href: '/creanciers/nouveau' }] : []),
        ]}
      />
      {data.length > 0 && (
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
        label="Filtrer les créanciers"
        placeholder="Rechercher un créancier, SIREN, secteur…"
        query={query}
        onQuery={setQuery}
        views={SORTS.map(([id, label]) => ({ label, selected: id === sort, pick: () => setSort(id) }))}
        note="Trier par"
      />
      {state ? (
        <div className={layout.card}>
          <EtatListe {...state} />
        </div>
      ) : (
        <section aria-label="Liste des créanciers" className={layout.grid}>
          {pages.shown.map((item) => (
            <article key={item.id} className={css.card} {...ligneCliquable}>
              <div className={css.head}>
                <span aria-hidden className={layout.initials} data-dark>
                  {item.initials}
                </span>
                <span className={`${layout.text} ${layout.grow}`}>
                  <Link to={`/creanciers/${item.id}`} className={layout.strong} data-opens>
                    {companyName(item.name)}
                  </Link>
                  {/* Under the name, the SIREN in place of the sector (03/12/2026); no SIRET since 05/12/2026. */}
                  <span className={`${layout.muted} ${layout.num}`}>
                    SIREN <Identifiant value={sirenText(item.siren)} />
                  </span>
                </span>
                <Badge label={item.statusLabel} tone={item.status === 'ACTIVE' ? 'success' : 'warning'} />
              </div>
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
              <div className={css.foot}>
                <span className={layout.muted}>
                  Honoraires {item.fee} · {fullName(item.owner)}
                </span>
                <Link to={`/creanciers/${item.id}`} className={layout.link} aria-label={`Portefeuille → ${companyName(item.name)}`}>
                  Portefeuille →
                </Link>
              </div>
            </article>
          ))}
        </section>
      )}
      {!state && pages.bar}
    </>
  );
}
