import {
  companyName,
  creditorListItem,
  directs,
  DOCUMENT_CATEGORIES,
  DOCUMENT_SORTS,
  DOCUMENT_STATES,
  documentCategory,
  documentList,
  documentSort,
  documentState,
  formatDate,
  handlesAsManager,
  type DocumentItem,
} from '@legarec/contracts';
import { router } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { z } from 'zod';
import { Chosen } from '../../features/Chosen';
import { DocumentSheet } from '../../features/documents/DocumentSheet';
import { CATEGORY_TONE, useDocumentActions, useImportDocuments } from '../../features/documents/useDocuments';
import { PagedList } from '../../features/PagedList';
import { count } from '../../lib/cases';
import { feel } from '../../lib/feel';
import { useApi, usePages } from '../../lib/data';
import { counted } from '../../lib/groups';
import { useUser } from '../../lib/session';
import { useDebounced } from '../../lib/useDebounced';
import { Choices } from '../../ui/Choices';
import { Sheet } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Badge, Button, Chips, CARD_PADDING, css, Icon, SearchField, Txt } from '../../ui/kit';
import { useColors } from '../../ui/theme';
import { useEvenCard } from '../../ui/even';

/** `total` is what the search found; `readable`, every document the person may read. */
const found = documentList.transform(({ total, found: matching, ...rest }) => ({ ...rest, readable: total, total: matching }));
const creditors = z.array(creditorListItem);
const NO_FILTER = { state: 'all', creditor: 'all', sort: 'date' };
const STATES = [{ value: 'all', label: 'Tous les statuts' }, ...documentState.options.map((value) => ({ value, label: DOCUMENT_STATES[value] }))];
const SORTS = documentSort.options.map((value) => ({ value, label: DOCUMENT_SORTS[value] }));

export default function Documents() {
  const user = useUser();
  const groups = directs(user.role);
  const trashes = groups || handlesAsManager(user);
  const [category, setCategory] = useState<'all' | z.infer<typeof documentCategory>>('all');
  const [filters, setFilters] = useState(NO_FILTER);
  const [query, setQuery] = useState('');
  const [panel, setPanel] = useState<'filters' | 'more' | 'group' | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[] | null>(null);
  const search = useDebounced(query.trim());
  const list = usePages(found, '/documents/search', { category, ...filters }, search);
  const names = useApi(creditors, '/creditors', { enabled: panel === 'filters' });
  const actions = useDocumentActions();
  const imports = useImportDocuments();
  const first = list.data?.pages[0];
  const items = useMemo(() => [...new Map(list.data?.pages.flatMap((page) => page.items).map((item) => [item.id, item])).values()], [list.data]);
  const current = items.find((item) => item.id === opened);
  const chosen = items.filter((item) => selected?.includes(item.id));
  const toggle = (id: string) => setSelected((now) => (now?.includes(id) ? now.filter((other) => other !== id) : [...(now ?? []), id]));
  const narrow = (apply: () => void) => {
    apply();
    setSelected(null);
  };
  const active = (filters.state === 'all' ? 0 : 1) + (filters.creditor === 'all' ? 0 : 1);
  const leave = (path: '/documents/ajouter' | '/documents/rediger' | '/documents/courriers' | '/documents/corbeille') => {
    setPanel(null);
    router.push(path);
  };
  const failed = (left: DocumentItem[]) => setSelected(left.length ? left.map((item) => item.id) : null);
  return (
    <View style={css.grow}>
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
            ? { title: 'Aucun résultat', text: 'Cherchez par nom de fichier, débiteur, référence du dossier ou n° de facture.' }
            : category !== 'all' || active
              ? { title: 'Aucun document pour ces filtres', text: 'Changez de catégorie ou de statut.' }
              : { title: 'Aucun document', text: 'Importez des fichiers ou générez un courrier : ils sont classés automatiquement par dossier.' }
        }
        row={(item) => (
          <DocumentLine
            item={item}
            selected={selected ? selected.includes(item.id) : null}
            onPress={selected ? toggle : setOpened}
            onSelect={groups ? toggle : undefined}
          />
        )}
        header={
          <View style={{ paddingVertical: 12, gap: 10 }}>
            <View style={{ paddingHorizontal: 16, gap: 10 }}>
              <SearchField value={query} onChange={(value) => narrow(() => setQuery(value))} placeholder="Nom, débiteur, n° de facture…" />
              <View style={css.wrap}>
                <Button look="secondary" label={active ? `Filtres · ${active}` : 'Filtres'} style={css.grow} onPress={() => setPanel('filters')} />
                <Button look="secondary" label="Actions" busy={imports.sending} style={css.grow} onPress={() => setPanel('more')} />
              </View>
            </View>
            <Chips
              label="Catégories de documents"
              value={category}
              onChange={(value) => narrow(() => setCategory(value))}
              choices={[
                { value: 'all' as const, label: 'Tous', count: first && Object.values(first.counts).reduce((sum, value) => sum + value, 0) },
                ...documentCategory.options.map((value) => ({ value, label: DOCUMENT_CATEGORIES[value], count: first?.counts[value] })),
              ]}
            />
            {first && (
              <Txt kind="small" style={{ paddingHorizontal: 16 }}>
                {counted(first.readable, 'document')} · {first.size}
                {first.total < first.readable ? ` · ${count(first.total)} dans cette liste` : ''}
              </Txt>
            )}
          </View>
        }
      />
      {selected && (
        <Chosen
          label={counted(chosen.length, 'document')}
          hint="Touchez les documents à sélectionner"
          empty={!chosen.length}
          onAct={() => setPanel('group')}
          onStop={() => setSelected(null)}
        />
      )}
      {current && <DocumentSheet item={current} onClose={() => setOpened(null)} />}
      {panel === 'filters' && (
        <Sheet title="Filtrer les documents" onClose={() => setPanel(null)} foot={<Button label="Voir les documents" onPress={() => setPanel(null)} />}>
          <Select label="Statut" value={filters.state} options={STATES} onChange={(state) => narrow(() => setFilters({ ...filters, state }))} />
          <Select
            label="Créancier"
            value={filters.creditor}
            options={[{ value: 'all', label: 'Tous les créanciers' }, ...(names.data ?? []).map((item) => ({ value: item.id, label: companyName(item.name) }))]}
            onChange={(creditor) => narrow(() => setFilters({ ...filters, creditor }))}
          />
          <Select label="Trier par" value={filters.sort} options={SORTS} onChange={(sort) => narrow(() => setFilters({ ...filters, sort }))} />
          {active > 0 && <Button look="link" label="Effacer les filtres" onPress={() => narrow(() => setFilters(NO_FILTER))} />}
        </Sheet>
      )}
      {panel === 'more' && (
        <Sheet title="Documents" onClose={() => setPanel(null)}>
          <Choices
            items={[
              { label: 'Nouveau courrier', icon: 'edit', onPress: () => leave('/documents/rediger') },
              { label: 'Suivi des courriers', icon: 'mail', onPress: () => leave('/documents/courriers') },
              { label: 'Ajouter un document à un dossier', icon: 'folder', onPress: () => leave('/documents/ajouter') },
              {
                label: 'Importer des fichiers',
                icon: 'upload',
                hint: 'PDF, Word, images, 25 Mo au plus',
                onPress: () => {
                  setPanel(null);
                  void imports.start();
                },
              },
              groups && {
                label: 'Sélectionner des documents',
                icon: 'list',
                onPress: () => {
                  setPanel(null);
                  setSelected([]);
                },
              },
              trashes && { label: 'Corbeille', icon: 'trash', onPress: () => leave('/documents/corbeille') },
            ]}
          />
        </Sheet>
      )}
      {panel === 'group' && (
        <Sheet title={counted(chosen.length, 'document')} onClose={() => setPanel(null)}>
          <Choices
            items={[
              {
                label: 'Partager au créancier',
                icon: 'building',
                onPress: () => {
                  setPanel(null);
                  actions.share(chosen, failed);
                },
              },
              chosen.some((item) => item.trash === 'ALLOWED') && {
                label: 'Supprimer',
                icon: 'trash',
                danger: true,
                onPress: () => {
                  setPanel(null);
                  actions.trash(chosen, failed);
                },
              },
            ]}
          />
        </Sheet>
      )}
    </View>
  );
}

