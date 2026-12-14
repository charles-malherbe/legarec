import type { EmailDraft } from '@legarec/contracts';
import { Bouton, EtatListe, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { z } from 'zod';
import { useChange } from '../../app/data';
import { counted } from '../../shared/groupAction';
import css from './Emails.module.css';
import { Address, ListHead } from './parts';

export interface FolderRowsProps<T> {
  /** Undefined while the mailbox is not read. */
  items: T[] | undefined;
  failed: boolean;
  onRetry: () => void;
  searching: boolean;
  onClear: () => void;
}

/** Messages saved without being sent, by their author only: « Reprendre » opens one in « Nouveau message ». */
export function DraftsFolder({ items, failed, onRetry, searching, onClear, onOpen }: FolderRowsProps<EmailDraft> & { onOpen: (item: EmailDraft) => void }) {
  const change = useChange();
  const toast = useToast();
  const remove = async (item: EmailDraft) => {
    try {
      await change(`/emails/drafts/${item.id}`, { method: 'DELETE' });
    } catch {
      toast({ message: 'Le brouillon n’a pas été supprimé. Réessayez.' });
      return;
    }
    toast({
      message: 'Brouillon supprimé.',
      undo: () => void change('/emails/drafts', { body: { ...item, creditorId: item.creditor?.id ?? null }, schema: z.object({ id: z.string() }) }),
    });
  };
  return (
    <section aria-label="Brouillons">
      <ListHead title="Brouillons">{!!items?.length && counted(items.length, 'brouillon')}</ListHead>
      {!items ? (
        <EtatListe kind={failed ? 'error' : 'loading'} onAction={onRetry} />
      ) : items.length === 0 ? (
        searching ? (
          <EtatListe kind="noresult" onAction={onClear} />
        ) : (
          <EtatListe kind="empty" title="Aucun brouillon" text="Les messages enregistrés sans être envoyés apparaissent ici." />
        )
      ) : (
        <ul className={`${layout.list} ${css.rows}`}>
          {items.map((item) => {
            const subject = item.subject || 'sans objet';
            return (
              <li key={item.id}>
                <span className={`${layout.text} ${layout.grow}`}>
                  <span className={`${layout.strong} ${css.wraps}`}>{item.subject || '(sans objet)'}</span>
                  <span className={layout.hint}>
                    {item.to ? <Address value={item.to} /> : 'Sans destinataire'} · {item.updated}
                  </span>
                </span>
                <span className={css.rowActions}>
                  <Bouton variant="secondary" size="sm" label="Reprendre" ariaLabel={`Reprendre : ${subject}`} onPress={() => onOpen(item)} />
                  <Bouton variant="ghost" size="sm" label="Supprimer" ariaLabel={`Supprimer : ${subject}`} onPress={() => void remove(item)} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
