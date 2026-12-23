import { DOCUMENT_TRASH_DAYS, type DocumentItem } from '@legarec/contracts';
import { useConfirm, useToast } from '@legarec/ui';
import { useChange } from '../../app/data';

/** « Supprimer » (17/12/2026, so named since 23/12/2026): out of every list at once, restored from « Corbeille » for 30 days. */
export function useTrash() {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  return (item: DocumentItem) =>
    confirm({
      title: 'Supprimer ce document ?',
      body: `Il disparaît des listes et du dossier. Vous pouvez le restaurer depuis « Corbeille » pendant ${DOCUMENT_TRASH_DAYS} jours ; il est ensuite effacé définitivement.`,
      confirmLabel: 'Supprimer',
      tone: 'danger',
      details: [{ k: 'Document', v: item.name }, ...(item.caseId ? [{ k: 'Dossier', v: `${item.debtor} · ${item.creditor}` }] : [])],
      onConfirm: async () => {
        await change(`/documents/${item.id}/trash`);
        toast({ message: 'Document supprimé, gardé dans la corbeille.', undo: () => void change(`/documents/${item.id}/restore`) });
      },
    });
}