/**
 * « Lettre recommandée n° … · avisée le 14/11/2026, en instance au bureau de poste »: here « Avisée le 14/11/2026 », on
 * one row, so that one letter does not make every line higher. The whole of it is in the window of the document.
 */
const stateOf = (tracking: string) => {
  const [state = ''] = (tracking.split(' · ').at(-1) ?? '').split(/, | \(/u);
  return state.charAt(0).toUpperCase() + state.slice(1);
};

const DocumentLine = memo(function DocumentLine(props: {
  item: DocumentItem;
  /** Null: nobody is choosing. */
  selected: boolean | null;
  onPress: (id: string) => void;
  onSelect?: (id: string) => void;
}) {
  const { item, selected, onPress, onSelect } = props;
  const colors = useColors();
  const { outer, inner } = useEvenCard(2 * CARD_PADDING);
  return (
    <Pressable
      accessibilityRole={selected === null ? 'button' : 'checkbox'}
      accessibilityState={selected === null ? undefined : { checked: selected }}
      accessibilityLabel={[item.name, DOCUMENT_CATEGORIES[item.category], companyName(item.debtor), item.status].join(', ')}
      onPress={() => onPress(item.id)}
      onLongPress={
        onSelect &&
        (() => {
          feel('held');
          onSelect(item.id);
        })
      }
      android_ripple={{ color: colors['surface-3'] }}
      style={[css.card, { backgroundColor: colors[selected ? 'info-bg' : 'surface'], borderColor: colors[selected ? 'marine-text' : 'border'] }, outer]}
    >
      <View {...inner} style={{ gap: 6 }}>
        <View style={css.between}>
          {selected && <Icon name="check" size={20} color="marine-text" />}
          <Txt kind="strong" short style={css.grow}>
            {item.name}
          </Txt>
          <Badge label={item.kind} tone={CATEGORY_TONE[item.category]} />
        </View>
        <Txt kind="small" short>
          {item.caseId ? companyName(item.debtor) : item.debtor} · {companyName(item.creditor)}
        </Txt>
        <View style={css.wrap}>
          <Badge label={item.status} tone={item.tone} />
          <Txt kind="small" short style={css.fit}>
            {item.tracking === '—' ? `${formatDate(item.date)} · ${item.size}` : stateOf(item.tracking)}
          </Txt>
        </View>
      </View>
    </Pressable>
  );
});
