import { searchHit, type SearchResult } from '@legarec/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { z } from 'zod';
import { screensFor } from '../lib/access';
import { api } from '../lib/api';
import { useShell } from '../lib/data';
import { open } from '../lib/open';
import { useUser } from '../lib/session';
import { useDebounced } from '../lib/useDebounced';
import { Card, css, Empty, Failure, Icon, Loading, Row, SearchField, Txt } from '../ui/kit';
import type { IconName } from '../ui/icons';

const KINDS: Record<SearchResult['kind'], { title: string; icon: IconName }> = {
  DEBTOR: { title: 'Débiteurs', icon: 'users' },
  CREDITOR: { title: 'Créanciers', icon: 'building' },
  INVOICE: { title: 'Factures', icon: 'file' },
};
const hits = z.array(searchHit);
export default function Search() {
  const [typed, setTyped] = useState('');
  const query = useDebounced(typed.trim());
  const asked = query.length >= 2;
  // In the body: a name or a SIRET stays out of the address.
  const { data, isFetching, error, refetch } = useQuery({
    queryKey: ['/search', query],
    queryFn: ({ signal }) => api(hits, '/search', { method: 'POST', body: { query }, signal }),
    enabled: asked,
  });
  const screens = screensFor(useUser(), query);
  const recent = useShell().data?.recentCases ?? [];
  return (
    <ScrollView contentContainerStyle={css.page} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <SearchField autoFocus value={typed} onChange={setTyped} placeholder="Débiteur, SIRET, n° de facture…" />
      {screens.length > 0 && (
        <Card title="Pages">
          <View>
            {screens.map(({ path, label }, index) => (
              <Row key={path} last={index === screens.length - 1} onPress={() => open(path)}>
                <Txt kind="strong">{label}</Txt>
              </Row>
            ))}
          </View>
        </Card>
      )}
      {!asked ? (
        recent.length > 0 ? (
          <Hits title="Derniers dossiers ouverts" items={recent} />
        ) : (
          <Empty
            icon="search"
            title="Que cherchez-vous ?"
            text="Un nom, un SIRET, un SIREN, une référence de dossier, un numéro de facture, ou le numéro de téléphone de la personne qui vous appelle."
          />
        )
      ) : error ? (
        <Failure error={error} onRetry={() => void refetch()} />
      ) : !data ? (
        isFetching && <Loading />
      ) : data.length === 0 ? (
        screens.length === 0 && (
          <Empty title="Aucun résultat" text="Vérifiez l’orthographe, ou cherchez par SIRET, numéro de facture ou numéro de téléphone entier." />
        )
      ) : (
        (Object.keys(KINDS) as SearchResult['kind'][]).map((kind) => {
          const items = data.filter((hit) => hit.kind === kind);
          return items.length > 0 && <Hits key={kind} title={KINDS[kind].title} items={items} />;
        })
      )}
    </ScrollView>
  );
}

const Hits = ({ title, items }: { title: string; items: SearchResult[] }) => (
  <Card title={title}>
    <View>
      {items.map((hit, index) => (
        <Row key={hit.id} last={index === items.length - 1} onPress={() => open(hit.href)} label={`${hit.title}. ${hit.sub}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Icon name={KINDS[hit.kind].icon} />
            <View style={css.grow}>
              <Txt kind="strong">{hit.title}</Txt>
              <Txt kind="small">{hit.sub}</Txt>
            </View>
          </View>
        </Row>
      ))}
    </View>
  </Card>
);
