import { BoutonLibre, Icone, type IconName } from '@legarec/ui';
import { DOCUMENT_CATEGORIES, documentCategory, type DocumentCategory } from '@legarec/contracts';
import layout from '@legarec/ui/layout.module.css';
import css from './Documents.module.css';
import library from './Library.module.css';

const ICONS: Record<DocumentCategory | 'all', IconName> = {
  all: 'inbox',
  REMINDER_LETTER: 'mail',
  FORMAL_NOTICE: 'alert',
  PAYMENT_PLAN: 'plan',
  INVOICE: 'invoice',
  EVIDENCE: 'pin',
  COURT: 'scale',
  REMITTANCE: 'transfer',
  RECEIPT: 'check-circle',
};

interface Props {
  /** As the folders of a software, each with its icon: beside the list, in the desktop application (27/12/2026). */
  folders?: boolean;
  value: DocumentCategory | 'all';
  /** What the creditor of the menu, the « Statut » and the search leave in each category; none while loading. */
  counts: Record<DocumentCategory, number> | undefined;
  onChange: (value: DocumentCategory | 'all') => void;
  /** « Corbeille » (17/12/2026): for whoever may restore; shown in place of the list when chosen. */
  trash?: { open: boolean; onOpen: () => void };
}

/** « Catégories de documents »: each one with its number, under the other filters. */
export function CategoryNav({ value, counts, onChange, trash, folders }: Props) {
  const all = counts && Object.values(counts).reduce((sum, count) => sum + count, 0);
  const entry = (id: DocumentCategory | 'all', label: string, count: number | undefined) => (
    <BoutonLibre key={id} className={css.category} title={folders ? label : undefined} aria-pressed={!trash?.open && value === id} onClick={() => onChange(id)}>
      {folders && <Icone icon={ICONS[id]} size={16} />}
      <span>{label}</span>
      <span className={layout.num}>{count?.toLocaleString('fr-FR')}</span>
    </BoutonLibre>
  );
  return (
    <nav aria-label="Catégories de documents" className={`${layout.card} ${folders ? library.folders : css.nav}`}>
      {entry('all', 'Tous les documents', all)}
      {documentCategory.options.map((id) => entry(id, DOCUMENT_CATEGORIES[id], counts?.[id]))}
      {trash && (
        <BoutonLibre className={`${css.category} ${css.trashEntry}`} aria-pressed={trash.open} onClick={trash.onOpen} title={folders ? 'Corbeille' : undefined}>
          {folders && <Icone icon="trash" size={16} />}
          <span>Corbeille</span>
        </BoutonLibre>
      )}
    </nav>
  );
}
