import { DOCUMENT_CATEGORIES, documentList, type CaseDetail, type DocumentCategory } from '@legarec/contracts';
import { Carte, Onglets, Pagination } from '@legarec/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../app/api';
import { soonAt } from '../../app/features';
import { listState } from '../../shared/listState';
import { DocumentDetail } from '../documents/DocumentDetail';
import { DocumentList } from '../documents/DocumentList';
import css from './CaseDocumentsTab.module.css';

/**
 * « Documents » of a case (11/12/2026): those of Tous les documents that belong to it, by category, each opened under the
 * list with its preview and what may be done with it.
 */
export function CaseDocumentsTab({ data }: { data: CaseDetail }) {
  const [category, setCategory] = useState<DocumentCategory | 'all'>('all');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [selected, setSelected] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLElement>(null);
  const path = `/documents/search?${new URLSearchParams({ case: data.id, category, page: String(page), size: String(size) })}`;
  const {
    data: found,
    isPending,
    error,
    refetch,
  } = useQuery({
    queryKey: [path, ''],
    queryFn: () => api(documentList, path, { method: 'POST', body: { query: '' } }),
    placeholderData: keepPreviousData,
  });
  const items = found?.items ?? [];
  const current = items.find((item) => item.id === selected);
  const shown = current?.id;
  // Opened under the list: brought into view, and the focus with it.
  useEffect(() => {
    if (!shown) return;
    detail.current?.scrollIntoView?.({ block: 'nearest' });
    detail.current?.querySelector('h2')?.focus({ preventScroll: true });
  }, [shown]);
  const counts = Object.entries(found?.counts ?? {}) as [DocumentCategory, number][];
  const all = counts.reduce((sum, [, count]) => sum + count, 0);
  const choose = (value: DocumentCategory | 'all') => {
    setCategory(value);
    setPage(1);
  };
  const row = (id: string) => [...(list.current?.querySelectorAll<HTMLElement>('[data-document]') ?? [])].find((node) => node.dataset.document === id);
  const close = () => {
    const from = current && row(current.id);
    setSelected(null);
    from?.scrollIntoView?.({ block: 'center' });
    from?.focus({ preventScroll: true });
  };
  return (
    <>
      <Carte
        title="Documents du dossier"
        padding="none"
        actionLabel={data.canAct ? '+ Nouveau courrier' : undefined}
        actionSoon={soonAt('/documents/rediger')}
        actionHref="/documents/rediger"
      >
        <div ref={list}>
          {all > 0 && (
            <div className={css.filters}>
              <Onglets
                label="Catégorie de documents"
                items={[
                  { label: 'Tous', count: all, selected: category === 'all', pick: () => choose('all') },
                  ...counts
                    .filter(([key, count]) => count > 0 || key === category)
                    .map(([key, count]) => ({ label: DOCUMENT_CATEGORIES[key], count, selected: key === category, pick: () => choose(key) })),
                ]}
              />
            </div>
          )}
          <DocumentList
            inCase
            view="list"
            items={items}
            current={current}
            onPick={(id) => setSelected(id === selected ? null : id)}
            state={listState({
              pending: isPending,
              error,
              count: items.length,
              query: '',
              empty: 'Aucun document',
              emptyText: 'Les courriers envoyés, les pièces reçues et les quittances de ce dossier apparaîtront ici.',
              onRetry: () => void refetch(),
            })}
          />
          {found && found.found > size && (
            <Pagination total={found.found} page={found.page} size={size} unit="documents" label="Pagination des documents" onPage={setPage} onSize={setSize} />
          )}
        </div>
      </Carte>
      {current && <DocumentDetail under ref={detail} key={current.id} item={current} onBack={close} />}
    </>
  );
}
