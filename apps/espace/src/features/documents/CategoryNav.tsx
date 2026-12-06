import { DOCUMENT_CATEGORIES, documentCategory, type DocumentCategory } from '@legarec/contracts';
import layout from '@legarec/ui/layout.module.css';
import css from './Documents.module.css';

interface Props {
  value: DocumentCategory | 'all';
  /** What the creditor of the menu, the « Statut » and the search leave in each category; none while loading. */
  counts: Record<DocumentCategory, number> | undefined;
  onChange: (value: DocumentCategory | 'all') => void;
}

/** « Catégories de documents »: each one with its number, under the other filters. */
export function CategoryNav({ value, counts, onChange }: Props) {
  const all = counts && Object.values(counts).reduce((sum, count) => sum + count, 0);
  const entry = (id: DocumentCategory | 'all', label: string, count: number | undefined) => (
    <button key={id} type="button" className={css.category} aria-pressed={value === id} onClick={() => onChange(id)}>
      <span>{label}</span>
      <span className={layout.num}>{count?.toLocaleString('fr-FR')}</span>
    </button>
  );
  return (
    <nav aria-label="Catégories de documents" className={layout.card} style={{ padding: 'var(--sp-2)' }}>
      {entry('all', 'Tous les documents', all)}
      {documentCategory.options.map((id) => entry(id, DOCUMENT_CATEGORIES[id], counts?.[id]))}
    </nav>
  );
}
