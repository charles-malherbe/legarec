import {
  DOCUMENT_SORTS,
  DOCUMENT_STATES,
  documentList,
  documentSort,
  documentState,
  handlesAsManager,
  shellData,
  type DocumentCategory,
  type DocumentSort,
  type DocumentState,
  directs,
} from '@legarec/contracts';
import { Carte, EtatListe, PageHeader, Pagination, Toolbar, type EtatListeProps, useDebouncedValue } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../../app/api';
import { useCreditorScope } from '../../app/creditorScope';
import { soonAt } from '../../app/features';
import { useCurrentUser } from '../../app/session';
import { listState } from '../../shared/listState';
import { CategoryNav } from './CategoryNav';
import { DocumentDetail } from './DocumentDetail';
import { DocumentList, GroupActions } from './DocumentList';
import { ImportPanel } from './ImportPanel';
import { TrashList } from './TrashList';
import css from './Documents.module.css';

const STATES = [{ value: 'all', label: 'Tous les statuts' }, ...documentState.options.map((value) => ({ value, label: DOCUMENT_STATES[value] }))];
const SORTS = documentSort.options.map((value) => ({ value, label: DOCUMENT_SORTS[value] }));

export function DocumentsPage() {
  const scope = useCreditorScope();
  const client = useQueryClient();
  /** Group actions on the list: the Director's alone (06/12/2026). */
  const user = useCurrentUser();
  const groups = directs(user.role);
  /** « Corbeille » (17/12/2026): the Director, the manager, the Developer for the Director, as the API. */
  const trashes = directs(user.role) || handlesAsManager(user);
  const [trashOpen, setTrashOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [search] = useDebouncedValue(query, 250);
  const [category, setCategory] = useState<DocumentCategory | 'all'>('all');
  const [status, setStatus] = useState<DocumentState | 'all'>('all');
  const [sort, setSort] = useState<DocumentSort>('date');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [selected, setSelected] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  // Any filter changed, the creditor of the menu included, starts again from the first page with nothing checked.
  const filters = [scope.id, category, status, sort, size, search].join('\n');
  const [applied, setApplied] = useState(filters);
  if (applied !== filters) {
    setApplied(filters);
    setPage(1);
    setChosen([]);
  }
  // The search may hold a name or an invoice number: it is sent in the body, never in the URL.
  const params = new URLSearchParams({ category, creditor: scope.id, state: status, sort, page: String(page), size: String(size) });
  const path = `/documents/search?${params}`;
  const { data, isPending, error, refetch } = useQuery({
    queryKey: [path, search],
    queryFn: () => api(documentList, path, { method: 'POST', body: { query: search } }),
    placeholderData: keepPreviousData,
  });
  // The creditors of the menu, already read by the shell: the name of the one active.
  const { data: shell } = useQuery({ queryKey: ['shell'], queryFn: () => api(shellData, '/shell'), enabled: false });
  const items = data?.items ?? [];
  // The detail follows the page shown: the document picked while it is on it, else its first one.
  const current = items.find((item) => item.id === selected) ?? items[0];
  const picked = items.filter((item) => chosen.includes(item.id));
  const list = useRef<HTMLElement>(null);
  const detail = useRef<HTMLElement>(null);
  // Under the list when the page is narrow: the document picked is brought into view, and the focus with it.
  const pick = (id: string) => {
    setSelected(id);
    const box = detail.current?.getBoundingClientRect();
    // Already in sight; above it, as below, it is brought back.
    if (!box || (box.bottom > 0 && box.top > -box.height / 2 && box.top < window.innerHeight * 0.75)) return;
    detail.current?.scrollIntoView({ block: 'start' });
    detail.current?.querySelector('h2')?.focus({ preventScroll: true });
  };
  // « Retour à la liste »: to the document in the list, which keeps the focus.
  const back = () => {
    const row = [...(list.current?.querySelectorAll<HTMLElement>('[data-document]') ?? [])].find((node) => node.dataset.document === current?.id);
    (row ?? list.current)?.scrollIntoView({ block: 'center' });
    row?.focus({ preventScroll: true });
  };
  const narrowed = category !== 'all' || status !== 'all';
  const state: EtatListeProps | undefined =
    !isPending && !error && !items.length && !search.trim() && narrowed
      ? {
          kind: 'noresult',
          title: 'Aucun document pour ces filtres',
          text: 'Changez de catégorie ou de statut, ou revenez à tous les documents.',
          actionLabel: 'Revenir à tous les documents',
          onAction: () => {
            setCategory('all');
            setStatus('all');
          },
        }
      : listState({
          pending: isPending,
          error,
          count: items.length,
          query: search,
          empty: 'Aucun document',
          emptyText: 'Importez des fichiers ou générez un courrier : ils sont classés automatiquement par dossier.',
          noResultText: 'Vérifiez l’orthographe, ou cherchez par nom de fichier, débiteur, référence du dossier ou n° de facture.',
          onRetry: () => void refetch(),
          onClear: () => setQuery(''),
        });
  return (
    <>
      <PageHeader
        title="Documents"
        loading={isPending}
        description={data ? `${data.total.toLocaleString('fr-FR')} documents · ${data.size}` : ' '}
        actions={[
          { label: 'Importer des fichiers', onPress: () => document.querySelector<HTMLElement>('#import-documents button')?.click() },
          { label: 'Nouveau courrier', primary: true, kbd: 'N', href: '/documents/rediger', soon: soonAt('/documents/rediger') },
        ]}
      />
      <div className={css.library}>
        <div className={css.grid3}>
          <div className={`${layout.stack} ${css.side}`}>
            <CategoryNav
              value={category}
              counts={data?.counts}
              onChange={(value) => {
                setTrashOpen(false);
                setCategory(value);
              }}
              trash={trashes ? { open: trashOpen, onOpen: () => setTrashOpen(true) } : undefined}
            />
            <ImportPanel onImported={() => client.invalidateQueries()} />
          </div>
          {trashOpen ? (
            <TrashList />
          ) : (
            <>
              <section ref={list} aria-label="Liste des documents" className={layout.card}>
                <div style={{ padding: 'var(--sp-3) var(--sp-4)' }}>
                  <Toolbar
                    fluid
                    label="Filtrer les documents"
                    placeholder="Nom, débiteur, n° de facture…"
                    query={query}
                    onQuery={setQuery}
                    scope={{
                      name: shell?.creditors.find((item) => item.id === scope.id)?.name ?? 'Tous les créanciers',
                      onReset: scope.id === 'all' ? undefined : () => scope.setId('all'),
                    }}
                    filters={[
                      { label: 'Statut', value: status, options: STATES, onChange: (value) => setStatus(value === 'all' ? 'all' : documentState.parse(value)) },
                      { label: 'Trier par', value: sort, options: SORTS, onChange: (value) => setSort(documentSort.parse(value)) },
                    ]}
                    views={[
                      { label: 'Liste', selected: view === 'list', pick: () => setView('list') },
                      { label: 'Vignettes', selected: view === 'grid', pick: () => setView('grid') },
                    ]}
                  />
                </div>
                <DocumentList
                  items={items}
                  view={view}
                  state={state}
                  current={current}
                  onPick={pick}
                  onBrowse={setSelected}
                  selection={groups ? { selected: chosen, onChange: setChosen } : undefined}
                />
                <GroupActions picked={picked} onChosen={setChosen} />
                {!state && data && (
                  <Pagination
                    total={data.found}
                    page={data.page}
                    size={size}
                    unit="documents"
                    label="Pagination des documents"
                    onPage={(value) => {
                      setPage(value);
                      setChosen([]);
                    }}
                    onSize={setSize}
                  />
                )}
              </section>
              {current ? (
                <DocumentDetail ref={detail} item={current} onBack={back} />
              ) : (
                <Carte padding="none">
                  <EtatListe
                    kind={isPending ? 'loading' : 'empty'}
                    title="Aucun document sélectionné"
                    text="Choisissez un document pour voir son aperçu."
                    compact
                  />
                </Carte>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
