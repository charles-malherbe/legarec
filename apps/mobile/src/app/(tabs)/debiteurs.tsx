import { caseList, fullName, type CaseFilter, type CaseListItem } from '@legarec/contracts';
import { router } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { PagedList } from '../../features/PagedList';
import { count, debtorName, euros, late, STATUS_TONE } from '../../lib/cases';
import { usePages } from '../../lib/data';
import { useUser } from '../../lib/session';
import { useDebounced } from '../../lib/useDebounced';
import { Badge, Chips, css, SearchField, Txt } from '../../ui/kit';
import { useColors } from '../../ui/theme';

const FILTERS: { value: CaseFilter; label: string }[] = [
  { value: 'all', label: 'Tous' },
  { value: 'overdue', label: 'En retard' },
  { value: 'reminder', label: 'En relance' },
  { value: 'promise', label: 'Promesse / échéancier' },
  { value: 'dispute', label: 'Contestés / bloqués' },
  { value: 'settled', label: 'Réglés' },
];

export default function Cases() {
  const user = useUser();
  const [status, setStatus] = useState<CaseFilter>('all');
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const list = usePages(caseList, '/cases/search', { creditor: 'all', status, age: 'all', officer: 'all' }, search);
  const first = list.data?.pages[0];
  // A case that moved between two pages would be there twice.
  const items = useMemo(() => [...new Map(list.data?.pages.flatMap((page) => page.items).map((item) => [item.id, item])).values()], [list.data]);
  const filters =
    user.role === 'COLLECTION_MANAGER' && first?.counts.unassigned ? [...FILTERS, { value: 'unassigned' as const, label: 'Sans gestionnaire' }] : FILTERS;
  return (
    <PagedList
      items={items}
      pending={list.isPending}
      error={list.error}
      refreshing={list.isRefetching && !list.isFetchingNextPage && !list.isPlaceholderData}
      more={list.isFetchingNextPage}
      onMore={() => {
        if (list.hasNextPage && !list.isFetching) void list.fetchNextPage();
      }}
      onRefresh={() => void list.refetch()}
      empty={
        search
          ? { title: 'Aucun résultat', text: 'Vérifiez l’orthographe, ou cherchez par SIRET, SIREN ou numéro de facture.' }
          : { title: 'Aucun débiteur dans ce statut' }
      }
      row={(item) => <CaseLine item={item} />}
      header={
        <View style={{ paddingTop: 12, paddingBottom: 12, gap: 10 }}>
          <View style={{ paddingHorizontal: 16 }}>
            <SearchField value={query} onChange={setQuery} placeholder="Débiteur, SIRET, n° de facture…" />
          </View>
          <Chips label="Statut" value={status} onChange={setStatus} choices={filters.map((item) => ({ ...item, count: first?.counts[item.value] }))} />
          {first && (
            <Txt kind="small" style={{ paddingHorizontal: 16 }}>
              {count(first.total)} débiteur{first.total > 1 ? 's' : ''} · encours du portefeuille {euros(first.stats.outstanding)}
            </Txt>
          )}
        </View>
      }
    />
  );
}

const CaseLine = memo(function CaseLine({ item }: { item: CaseListItem }) {
  const colors = useColors();
  const name = debtorName(item);
  const delay = late(item.daysLate);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, euros(item.amount), item.statusLabel, delay].filter(Boolean).join(', ')}
      onPress={() => router.push({ pathname: '/debiteurs/[id]', params: { id: item.id } })}
      android_ripple={{ color: colors['surface-3'] }}
      style={[css.card, { gap: 6, backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={css.between}>
        <Txt kind="strong" lines={2} style={css.grow}>
          {name}
        </Txt>
        <Txt kind="strong">{euros(item.amount)}</Txt>
      </View>
      <Txt kind="small">
        {item.reference} · {item.creditor}
      </Txt>
      <View style={css.wrap}>
        <Badge label={item.statusLabel} tone={STATUS_TONE[item.status]} />
        {item.companyCeased && <Badge label="Entreprise cessée" tone="danger" />}
        {delay && <Txt kind="small">{delay}</Txt>}
        <Txt kind="small">{item.officer ? fullName(item.officer) : 'À attribuer'}</Txt>
      </View>
    </Pressable>
  );
});
