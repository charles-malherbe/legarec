import { companyName, creditorListItem, type CreditorListItem } from '@legarec/contracts';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { z } from 'zod';
import { PagedList } from '../../features/PagedList';
import { count, euros } from '../../lib/cases';
import { useApi } from '../../lib/data';
import { matches } from '../../lib/text';
import { css, SearchField, Txt } from '../../ui/kit';
import { useColors } from '../../ui/theme';

const creditorList = z.array(creditorListItem);
export default function Creditors() {
  const [query, setQuery] = useState('');
  const { data, isPending, isRefetching, error, refetch } = useApi(creditorList, '/creditors');
  const items = useMemo(() => (data ?? []).filter((item) => matches(query, `${item.name} ${item.siren} ${item.sector}`)), [data, query]);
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
        <View style={{ padding: 16, paddingTop: 12, gap: 10 }}>
          <SearchField value={query} onChange={setQuery} placeholder="Créancier, SIREN, secteur…" />
          {data && (
            <Txt kind="small">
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${companyName(item.name)}, encours ${euros(item.outstanding)}`}
      onPress={() => router.push({ pathname: '/creanciers/[id]', params: { id: item.id } })}
      android_ripple={{ color: colors['surface-3'] }}
      style={[css.card, { gap: 6, backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <View style={css.between}>
        <Txt kind="strong" lines={2} style={css.grow}>
          {companyName(item.name)}
        </Txt>
        <Txt kind="strong">{euros(item.outstanding)}</Txt>
      </View>
      <Txt kind="small">
        {item.sector} · {count(item.debtors)} débiteurs · {count(item.invoices)} factures
      </Txt>
      <Txt kind="small">
        Recouvré {euros(item.recovered)} · {item.rate} %
      </Txt>
    </Pressable>
  );
}
