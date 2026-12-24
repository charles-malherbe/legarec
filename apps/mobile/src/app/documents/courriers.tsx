import {
  caseExchangeList,
  DELIVERY_GROUP_LABELS,
  DELIVERY_GROUPS,
  DELIVERY_LABELS,
  IMPORTED_LETTER_LABEL,
  importsLetters,
  type CaseExchangeItem,
  type CaseExchangeList,
  type DeliveryGroup,
} from '@legarec/contracts';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { LetterImports, useUnmatch } from '../../features/documents/LetterImports';
import { documentPath, useOpenDocument } from '../../features/documents/useDocuments';
import { PagedList } from '../../features/PagedList';
import { count } from '../../lib/cases';
import { usePages } from '../../lib/data';
import { openFile } from '../../lib/files';
import { useUser } from '../../lib/session';
import { useDebounced } from '../../lib/useDebounced';
import { failureText, Sheet, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Badge, Button, Card, Chips, css, SearchField, Stat, Txt } from '../../ui/kit';
import type { Tone } from '../../ui/theme';

type State = 'all' | 'ON_THE_WAY' | 'ARRIVED' | 'TO_CHECK' | 'QUEUED' | 'SENT' | 'DELIVERED' | 'ACKNOWLEDGED' | 'UNDELIVERED' | 'UNCERTAIN' | 'FAILED';
const GROUPS = ['ON_THE_WAY', 'ARRIVED', 'TO_CHECK'] as const satisfies readonly DeliveryGroup[];
const SINGLE = ['QUEUED', 'SENT', 'DELIVERED', 'ACKNOWLEDGED', 'UNDELIVERED', 'UNCERTAIN', 'FAILED'] as const;
const STATES: { value: State; label: string }[] = [
  { value: 'all', label: 'Tous les statuts' },
  ...GROUPS.map((value) => ({ value, label: DELIVERY_GROUP_LABELS[value] })),
  ...SINGLE.map((value) => ({ value, label: DELIVERY_LABELS[value] })),
];
const KINDS = [
  { value: 'POSTAL', label: 'Tous' },
  { value: 'LETTER', label: 'Courriers simples' },
  { value: 'REGISTERED_LETTER', label: 'LRAR' },
];
const PERIODS = [
  { value: '30', label: '30 derniers jours' },
  { value: '90', label: '90 derniers jours' },
  { value: '365', label: '12 derniers mois' },
  { value: 'all', label: 'Depuis le début' },
];
const DELIVERY: Record<NonNullable<CaseExchangeItem['delivery']>, Tone> = {
  QUEUED: 'neutral',
  SENT: 'neutral',
  UNCERTAIN: 'warning',
  DELIVERED: 'info',
  UNDELIVERED: 'danger',
  COMPLAINED: 'danger',
  ACKNOWLEDGED: 'success',
  FAILED: 'danger',
};
const sum = (counts: CaseExchangeList['counts'] | undefined, group: DeliveryGroup | 'all') =>
  Object.entries(counts ?? {}).reduce(
    (total, [state, some]) => total + (group === 'all' || (DELIVERY_GROUPS[group] as readonly string[]).includes(state) ? some : 0),
    0,
  );

