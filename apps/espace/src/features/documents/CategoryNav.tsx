import { BoutonLibre } from '@legarec/ui';
import { DOCUMENT_CATEGORIES, documentCategory, type DocumentCategory } from '@legarec/contracts';
import layout from '@legarec/ui/layout.module.css';
import css from './Documents.module.css';

interface Props {
  value: DocumentCategory | 'all';
  /** What the creditor of the menu, the « Statut » and the search leave in each category; none while loading. */
  counts: Record<DocumentCategory, number> | undefined;
  onChange: (value: DocumentCategory | 'all') => void;
  /** « Corbeille » (17/12/2026): for whoever may restore; shown in place of the list when chosen. */
  trash?: { open: boolean; onOpen: () => void };
}

/** « Catégories de documents »: each one with its number, under the other filters. */
export function CategoryNav({ value, counts, onChange, trash }: Props) {
  const all = counts && Object.values(counts).reduce((sum, count) => sum + count, 0);
  const entry = (id: DocumentCategory | 'all', label: string, count: number | undefined) => (
    <BoutonLibre key={id} className={css.category} aria-pressed={!trash?.open && value === id} onClick={() => onChange(id)}>
      <span>{label}</span>
      <span className={layout.num}>{count?.toLocaleString('fr-FR')}</span>
    </BoutonLibre>
  );
  return (
    <nav aria-label="Catégories de documents" className={`${layout.card} ${css.nav}`}>
      {entry('all', 'Tous les documents', all)}
      {documentCategory.options.map((id) => entry(id, DOCUMENT_CATEGORIES[id], counts?.[id]))}
      {trash && (
        <BoutonLibre className={`${css.category} ${css.trashEntry}`} aria-pressed={trash.open} onClick={trash.onOpen}>
          <span>Corbeille</span>
        </BoutonLibre>
      )}
    </nav>
  );
}
