import { canAccessBilling, caseChoices, caseList, depositsData, directs, fullName, personName, type CaseFilter, type CaseListItem } from '@legarec/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { openCase } from '../../features/cases/open';
import { Chosen } from '../../features/Chosen';
import { PagedList } from '../../features/PagedList';
import { useGroupActions } from '../../features/portfolio/useGroupActions';
import { count, debtorName, euros, late, STATUS_TONE } from '../../lib/cases';
import { feel } from '../../lib/feel';
import { useApi, usePages } from '../../lib/data';
import { openFile } from '../../lib/files';
import { counted } from '../../lib/groups';
import { useUser } from '../../lib/session';
import { useDebounced } from '../../lib/useDebounced';
import { Choices } from '../../ui/Choices';
import { failureText, Sheet, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Badge, Button, Chips, CARD_PADDING, css, Icon, SearchField, Txt } from '../../ui/kit';
import { spokenShortcut, SwipeRow, type Shortcut } from '../../ui/SwipeRow';
import { useColors } from '../../ui/theme';
import { useEvenCard } from '../../ui/even';

const FILTERS: { value: CaseFilter; label: string }[] = [
  { value: 'all', label: 'Tous' },
  { value: 'overdue', label: 'En retard' },
  { value: 'reminder', label: 'En relance' },
  { value: 'promise', label: 'Promesse / échéancier' },
  { value: 'dispute', label: 'Contestés / bloqués' },
  { value: 'settled', label: 'Réglés' },
];

const AGES = [
  { value: 'all', label: 'Toute ancienneté' },
  { value: '0-30', label: '0 – 30 j' },
  { value: '31-60', label: '31 – 60 j' },
  { value: '61-90', label: '61 – 90 j' },
  { value: '90+', label: '+ 90 j' },
];
const SCORES = [
  { value: 'all', label: 'Tout score de risque' },
  { value: 'LOW', label: 'Faible' },
  { value: 'MEDIUM', label: 'Moyen' },
  { value: 'HIGH', label: 'Élevé' },
  { value: 'CRITICAL', label: 'Critique' },
  { value: 'NONE', label: 'Non applicable ou non lu' },
];
const NO_FILTER = { age: 'all', score: 'all', officer: 'all' };
type Panel = 'filters' | 'more' | 'assign' | 'group';

