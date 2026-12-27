import { companyName, creditorListItem, directs, type CreditorListItem } from '@legarec/contracts';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { z } from 'zod';
import { PagedList } from '../../features/PagedList';
import { count, euros } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { useUser } from '../../lib/session';
import { matches } from '../../lib/text';
import { Button, Chips, CARD_PADDING, css, SearchField, Txt } from '../../ui/kit';
import { useColors } from '../../ui/theme';
import { useEvenCard } from '../../ui/even';

const creditorList = z.array(creditorListItem);
type Sort = 'outstanding' | 'rate' | 'name';
const SORTS: { value: Sort; label: string }[] = [
  { value: 'outstanding', label: 'Par encours' },
  { value: 'rate', label: 'Par taux' },
  { value: 'name', label: 'Par nom' },
];
export default function Creditors() {
  const user = useUser();
  const canCreate = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('outstanding');
  const { data, isPending, isRefetching, error, refetch } = useApi(creditorList, '/creditors');
  const items = useMemo(
    () =>
      (data ?? [])
        .filter((item) => matches(query, `${item.name} ${item.siren} ${item.sector}`))
        .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, 'fr') : b[sort] - a[sort])),
    [data, query, sort],
  );
  return (
    <PagedList
      items={items}
      pending={isPending}
      error={error}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      empty={query ? { title: 'Aucun résultat', text: 'Vérifiez l’orthographe, ou cherchez par SIREN.' } : { title: 'Aucun créancier' }}
      row={(item) => <CreditorLine item={item} />}
      header={
        <View style={{ paddingVertical: 12, gap: 10 }}>
          <View style={{ paddingHorizontal: 16, gap: 10 }}>
            <SearchField value={query} onChange={setQuery} placeholder="Créancier, SIREN, secteur…" />
            {canCreate && <Button look="secondary" label="Nouveau créancier" onPress={() => router.push('/creanciers/nouveau')} />}
          </View>
          <Chips label="Trier les créanciers" value={sort} onChange={setSort} choices={SORTS} />
          {data && (
            <Txt kind="small" style={{ paddingHorizontal: 16 }}>
              {count(items.length)} créancier{items.length > 1 ? 's' : ''}
            </Txt>
          )}
        </View>
      }
    />
  );
}

function CreditorLine({ item }: { item: CreditorListItem }) {
  const colors = useColors();
  const { outer, inner } = useEvenCard(2 * CARD_PADDING);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${companyName(item.name)}, encours ${euros(item.outstanding)}`}
      onPress={() => router.push({ pathname: '/creanciers/[id]', params: { id: item.id } })}
      android_ripple={{ color: colors['surface-3'] }}
      style={[css.card, { backgroundColor: colors.surface, borderColor: colors.border }, outer]}
    >
      <View {...inner} style={{ gap: 6 }}>
        <View style={css.between}>
          <Txt kind="strong" short style={css.grow}>
            {companyName(item.name)}
          </Txt>
          <Txt kind="strong">{euros(item.outstanding)}</Txt>
        </View>
        <Txt kind="small" short>
          {item.sector} · {count(item.debtors)} débiteurs · {count(item.invoices)} factures
        </Txt>
        <Txt kind="small" short>
          Recouvré {euros(item.recovered)} · {item.rate} %
        </Txt>
      </View>
    </Pressable>
  );
}
