import type { EmailDraft } from '@legarec/contracts';
import { AffichageCompact, Bouton, ElementListe, EtatListe, ListeElements, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { use } from 'react';
import { z } from 'zod';
import { useChange } from '../../app/data';
import { counted } from '../../shared/groupAction';
import panes from './MailWindow.module.css';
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
    <section aria-label="Brouillons" className={use(AffichageCompact) ? `${layout.card} ${panes.wide}` : undefined}>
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
        <ListeElements>
          {items.map((item) => {
            const subject = item.subject || 'sans objet';
            return (
              <ElementListe
                key={item.id}
                title={item.subject || '(sans objet)'}
                description={
                  <>
                    {item.to ? <Address value={item.to} /> : 'Sans destinataire'} · {item.updated}
                  </>
                }
                actions={
                  <>
                    <Bouton variant="secondary" size="sm" label="Reprendre" ariaLabel={`Reprendre : ${subject}`} onPress={() => onOpen(item)} />
                    <Bouton variant="ghost" size="sm" label="Supprimer" ariaLabel={`Supprimer : ${subject}`} onPress={() => void remove(item)} />
                  </>
                }
              />
            );
          })}
        </ListeElements>
      )}
    </section>
  );
}
