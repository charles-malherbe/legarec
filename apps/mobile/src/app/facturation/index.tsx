import {
  billingData,
  billingPeriodDays,
  BILLING_PERIODS_BACK,
  billingStatistics,
  companyName,
  creditNotesData,
  todayInParis,
  type BillingPeriod,
} from '@legarec/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { creditNoteRows, documentRows, focusOptions, inFocus, KINDS, PERIODS, type BillingRow, type Focus, type Kind } from '../../features/billing/billing';
import { BillingLine, DraftSheet } from '../../features/billing/BillingLine';
import { Statistics } from '../../features/billing/Statistics';
import { Allowed, ForDirector } from '../../features/Page';
import { PagedList } from '../../features/PagedList';
import { StepBar } from '../../features/PeriodBar';
import { api } from '../../lib/api';
import { useApi } from '../../lib/data';
import { capital } from '../../lib/days';
import { counted } from '../../lib/groups';
import { matches } from '../../lib/text';
import { Select } from '../../ui/forms';
import { Button, Chips, Failure, Loading, SearchField, Txt } from '../../ui/kit';

const NO_FILTER = { client: 'all', status: 'all', focus: 'all' as Focus | 'all' };

export default function BillingPage() {
  return (
    <Allowed path="/facturation">
      <Billing />
    </Allowed>
  );
}

function Billing() {
  const [{ period, back }, setPeriod] = useState<{ period: BillingPeriod; back: number }>({ period: 'year', back: 0 });
  const path = `/billing/statistics?period=${period}&back=${back}`;
  // The figures of the former period stay while those of the next one are read, rather than the page jumping.
  const statistics = useQuery({ queryKey: [path], queryFn: ({ signal }) => api(billingStatistics, path, { signal }), placeholderData: keepPreviousData });
  const { data, error, isPending, isRefetching, refetch } = useApi(billingData, '/billing');
  const credits = useApi(creditNotesData, '/credit-notes');
  const [kind, setKind] = useState<Kind>('INVOICE');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(NO_FILTER);
  const [draft, setDraft] = useState<BillingRow | null>(null);
  const today = todayInParis();
  const all = [...documentRows(data), ...creditNoteRows(credits.data)];
  const ofKind = all.filter((row) => row.kind === kind);
  const { client, status, focus } = filters;
  const figures = statistics.data;
  const rows = ofKind.filter(
    (row) =>
      (focus === 'all' || kind !== 'INVOICE' || (!!figures && !!row.document && inFocus(row.document, focus, figures, today))) &&
      (client === 'all' || row.client === client) &&
      (status === 'all' || row.status === status) &&
      matches(query, `${row.number} ${row.client} ${row.idLine} ${row.subject}`),
  );
  const shown = kind === 'CREDIT_NOTE' ? credits : { isPending, error: data ? null : error };
  const move = (next: { period?: BillingPeriod; back?: number }) => {
    setPeriod({ period, back: 0, ...next });
    // The invoices of another period are no longer those of the figure.
    if (focus === 'issued' || focus === 'settled') setFilters({ ...filters, focus: 'all' });
  };
  const refresh = () => {
    void refetch();
    void credits.refetch();
    void statistics.refetch();
  };
  const options = (values: string[], every: string, text: (value: string) => string) => [
    { value: 'all', label: every },
    ...[...new Set(values)].map((value) => ({ value, label: text(value) })),
  ];
  const header = (
    <View style={{ paddingVertical: 12, gap: 12 }}>
      <View style={{ paddingHorizontal: 16 }}>
        <ForDirector />
      </View>
      <Chips label="Période" value={period} choices={PERIODS} onChange={(next) => move({ period: next })} />
      <StepBar
        label={capital(billingPeriodDays(period, back, today).label)}
        before="Période précédente"
        after="Période suivante"
        onStep={(step) => move({ back: Math.min(Math.max(back - step, 0), BILLING_PERIODS_BACK) })}
        onToday={back > 0 ? () => move({ back: 0 }) : undefined}
      />
      <View style={{ paddingHorizontal: 16, gap: 16 }}>
        {figures ? (
          <Statistics
            data={figures}
            onCreditor={(name) => {
              setKind('INVOICE');
              setQuery('');
              setFilters({ ...NO_FILTER, client: name });
            }}
          />
        ) : statistics.error ? (
          <Failure error={statistics.error} onRetry={() => void statistics.refetch()} />
        ) : (
          <Loading />
        )}
        <Button
          icon="plus"
          label="Créer depuis un modèle"
          onPress={() => router.push(kind === 'CREDIT_NOTE' ? '/facturation/avoir' : { pathname: '/facturation/nouveau', params: { type: kind } })}
        />
        <SearchField value={query} onChange={setQuery} placeholder="N°, client, SIREN…" />
      </View>
      <Chips
        label="Type de document"
        value={kind}
        choices={KINDS.map((item) => ({ ...item, count: all.filter((row) => row.kind === item.value).length }))}
        onChange={(next) => {
          setKind(next);
          setFilters({ ...filters, status: 'all', focus: 'all' });
        }}
      />
      <View style={{ paddingHorizontal: 16, gap: 12 }}>
        {kind === 'INVOICE' && figures && (
          <Select label="Afficher" value={focus} options={focusOptions(figures)} onChange={(next) => setFilters({ ...filters, focus: next })} />
        )}
        <Select
          label="Client"
          value={client}
          // The creditor of a figure stays in the list, even without a document of this type.
          options={options([...(client === 'all' ? [] : [client]), ...ofKind.map((row) => row.client)], 'Tous les clients', companyName)}
          onChange={(next) => setFilters({ ...filters, client: next })}
        />
        <Select
          label="Statut"
          value={status}
          options={options(
            ofKind.map((row) => row.status),
            'Tous les statuts',
            (value) => value,
          )}
          onChange={(next) => setFilters({ ...filters, status: next })}
        />
        <Txt kind="small">{counted(rows.length, 'document')}</Txt>
      </View>
    </View>
  );
  return (
    <>
      <PagedList
        items={rows}
        header={header}
        row={(row) => (
          <BillingLine
            row={row}
            onPress={() => (row.draft || row.creditDraft ? setDraft(row) : router.push({ pathname: '/facturation/[id]', params: { id: row.id } }))}
          />
        )}
        pending={shown.isPending}
        error={shown.error}
        refreshing={isRefetching}
        onRefresh={refresh}
        empty={
          query.trim()
            ? { title: 'Aucun résultat', text: 'Vérifiez l’orthographe, ou cherchez par numéro SIRET, SIREN ou de facture.' }
            : kind === 'CREDIT_NOTE'
              ? { title: 'Aucun avoir', text: 'Un avoir se crée depuis une facture émise, avec le bouton « Avoir ».' }
              : { title: 'Aucun document', text: 'Créez une facture, un devis ou un contrat depuis un modèle.' }
        }
      />
      {draft && <DraftSheet row={draft} onClose={() => setDraft(null)} />}
    </>
  );
}
