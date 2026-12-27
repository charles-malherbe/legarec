import { DOCUMENT_CATEGORIES, DOCUMENT_TRASH_DAYS, documentTrash, formatDate, type TrashedDocument } from '@legarec/contracts';
import { Badge, Bouton, Carte, Tableau, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';
import { listState } from '../../shared/listState';
import { CATEGORY_TONE } from './documentFiles';
import css from './Documents.module.css';

/**
 * « Corbeille » of Documents (17/12/2026): what this person put there, or a colleague on the cases they act on, for
 * 30 days; « Restaurer » puts it back where it was.
 */
export function TrashList() {
  const { data, isPending, error, refetch } = useApi(documentTrash, '/documents/trash');
  const change = useChange();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const items = data?.items ?? [];
  const restore = async (row: TrashedDocument) => {
    setBusy(row.id);
    try {
      await change(`/documents/${row.id}/restore`);
      toast({ message: `« ${row.name} » est restauré.`, undo: () => void change(`/documents/${row.id}/trash`) });
    } catch {
      toast({ message: 'Le document n’a pas pu être restauré. Réessayez dans un instant.', tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className={css.trash}>
      <Carte
        title="Corbeille"
        description={`Chaque document y reste ${DOCUMENT_TRASH_DAYS} jours, puis il est effacé définitivement, la nuit, avec son fichier.`}
        padding="none"
      >
        <Tableau
          caption="Documents dans la corbeille"
          hideCaption
          narrowCards="wide"
          tight
          bordered={false}
          rows={items}
          rowId={(row) => row.id}
          rowLabel={(row) => row.name}
          state={listState({
            pending: isPending,
            error,
            count: items.length,
            query: '',
            empty: 'La corbeille est vide',
            emptyText: `Un document mis à la corbeille y reste ${DOCUMENT_TRASH_DAYS} jours : vous pouvez le restaurer pendant ce temps.`,
            onRetry: () => void refetch(),
          })}
          columns={[
            {
              key: 'name',
              label: 'Document',
              render: (row) => (
                <span className={layout.inline}>
                  <Badge label={row.kind} tone={CATEGORY_TONE[row.category]} />
                  <span className={layout.text}>
                    <span className={layout.strong}>{row.name}</span>
                    <span className={layout.hint}>
                      {DOCUMENT_CATEGORIES[row.category]} · {row.size}
                    </span>
                  </span>
                </span>
              ),
            },
            { key: 'debtor', label: 'Débiteur · créancier', value: (row) => ({ text: row.debtor, sub: row.creditor }) },
            { key: 'trashed', label: 'Mis à la corbeille', value: (row) => ({ text: formatDate(row.trashedOn), sub: row.trashedBy }) },
            { key: 'erased', label: 'Effacé le', align: 'right', value: (row) => formatDate(row.erasedOn) },
            {
              key: 'restore',
              label: 'Action',
              align: 'right',
              render: (row) => (
                <Bouton
                  variant="secondary"
                  size="sm"
                  label="Restaurer"
                  ariaLabel={`Restaurer « ${row.name} »`}
                  loading={busy === row.id}
                  onPress={() => void restore(row)}
                />
              ),
            },
          ]}
        />
      </Carte>
    </div>
  );
}