export default function Cases() {
  const user = useUser();
  const toast = useToast();
  const manages = user.role === 'COLLECTION_MANAGER';
  const validates = directs(user.role) || manages;
  /** Sending and litigation by group: the Director's alone (06/12/2026); assigning, theirs or by delegation. */
  const groups = directs(user.role);
  const mayAssign = canAccessBilling(user);
  const [status, setStatus] = useState<CaseFilter>('all');
  const [filters, setFilters] = useState(NO_FILTER);
  /** « Voir les dossiers » of a colleague, in the reports: taken once, then the filter is changed here. */
  const { gestionnaire } = useLocalSearchParams<{ gestionnaire?: string }>();
  const [taken, setTaken] = useState('');
  if ((gestionnaire ?? '') !== taken) {
    setTaken(gestionnaire ?? '');
    if (gestionnaire) {
      setStatus('all');
      setFilters({ ...NO_FILTER, officer: gestionnaire });
    }
  }
  useEffect(() => {
    if (gestionnaire) router.setParams({ gestionnaire: '' });
  }, [gestionnaire]);
  const [query, setQuery] = useState('');
  const [panel, setPanel] = useState<Panel | null>(null);
  /** Null as long as nobody is choosing cases. */
  const [selected, setSelected] = useState<string[] | null>(null);
  const [exporting, setExporting] = useState(false);
  const colors = useColors();
  const search = useDebounced(query.trim());
  const { score, ...others } = filters;
  const asked = { creditor: 'all', status, ...others, ...(score === 'all' ? {} : { score }) };
  const list = usePages(caseList, '/cases/search', asked, search);
  const deposits = useApi(depositsData, '/deposits', { enabled: validates });
  const choices = useApi(caseChoices, '/cases/choices', { enabled: validates });
  const officers = (choices.data?.officers ?? []).map((person) => ({ value: person.id, label: fullName(person.name) }));
  const me = personName(user.firstName, user.lastName);
  const first = list.data?.pages[0];
  // A case that moved between two pages would be there twice.
  const items = useMemo(() => [...new Map(list.data?.pages.flatMap((page) => page.items).map((item) => [item.id, item])).values()], [list.data]);
  const chosen = items.filter((item) => selected?.includes(item.id));
  const group = useGroupActions(chosen, (ids) => setSelected(ids.length ? ids : null));
  /** The Director chooses the cases they act on; the manager with the delegation, the ones they read, to assign them. */
  const selectable = (item: CaseListItem) => (groups ? item.canAct : mayAssign);
  // The same one from a keystroke to the next: the lines already on the screen are not drawn again.
  const toggle = useCallback(
    (id: string) => setSelected((current) => (current?.includes(id) ? current.filter((other) => other !== id) : [...(current ?? []), id])),
    [],
  );
  const tabs = manages && first?.counts.unassigned ? [...FILTERS, { value: 'unassigned' as const, label: 'Sans gestionnaire' }] : FILTERS;
  const active = Object.values(filters).filter((value) => value !== 'all').length;
  const narrow = (apply: () => void) => {
    apply();
    setSelected(null);
  };
  const exportList = async (format: 'xlsx' | 'csv') => {
    setPanel(null);
    setExporting(true);
    const path = `/cases/export?${new URLSearchParams(asked).toString()}${format === 'csv' ? '&format=csv' : ''}`;
    await openFile(path, { query: search }).catch((error: unknown) => toast({ tone: 'danger', message: failureText(error) }));
    setExporting(false);
  };
  const go = (path: '/debiteurs/nouveau' | '/debiteurs/import' | '/depots') => {
    setPanel(null);
    router.push(path);
  };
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
            ? { title: 'Aucun résultat', text: 'Vérifiez l’orthographe, ou cherchez par SIRET, SIREN ou numéro de facture.' }
            : { title: active ? 'Aucun débiteur avec ces filtres' : 'Aucun débiteur dans ce statut' }
        }
        row={(item) => (
          <CaseLine
            item={item}
            selected={selected ? selected.includes(item.id) : null}
            disabled={selected !== null && !selectable(item)}
            onSelect={selectable(item) ? toggle : undefined}
          />
        )}
        header={
          <View style={{ paddingTop: 12, paddingBottom: 12, gap: 10 }}>
            <View style={{ paddingHorizontal: 16, gap: 10 }}>
              {/* The search, what narrows the list and what is done with it on one row (27/12/2026): two wide buttons stood under the search. */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={css.grow}>
                  <SearchField value={query} onChange={(value) => narrow(() => setQuery(value))} placeholder="Débiteur, SIRET, n° de facture…" />
                </View>
                <Button
                  compact
                  look="secondary"
                  label={active ? `Filtres · ${active}` : 'Filtres'}
                  spoken={active ? `Filtres, ${active} en cours` : undefined}
                  style={{ flexGrow: 0 }}
                  onPress={() => setPanel('filters')}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Actions sur la liste"
                  accessibilityState={{ busy: exporting }}
                  disabled={exporting}
                  onPress={() => setPanel('more')}
                  style={css.eye}
                >
                  {exporting ? <ActivityIndicator size="small" color={colors['marine-text']} /> : <Icon name="more" color="marine-text" />}
                </Pressable>
              </View>
              {/* One band that is pressed, where a notice stood above its button. */}
              {!!deposits.data?.count && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${depositsText(deposits.data.count)} Voir les dépôts à valider`}
                  onPress={() => go('/depots')}
                  android_ripple={{ color: colors['surface-3'] }}
                  style={[css.notice, { alignItems: 'center', overflow: 'hidden', backgroundColor: colors['warning-bg'] }]}
                >
                  <Icon name="alert" size={20} color="warning-fg" />
                  <Txt color="warning-fg" style={css.grow}>
                    {depositsText(deposits.data.count)}
                  </Txt>
                  <Icon name="next" size={18} color="warning-fg" />
                </Pressable>
              )}
            </View>
            <Chips
              label="Statut"
              value={status}
              onChange={(value) => narrow(() => setStatus(value))}
              choices={tabs.map((item) => ({ ...item, count: first?.counts[item.value] }))}
            />
            {first && (
              <Txt kind="small" style={{ paddingHorizontal: 16 }}>
                {count(first.total)} débiteur{first.total > 1 ? 's' : ''} · encours du portefeuille {euros(first.stats.outstanding)}
              </Txt>
            )}
          </View>
        }
      />
      {selected && (
        <Chosen
          hint="Touchez les dossiers à sélectionner"
          label={`${counted(chosen.length, 'dossier')} · ${euros(group.total)}`}
          empty={!chosen.length}
          onAct={() => setPanel('group')}
          onStop={() => setSelected(null)}
        />
      )}
      {panel === 'filters' && (
        <Sheet title="Filtrer les débiteurs" onClose={() => setPanel(null)} foot={<Button label="Voir les débiteurs" onPress={() => setPanel(null)} />}>
          <Select label="Ancienneté" value={filters.age} options={AGES} onChange={(age) => narrow(() => setFilters({ ...filters, age }))} />
          <Select label="Score de risque" value={filters.score} options={SCORES} onChange={(value) => narrow(() => setFilters({ ...filters, score: value }))} />
          {validates && (
            <Select
              label="Gestionnaire"
              value={filters.officer}
              options={[{ value: 'all', label: 'Tous les gestionnaires' }, { value: user.userId, label: `Moi-même (${me})` }, ...officers]}
              onChange={(officer) => narrow(() => setFilters({ ...filters, officer }))}
            />
          )}
          {active > 0 && <Button look="link" label="Effacer les filtres" onPress={() => narrow(() => setFilters(NO_FILTER))} />}
        </Sheet>
      )}
      {panel === 'more' && (
        <Sheet title="Débiteurs" onClose={() => setPanel(null)}>
          <Choices
            items={[
              validates && { label: 'Nouveau débiteur', icon: 'plus', onPress: () => go('/debiteurs/nouveau') },
              groups && { label: 'Importer des factures', icon: 'upload', onPress: () => go('/debiteurs/import') },
              (groups || mayAssign) && {
                label: 'Sélectionner des dossiers',
                icon: 'list',
                onPress: () => {
                  setPanel(null);
                  setSelected([]);
                },
              },
              { label: 'Exporter en Excel', icon: 'download', onPress: () => void exportList('xlsx') },
              { label: 'Exporter en CSV', icon: 'file', onPress: () => void exportList('csv') },
            ]}
          />
          <Txt kind="small">L’export reprend toute la liste, avec la recherche et les filtres en cours.</Txt>
        </Sheet>
      )}
      {panel === 'group' && (
        <Sheet title={counted(chosen.length, 'dossier')} description={euros(group.total)} onClose={() => setPanel(null)}>
          <Choices
            items={[
              groups && {
                label: 'Envoyer une relance',
                icon: 'send',
                onPress: () => {
                  setPanel(null);
                  void group.remind();
                },
              },
              mayAssign && { label: 'Attribuer à…', icon: 'users', onPress: () => setPanel('assign') },
              groups && {
                label: 'Passer en contentieux',
                icon: 'scale',
                danger: true,
                onPress: () => {
                  setPanel(null);
                  group.litigate();
                },
              },
            ]}
          />
        </Sheet>
      )}
      {panel === 'assign' && (
        <Sheet title="Attribuer à…" description={counted(chosen.length, 'dossier')} onClose={() => setPanel(null)}>
          <Choices
            items={[{ value: user.userId, label: 'Moi-même', name: me }, ...officers.map((person) => ({ ...person, name: person.label }))].map((person) => ({
              label: person.label,
              icon: 'user' as const,
              onPress: () => {
                setPanel(null);
                group.assign(person.value, person.name);
              },
            }))}
          />
        </Sheet>
      )}
    </View>
  );
}

const depositsText = (many: number) => `${counted(many, 'créance')} déposée${many > 1 ? 's' : ''} à valider.`;

const CaseLine = memo(function CaseLine(props: {
  item: CaseListItem;
  /** Null: nobody is choosing. */
  selected: boolean | null;
  disabled: boolean;
  onSelect?: (id: string) => void;
}) {
  const { item, selected, disabled, onSelect } = props;
  const colors = useColors();
  const { outer, inner } = useEvenCard(2 * CARD_PADDING);
  const name = debtorName(item);
  const delay = late(item.daysLate);
  const shortcut: Shortcut | undefined = selected === null && item.canAct ? { label: 'Appeler', onPress: () => openCase(item.id, { call: true }) } : undefined;
  /** Pulled the other way: its case opens on the window of a reminder, where it is written, then confirmed. Nothing leaves from here. */
  const remind: Shortcut = { label: 'Relancer', onPress: () => openCase(item.id, { remind: 'EMAIL' }) };
  const line = (
    <Pressable
      {...spokenShortcut(shortcut, remind)}
      accessibilityRole={selected === null ? 'button' : 'checkbox'}
      accessibilityState={selected === null ? undefined : { checked: selected, disabled }}
      accessibilityLabel={[name, euros(item.amount), item.statusLabel, item.companyCeased && 'Entreprise cessée', delay].filter(Boolean).join(', ')}
      disabled={disabled}
      onPress={() => (selected === null ? openCase(item.id) : onSelect?.(item.id))}
      onLongPress={
        onSelect &&
        (() => {
          feel('held');
          onSelect(item.id);
        })
      }
      android_ripple={{ color: colors['surface-3'] }}
      style={[
        css.card,
        {
          opacity: disabled ? 0.5 : 1,
          backgroundColor: colors[selected ? 'info-bg' : 'surface'],
          borderColor: colors[selected ? 'marine-text' : 'border'],
        },
        outer,
      ]}
    >
      <View {...inner} style={{ gap: 6 }}>
        <View style={css.between}>
          {selected && <Icon name="check" size={20} color="marine-text" />}
          <Txt kind="strong" short style={css.grow}>
            {name}
          </Txt>
          <Txt kind="strong">{euros(item.amount)}</Txt>
        </View>
        <View style={css.between}>
          <Txt kind="small" short style={css.grow}>
            {item.reference} · {item.creditor}
          </Txt>
          {/* Beyond a month, the delay is said in red as well. */}
          {delay && (
            <Txt kind="small" color={(item.daysLate ?? 0) > 30 ? 'danger-fg' : undefined}>
              {delay}
            </Txt>
          )}
        </View>
        <View style={css.wrap}>
          <Badge label={item.statusLabel} tone={STATUS_TONE[item.status]} />
          {/* One or the other, both on the page: a ceased company does not make every line of the list higher. */}
          {item.companyCeased ? (
            <Badge label="Entreprise cessée" tone="danger" />
          ) : (
            <Txt kind="small">{item.officer ? fullName(item.officer) : 'À attribuer'}</Txt>
          )}
        </View>
      </View>
    </Pressable>
  );
  return shortcut ? (
    <SwipeRow shortcut={shortcut} other={remind}>
      {line}
    </SwipeRow>
  ) : (
    line
  );
});
