import { creditorListItem, formatCents } from '@legarec/contracts';
import { Badge, EtatListe, PageHeader, Progression, Toolbar } from '@legarec/ui';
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
  const canCreate = user.role === 'DIRECTOR' || user.role === 'COLLECTION_MANAGER';
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<(typeof SORTS)[number][0]>('outstanding');
  const { data = [], isPending, error, refetch } = useApi(z.array(creditorListItem), '/creditors');
  const rows = data
    .filter((item) => matches(query, item.name, item.sector, item.siren))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, 'fr') : b[sort] - a[sort]));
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
  // Figures of the creditors listed, never typed here: the rate weighted by what each creditor entrusted, the mean fee.
  const entrusted = sum('outstanding');
  const meanRate = entrusted > 0 ? Math.round(data.reduce((total, item) => total + item.rate * item.outstanding, 0) / entrusted) : null;
  const fees = data.map((item) => Number.parseFloat(item.fee.replace(',', '.'))).filter((value) => Number.isFinite(value));
  const meanFee = fees.length > 0 ? (fees.reduce((total, value) => total + value, 0) / fees.length).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) : null;
  return (
    <>
      <PageHeader
        title="Créanciers"
        loading={isPending}
        statsLabel="Portefeuille des créanciers"
        description={
          isPending
            ? ' '
            : `${data.length} mandats actifs · ${sum('debtors')} débiteurs · ${sum('invoices').toLocaleString('fr-FR')} factures impayées confiées`
        }
        stats={[
          { label: 'Encours confié', value: formatCents(sum('outstanding')), sub: `${sum('invoices').toLocaleString('fr-FR')} factures` },
          { label: 'Recouvré en 2026', value: formatCents(sum('recovered')), sub: meanRate === null ? ' ' : `Taux moyen : ${meanRate} %`, tone: 'success' },
          { label: 'Commission moyenne', value: meanFee === null ? '—' : `${meanFee} % HT`, sub: 'sur les sommes encaissées' },
          {
            label: 'Conventions à renouveler',
            value: String(data.filter((item) => item.status === 'RENEWAL').length),
            sub: data.find((item) => item.status === 'RENEWAL')?.statusLabel ?? ' ',
            tone: 'warning',
          },
        ]}
        actions={[
          // The Director's import (30/11/2026): a creditor is chosen there.
          ...(user.role === 'DIRECTOR' ? [{ label: 'Importer des créances', href: '/debiteurs/import' }] : []),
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
          {rows.map((item) => (
            <article key={item.id} className={css.card}>
              <div className={css.head}>
                <span aria-hidden className={layout.initials} data-dark>
                  {item.initials}
                </span>
                <span className={`${layout.text} ${layout.grow}`}>
                  <Link to={`/creanciers/${item.id}`} className={layout.strong}>
                    {item.name}
                  </Link>
                  <span className={layout.muted}>{item.sector}</span>
                </span>
                <Badge label={item.statusLabel} tone={item.status === 'ACTIVE' ? 'success' : 'warning'} />
              </div>
              <dl className={css.figures}>
                {(
                  [
                    ['Débiteurs', item.debtors],
                    ['Factures impayées', item.invoices],
                    ['Encours confié', formatCents(item.outstanding)],
                    ['Recouvré 2026', formatCents(item.recovered)],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <div className={layout.tightStack}>
                <span className={layout.between}>
                  <span className={layout.muted}>Taux de recouvrement</span>
                  <strong className={layout.num}>{item.rate} %</strong>
                </span>
                <Progression value={item.rate} tone="marine" size="md" label={`Taux de recouvrement de ${item.name}`} />
              </div>
              <div className={css.foot}>
                <span className={layout.muted}>
                  Honoraires {item.fee} · {item.owner}
                </span>
                <Link to={`/creanciers/${item.id}`} className={layout.link} aria-label={`Portefeuille → ${item.name}`}>
                  Portefeuille →
                </Link>
              </div>
            </article>
          ))}
        </section>
      )}
    </>
  );
}
