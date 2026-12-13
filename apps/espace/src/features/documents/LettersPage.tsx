import { caseExchangeList, DELIVERY_LABELS, IMPORTED_LETTER_LABEL, importsLetters, type CaseExchangeItem } from '@legarec/contracts';
import { Badge, Bouton, PageHeader, Pagination, Tableau, Toolbar } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useDebouncedValue } from '@mantine/hooks';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../app/api';
import { useCreditorScope } from '../../app/creditorScope';
import { useCurrentUser } from '../../app/session';
import { listState } from '../../shared/listState';
import { CHANNEL, DELIVERY } from '../cases/exchangeBadges';
import { followEvery, ImportAsk, PendingImports, useUnmatch } from './LetterImports';

/** The states a paper letter goes through, as the filter « Statut » names them. */
const STATES = ['all', 'QUEUED', 'SENT', 'DELIVERED', 'ACKNOWLEDGED', 'UNDELIVERED', 'UNCERTAIN', 'FAILED'] as const;
const KINDS = [
  ['POSTAL', 'Tous'],
  ['LETTER', 'Courriers simples'],
  ['REGISTERED_LETTER', 'LRAR'],
] as const;
const PERIODS = [
  ['30', '30 derniers jours'],
  ['90', '90 derniers jours'],
  ['365', '12 derniers mois'],
  ['all', 'Depuis le début'],
] as const;

const ASK_PANEL = 'importer-mysendingbox';

/**
 * « Suivi des courriers » (13/12/2026): the paper letters, simple and registered, sent through MySendingBox for all the
 * cases the account reads, with what MySendingBox and La Poste said of each. The API decides which cases. The Director, the
 * manager and the Developer for the Director also import those sent outside Legarec, and match them with their cases.
 */
export function LettersPage() {
  const scope = useCreditorScope();
  const imports = importsLetters(useCurrentUser());
  const unmatch = useUnmatch();
  const [asking, setAsking] = useState(false);
  // An import asked: the page reads again for a few minutes what the worker found.
  const [askedAt, setAskedAt] = useState<number | null>(null);
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('POSTAL');
  const [state, setState] = useState<(typeof STATES)[number]>('all');
  const [period, setPeriod] = useState<(typeof PERIODS)[number][0]>('90');
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query, 250);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const params = new URLSearchParams({ creditor: scope.id, channel: kind, direction: 'OUT', state, period, page: String(page), size: String(size) });
  const path = `/cases/exchanges?${params}`;
  const { data, isPending, error, refetch } = useQuery({
    queryKey: [path, search],
    queryFn: () => api(caseExchangeList, path, { method: 'POST', body: { query: search } }),
    placeholderData: keepPreviousData,
    refetchInterval: followEvery(askedAt),
  });
  const reset =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };
  const rows = data?.items ?? [];
  return (
    <>
      <PageHeader
        title="Suivi des courriers"
        description="Courriers simples et LRAR envoyés par MySendingBox · statut de La Poste, numéro de suivi et accusé de réception"
        actions={
          imports
            ? [{ label: 'Importer depuis MySendingBox', icon: 'download', expanded: asking, controls: ASK_PANEL, onPress: () => setAsking((value) => !value) }]
            : []
        }
      />
      {imports && asking && <ImportAsk id={ASK_PANEL} onClose={() => setAsking(false)} onAsked={() => setAskedAt(Date.now())} />}
      <Toolbar
        label="Filtrer les courriers"
        placeholder="Débiteur, référence, numéro de suivi…"
        query={query}
        onQuery={reset(setQuery)}
        tabs={KINDS.map(([id, label]) => ({ label, selected: kind === id, pick: () => reset(setKind)(id) }))}
        tabsLabel="Type de courrier"
        filters={[
          {
            label: 'Statut',
            value: state,
            options: STATES.map((value) => ({ value, label: value === 'all' ? 'Tous les statuts' : DELIVERY_LABELS[value] })),
            onChange: (value) => reset(setState)(value as (typeof STATES)[number]),
          },
          {
            label: 'Période',
            value: period,
            options: PERIODS.map(([value, label]) => ({ value, label })),
            onChange: (value) => reset(setPeriod)(value as (typeof PERIODS)[number][0]),
          },
        ]}
      />
      {imports && <PendingImports followedSince={askedAt} />}
      <Tableau<CaseExchangeItem>
        caption="Courriers envoyés"
        hideCaption
        rows={rows}
        rowId={(row) => row.id}
        narrowCards
        state={listState({
          pending: isPending,
          error: !!error,
          count: rows.length,
          query: search,
          empty: 'Aucun courrier sur la période',
          emptyText: 'Les courriers et LRAR envoyés depuis les dossiers apparaissent ici, avec leur suivi.',
          noResultText: 'Essayez un autre nom, une référence ou un numéro de suivi.',
          errorTitle: 'Les courriers n’ont pas pu être chargés',
          onRetry: () => void refetch(),
          onClear: () => setQuery(''),
        })}
        columns={[
          { key: 'date', label: 'Date', value: (row) => row.date },
          {
            key: 'debtor',
            label: 'Débiteur',
            render: (row) => (
              <span className={layout.text}>
                <Link className={layout.link} to={`/debiteurs/${row.caseId}?onglet=echanges`}>
                  {row.debtor}
                </Link>
                <span className={layout.hint}>
                  {row.reference} · {row.creditor}
                </span>
              </span>
            ),
          },
          {
            key: 'kind',
            label: 'Type',
            render: (row) => (
              <span className={layout.inline}>
                <Badge label={CHANNEL[row.channel].label} tone={CHANNEL[row.channel].tone} />
                {row.imported && <Badge label={IMPORTED_LETTER_LABEL} tone="neutral" variant="outline" />}
              </span>
            ),
          },
          {
            key: 'title',
            label: 'Courrier',
            value: (row) => row.title,
            render: (row) =>
              row.importId ? (
                <span className={layout.text}>
                  {row.title}
                  <span>
                    <Bouton
                      variant="secondary"
                      size="xs"
                      label="Dissocier"
                      ariaLabel={`Dissocier du dossier ${row.debtor} : courrier du ${row.date}`}
                      onPress={() => void unmatch(row)}
                    />
                  </span>
                </span>
              ) : (
                row.title
              ),
          },
          {
            key: 'delivery',
            label: 'Statut',
            render: (row) => (row.delivery ? <Badge label={DELIVERY_LABELS[row.delivery]} tone={DELIVERY[row.delivery]} /> : '—'),
          },
          { key: 'tracking', label: 'N° de suivi', value: (row) => row.tracking ?? '—' },
        ]}
      />
      {data && data.total > size && (
        <Pagination total={data.total} page={page} size={size} unit="courriers" label="Pagination des courriers" onPage={setPage} onSize={reset(setSize)} />
      )}
      {data?.limited && <p className={layout.hint}>Liste limitée aux envois les plus récents : choisissez une période plus courte ou un filtre.</p>}
    </>
  );
}
