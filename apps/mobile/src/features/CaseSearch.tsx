import { companyName, searchHit, type SearchResult } from '@legarec/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { z } from 'zod';
import { api } from '../lib/api';
import { useDebounced } from '../lib/useDebounced';
import { failureText } from '../ui/feedback';
import { Problem, Row, SearchField, Txt } from '../ui/kit';

const hits = z.array(searchHit);
/** A case found as one types, asked in the body: a name stays out of the address. `hint`: what choosing one does. */
export function CaseSearch({ hint, onPick }: { hint: string; onPick: (hit: SearchResult) => void }) {
  const [typed, setTyped] = useState('');
  const query = useDebounced(typed.trim());
  const asked = query.length >= 2;
  const { data, error } = useQuery({
    queryKey: ['/search', query],
    queryFn: ({ signal }) => api(hits, '/search', { method: 'POST', body: { query }, signal }),
    enabled: asked,
  });
  const debtors = asked ? data?.filter((hit) => hit.kind === 'DEBTOR') : undefined;
  return (
    <>
      <SearchField value={typed} onChange={setTyped} placeholder="Débiteur, SIRET, référence…" />
      {asked && error ? <Problem text={failureText(error)} /> : null}
      {debtors?.length === 0 && <Txt color="text-2">Aucun dossier.</Txt>}
      <View>
        {debtors?.map((hit, index) => (
          <Row key={hit.id} label={`${companyName(hit.title)}. ${hit.sub}`} hint={hint} last={index === debtors.length - 1} onPress={() => onPick(hit)}>
            <Txt kind="strong">{companyName(hit.title)}</Txt>
            <Txt kind="small">{hit.sub}</Txt>
          </Row>
        ))}
      </View>
    </>
  );
}
