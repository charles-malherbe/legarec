import { BoutonLibre } from '@legarec/ui';
import css from './Emails.module.css';
import { FOLDERS, type Folder } from './mailbox';

interface FolderNavProps {
  folder: Folder;
  /** What each folder holds, when the API counts it: nothing shown while the mailbox is not read, nor for 0. */
  counts: Partial<Record<Folder, number>>;
  onFolder: (folder: Folder) => void;
}

/**
 * The folders, in their validated order: a column beside the list on a wide page, one row that scrolls inside the card below
 * 1280 px (13/12/2026). The label is chosen in the toolbar, and there only (26/12/2026).
 */
export function FolderNav({ folder, counts, onFolder }: FolderNavProps) {
  return (
    <nav aria-label="Dossiers de messagerie" className={css.folders}>
      {FOLDERS.map((item) => (
        <BoutonLibre key={item.id} className={css.folder} aria-current={item.id === folder} onClick={() => onFolder(item.id)}>
          {item.label}
          {!!counts[item.id] && <span className={css.count}>{counts[item.id]}</span>}
        </BoutonLibre>
      ))}
    </nav>
  );
}
