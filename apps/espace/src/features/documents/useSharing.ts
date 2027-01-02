import { creditorFileComments, DOCUMENT_SENDING_REFUSALS, documentSendingRefusal, type DocumentItem } from '@legarec/contracts';
import { ApiError, download } from '@legarec/platform';
import { useConfirm, useToast, useApercuPdf } from '@legarec/ui';
import { useChange } from '../../app/data';

/** What the API would accept for this document, so that no button leads to a refusal; and, in words, why one is missing. */
export function allowed(item: DocumentItem) {
  const scanned = item.state !== 'SCANNING' && item.state !== 'BLOCKED';
  const free = scanned && !!item.caseId && item.canAct && !item.containsAccessCode;
  return {
    scanned,
    shareable: free && !item.sharedOn,
    sendable: free && item.kind === 'PDF' && !item.creditorFile,
    why:
      item.state === 'BLOCKED'
        ? 'L’antivirus a bloqué ce fichier : il ne peut être ni téléchargé, ni partagé, ni envoyé.'
        : item.caseId && !item.canAct
          ? 'Lecture seule : ce dossier est suivi par un autre collaborateur.'
          : !scanned
            ? 'Le téléchargement, le partage et l’envoi attendent la fin de l’analyse antivirus.'
            : !item.caseId
              ? 'Rattachez ce document à un dossier pour le partager ou l’envoyer.'
              : item.containsAccessCode
                ? 'Ce document contient le code d’accès du débiteur : il ne peut être ni partagé, ni envoyé.'
                : item.kind !== 'PDF'
                  ? 'Seul un PDF part par courrier.'
                  : item.creditorFile
                    ? 'Dossier préparé pour le créancier : il ne part jamais au débiteur.'
                    : null,
  };
}

/** Why the API refused to post a document (409), in the words of the firm; null for any other failure. */
function refusalOf(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const code = documentSendingRefusal.safeParse((error.body as { code?: unknown } | null)?.code);
  return code.success ? DOCUMENT_SENDING_REFUSALS[code.data] : null;
}

/** What shows a document to someone else, or opens its sealed original: always after a confirmation that sums it up. */
export function useSharing() {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const show = useApercuPdf();
  // The original that left with the access code (question 118): the Director alone, each reading noted in the audit.
  const original = (item: DocumentItem) =>
    confirm({
      title: 'Ouvrir l’original avec le code d’accès ?',
      body: 'C’est le courrier tel qu’il est parti, avec le code d’accès du débiteur. Votre consultation est inscrite au journal d’audit. Ne le transmettez pas : la copie du dossier n’a pas de code.',
      confirmLabel: 'Ouvrir l’original',
      details: [{ k: 'Document', v: item.name }],
      onConfirm: async () => {
        try {
          const { blob, name } = await download(`/documents/${encodeURIComponent(item.id)}/original`);
          show({ blob, name, title: `Original avec code : ${item.name}` });
        } catch {
          toast({ message: 'L’original n’a pas pu être ouvert. Réessayez dans un instant.' });
        }
      },
    });
  const share = (item: DocumentItem) =>
    confirm({
      title: 'Partager ce document au créancier ?',
      body: `${item.creditorFile?.comments ? 'Ce dossier contient des commentaires internes : le créancier pourra les lire et garder le fichier. ' : ''}Le document devient visible dans l’espace créancier. Vérifiez qu’il ne contient pas le code d’accès du débiteur : ce code ouvre les dossiers de tous ses créanciers.`,
      confirmLabel: 'Partager',
      details: [
        { k: 'Document', v: item.name },
        { k: 'Créancier', v: item.creditor },
        ...(item.creditorFile ? [{ k: 'Commentaires', v: creditorFileComments(item.creditorFile.comments) }] : []),
      ],
      onConfirm: async () => {
        await change(`/documents/${item.id}/share`);
        toast({ message: 'Document partagé au créancier.' });
      },
    });
  /** `onRefusal`: why the API refused, null when it is asked again; nothing has left. */
  const send = (item: DocumentItem, onRefusal: (reason: string | null) => void) =>
    confirm({
      title: 'Envoyer ce document ?',
      body: 'L’envoi part immédiatement et est ajouté à l’historique du dossier.',
      confirmLabel: 'Envoyer',
      details: [
        { k: 'Document', v: item.name },
        { k: 'Destinataire', v: item.debtor },
      ],
      onConfirm: async () => {
        onRefusal(null);
        try {
          await change(`/documents/${item.id}/send`);
        } catch (error) {
          const reason = refusalOf(error);
          if (!reason) throw error;
          onRefusal(reason);
          return;
        }
        toast({ message: 'Document envoyé.' });
      },
    });
  return { original, share, send };
}
