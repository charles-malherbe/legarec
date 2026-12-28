import type { DocumentItem } from '@legarec/contracts';
import { ApiError, download, nativeHost, saveFile } from '@legarec/platform';
import { useToast } from '@legarec/ui';
import { useNavigate } from 'react-router';
import { allowed, useSharing } from './useSharing';
import { useTrash } from './useTrash';
import { soon } from '../../app/features';

/** Saved once ClamAV found it clean: until then the API answers 409. */
export const isWaiting = (item: Pick<DocumentItem, 'state'>) => item.state === 'SCANNING' || item.state === 'BLOCKED';

/**
 * What is done with a document wherever it is shown. In the desktop application (26/12/2026) it opens with the program of the
 * computer, and a right click shows the menu of Windows or macOS: `menu` and `open` are null in a browser.
 */
export function useDocumentActions() {
  const toast = useToast();
  const trash = useTrash();
  const { share, send } = useSharing();
  const navigate = useNavigate();
  const host = nativeHost();
  const fetch = async (item: DocumentItem, keep: (blob: Blob, name: string) => unknown) => {
    try {
      const { blob, name } = await download(`/documents/${encodeURIComponent(item.id)}/file`);
      await keep(blob, name);
    } catch (error) {
      toast({
        tone: 'danger',
        message:
          error instanceof ApiError && error.status === 409
            ? 'Ce document n’est pas encore disponible : son analyse antivirus n’est pas terminée.'
            : 'Le document n’a pas pu être téléchargé. Réessayez.',
      });
    }
  };
  const save = (item: DocumentItem) => fetch(item, saveFile);
  const open = host && ((item: DocumentItem) => (isWaiting(item) ? Promise.resolve() : fetch(item, host.openFile)));
  const remove = (item: DocumentItem) => {
    if (item.trash === 'ALLOWED') trash(item);
  };
  const menu =
    host &&
    (async (item: DocumentItem) => {
      const off = isWaiting(item);
      const { shareable, sendable } = allowed(item);
      const line = { id: '', label: '' };
      const picked = await host.menu([
        { id: 'open', label: 'Ouvrir', off },
        { id: 'save', label: 'Télécharger', off },
        ...(item.caseId ? [line, { id: 'case', label: 'Voir le dossier du débiteur' }] : []),
        ...(shareable || sendable ? [line] : []),
        ...(shareable ? [{ id: 'share', label: 'Partager au créancier…' }] : []),
        ...(sendable ? [{ id: 'send', label: 'Envoyer…', off: !!soon('document-sending') }] : []),
        ...(item.trash ? [line, { id: 'trash', label: 'Supprimer…', off: item.trash !== 'ALLOWED' }] : []),
      ]);
      if (picked === 'open') await open?.(item);
      else if (picked === 'save') await save(item);
      else if (picked === 'case') void navigate(`/debiteurs/${item.caseId}`);
      else if (picked === 'share') share(item);
      else if (picked === 'send') send(item, (text) => text && toast({ tone: 'danger', message: `Le document n’est pas parti : ${text}.` }));
      else if (picked === 'trash') remove(item);
    });
  return { save, open, menu, remove };
}
