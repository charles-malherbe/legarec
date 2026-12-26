import { BoutonLibre } from '@legarec/ui';
import { EMAIL_CATEGORIES } from '@legarec/contracts';
import css from './Emails.module.css';
import { FOLDERS, isThreadFolder, LABELS, TONE, type Folder } from './mailbox';

interface FolderNavProps {
  folder: Folder;
  /** What each folder holds, when the API counts it: nothing shown while the mailbox is not read, nor for 0. */
  counts: Partial<Record<Folder, number>>;
  label: string;
  onFolder: (folder: Folder) => void;
  onLabel: (label: string) => void;
}

/**
 * The folders, then the labels of the folders that list conversations (validated order). A column beside the list on a
 * wide page; one row that scrolls inside the card below 1280 px (13/12/2026).
 */
export function FolderNav({ folder, counts, label, onFolder, onLabel }: FolderNavProps) {
  return (
    <nav aria-label="Dossiers de messagerie" className={css.folders}>
      {FOLDERS.map((item) => (
        <BoutonLibre key={item.id} className={css.folder} aria-current={item.id === folder} onClick={() => onFolder(item.id)}>
          {item.label}
          {!!counts[item.id] && <span className={css.count}>{counts[item.id]}</span>}
        </BoutonLibre>
      ))}
      {isThreadFolder(folder) && (
        <>
          <span className={css.labels}>Étiquettes</span>
          {LABELS.map((value) => (
            <BoutonLibre key={value} className={css.label} aria-pressed={label === value} onClick={() => onLabel(label === value ? 'all' : value)}>
              <span aria-hidden className={css.dot} data-tone={TONE[value]} />
              {EMAIL_CATEGORIES[value].tag}
            </BoutonLibre>
          ))}
        </>
      )}
    </nav>
  );
}
