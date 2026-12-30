import { useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useState } from 'react';
import { View } from 'react-native';
import { useDebounced } from '../../lib/useDebounced';
import { Failure, Loading, Row, SearchField, Txt } from '../../ui/kit';

export interface ChosenCase {
  id: string;
  debtor: string;
  creditor: string;
  reference: string;
  identifier?: string;
}
const SHOWN = 8;

export function CaseRows({ items, onPick }: { items: ChosenCase[]; onPick: (item: ChosenCase) => void }) {
  return (
    <View>
      {items.map((item, index) => (
        <Row key={item.id} last={index === items.length - 1} label={`Rattacher à ${item.debtor}, ${item.reference}`} onPress={() => onPick(item)}>
          <Txt kind="strong">{item.debtor}</Txt>
          <Txt kind="small">{[item.identifier, item.creditor, item.reference].filter(Boolean).join(' · ')}</Txt>
        </Row>
      ))}
    </View>
  );
}
/** A case found by its debtor, its SIRET or its reference: what is typed goes in the body of the request, never in the address. */
export function CaseChoice(props: {
  name: string;
  read: (query: string, signal: AbortSignal) => Promise<ChosenCase[]>;
  onPick: (item: ChosenCase) => void;
  /** The cases are on the page: the time to bring them above the keyboard. */
  onFound?: () => void;
}) {
  const { name, read, onPick } = props;
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim());
  const { data, error, refetch } = useQuery({ queryKey: [name, search], queryFn: ({ signal }) => read(search, signal), enabled: search.length > 1 });
  const found = useEffectEvent(() => props.onFound?.());
  useEffect(() => {
    if (data) found();
  }, [data]);
  return (
    <>
      <SearchField value={query} onChange={setQuery} placeholder="Débiteur, SIRET ou référence" />
      <Txt kind="small">Parmi les dossiers sur lesquels vous agissez.</Txt>
      {search.length > 1 &&
        (!data ? (
          error ? (
            <Failure error={error} onRetry={() => void refetch()} />
          ) : (
            <Loading />
          )
        ) : data.length === 0 ? (
          <Txt color="text-2">Aucun dossier sur lequel vous agissez ne correspond à cette recherche.</Txt>
        ) : (
          <>
            <CaseRows items={data.slice(0, SHOWN)} onPick={onPick} />
            {data.length > SHOWN && <Txt kind="small">{data.length} dossiers correspondent : précisez la recherche.</Txt>}
          </>
        ))}
    </>
  );
}