/** « Suivi des courriers » (13/12/2026): the paper letters sent for the cases one reads, with what La Poste said of each. */
export default function Letters() {
  const imports = importsLetters(useUser());
  const toast = useToast();
  const unmatch = useUnmatch();
  const files = useOpenDocument();
  const [channel, setChannel] = useState('POSTAL');
  const [filters, setFilters] = useState<{ state: State; period: string }>({ state: 'all', period: '90' });
  const [query, setQuery] = useState('');
  const [panel, setPanel] = useState<'filters' | 'imports' | null>(null);
  const [exporting, setExporting] = useState(false);
  const search = useDebounced(query.trim());
  const asked = { creditor: 'all', channel, direction: 'OUT', ...filters };
  const list = usePages(caseExchangeList, '/cases/exchanges', asked, search);
  const first = list.data?.pages[0];
  const items = useMemo(() => [...new Map(list.data?.pages.flatMap((page) => page.items).map((item) => [item.id, item])).values()], [list.data]);
  const toCheck = sum(first?.counts, 'TO_CHECK');
  const exportList = async () => {
    setExporting(true);
    try {
      await openFile(`/cases/exchanges/export?${new URLSearchParams(asked).toString()}`, { query: search });
    } catch (error) {
      toast({ tone: 'danger', message: failureText(error) });
    } finally {
      setExporting(false);
    }
  };
  return (
    <>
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
            ? { title: 'Aucun résultat', text: 'Essayez un autre nom, une référence ou un numéro de suivi.' }
            : { title: 'Aucun courrier sur la période', text: 'Les courriers envoyés depuis les dossiers apparaissent ici, avec leur suivi.' }
        }
        header={
          <View style={{ paddingVertical: 12, gap: 12 }}>
            <View style={{ paddingHorizontal: 16, gap: 12 }}>
              {first && (
                <View style={[css.wrap, { alignItems: 'stretch' }]}>
                  <Stat label="Courriers" value={count(sum(first.counts, 'all'))} />
                  <Stat label="En cours d’acheminement" value={count(sum(first.counts, 'ON_THE_WAY'))} />
                  <Stat label="Distribués" value={count(sum(first.counts, 'ARRIVED'))} tone="success" />
                  <Stat label="À vérifier" value={count(toCheck)} tone={toCheck ? 'danger' : undefined} />
                </View>
              )}
              <SearchField value={query} onChange={setQuery} placeholder="Débiteur, référence, n° de suivi…" />
              <View style={css.wrap}>
                <Button look="secondary" icon="settings" label="Filtres" style={css.grow} onPress={() => setPanel('filters')} />
                <Button look="secondary" icon="download" label="Exporter" busy={exporting} style={css.grow} onPress={() => void exportList()} />
              </View>
              {imports && <Button look="secondary" icon="inbox" label="Courriers de MySendingBox" onPress={() => setPanel('imports')} />}
            </View>
            <Chips label="Type de courrier" value={channel} onChange={setChannel} choices={KINDS} />
            {first?.limited && (
              <Txt kind="small" style={{ paddingHorizontal: 16 }}>
                Liste limitée aux envois les plus récents : choisissez une période plus courte ou un filtre.
              </Txt>
            )}
          </View>
        }
        row={(item) => (
          <Card>
            <View style={css.between}>
              <Txt kind="strong" style={css.grow}>
                {item.debtor}
              </Txt>
              {item.delivery && <Badge label={DELIVERY_LABELS[item.delivery]} tone={DELIVERY[item.delivery]} />}
            </View>
            <Txt>{item.title}</Txt>
            <Txt kind="small">
              {[item.date, item.channel === 'REGISTERED_LETTER' ? 'LRAR' : 'Courrier simple', item.imported && IMPORTED_LETTER_LABEL]
                .filter(Boolean)
                .join(' · ')}
            </Txt>
            <Txt kind="small">
              {item.reference} · {item.creditor}
            </Txt>
            {!!item.text && (
              <Txt kind="small" selectable>
                {item.text}
              </Txt>
            )}
            <View style={css.wrap}>
              <Button look="link" label="Voir le dossier" onPress={() => router.push({ pathname: '/debiteurs/[id]', params: { id: item.caseId } })} />
              {item.acknowledgmentId && (
                <Button
                  look="link"
                  label="Accusé de réception"
                  busy={files.busy === item.acknowledgmentId}
                  onPress={() => void files.read(item.acknowledgmentId!, `${documentPath(item.acknowledgmentId!)}/proof`)}
                />
              )}
              {item.importId && <Button look="link" label="Dissocier" onPress={() => void unmatch(item)} />}
            </View>
          </Card>
        )}
      />
      {panel === 'filters' && (
        <Sheet title="Filtrer les courriers" onClose={() => setPanel(null)} foot={<Button label="Voir les courriers" onPress={() => setPanel(null)} />}>
          <Select label="Statut" value={filters.state} options={STATES} onChange={(state) => setFilters({ ...filters, state })} />
          <Select label="Période" value={filters.period} options={PERIODS} onChange={(period) => setFilters({ ...filters, period })} />
        </Sheet>
      )}
      {panel === 'imports' && <LetterImports onClose={() => setPanel(null)} />}
    </>
  );
}
