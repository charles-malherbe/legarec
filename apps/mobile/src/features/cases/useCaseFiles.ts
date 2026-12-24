import { DOCUMENT_CATEGORIES, importedDocument } from '@legarec/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { weight, type PickedFile } from '../../lib/files';
import { CASE_FILE_MAX } from '../../lib/handed';
import { failureText, useConfirm, useToast } from '../../ui/feedback';

/** Why the API refused a file dropped in the case. */
const REFUSALS: Partial<Record<number, string>> = {
  403: 'vous n’agissez pas sur ce dossier',
  404: 'dossier introuvable',
  409: 'le dossier est clos',
  413: 'fichier trop lourd',
  415: 'format non accepté',
  422: 'fichier vide ou trop lourd',
};
const files = (count: number) => `${count} fichier${count > 1 ? 's' : ''}`;

/** Files dropped in a case, after a confirmation, wherever they come from: the phone, its camera, another application. */
export function useCaseFiles() {
  const toast = useToast();
  const confirm = useConfirm();
  const queries = useQueryClient();
  const [sending, setSending] = useState(false);
  const send = async (caseId: string, batch: readonly PickedFile[]) => {
    setSending(true);
    const missed: PickedFile[] = [];
    let reason = '';
    // One after the other: a refused file never stops the others.
    for (const file of batch) {
      try {
        await api(importedDocument, `/documents/import?${new URLSearchParams({ caseId }).toString()}`, { method: 'POST', file: await file.read() });
      } catch (failure) {
        missed.push(file);
        reason = (failure instanceof ApiError && REFUSALS[failure.status]) || failureText(failure);
      }
    }
    if (missed.length < batch.length) await queries.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'session' });
    setSending(false);
    toast(
      missed.length === 0
        ? { message: `${files(batch.length)} dans le dossier.` }
        : { tone: 'danger', message: `${files(missed.length)} non déposé${missed.length > 1 ? 's' : ''} sur ${batch.length} : ${reason}` },
    );
    return missed;
  };
  /** `onSent` receives the files that did not reach the case. */
  const propose = (target: { id: string; label: string }, batch: readonly PickedFile[], onSent?: (missed: PickedFile[]) => void) => {
    if (batch.some((file) => file.size > CASE_FILE_MAX)) return toast({ tone: 'danger', message: 'Un fichier dépasse 10 Mo : retirez-le, puis recommencez.' });
    confirm({
      title: `Déposer ${files(batch.length)} dans ce dossier ?`,
      body: `Chaque fichier va dans ce dossier seulement ; il s’ouvre une fois analysé par l’antivirus. S’il cite une seule facture du dossier, il est classé dans « ${DOCUMENT_CATEGORIES.INVOICE} » et le débiteur peut le télécharger dans son espace ; sinon, dans « ${DOCUMENT_CATEGORIES.EVIDENCE} ».`,
      confirmLabel: 'Déposer',
      details: [{ k: 'Dossier', v: target.label }, ...batch.map((file) => ({ k: 'Fichier', v: `${file.name} · ${weight(file.size)}` }))],
      onConfirm: async () => {
        const missed = await send(target.id, batch);
        onSent?.(missed);
      },
    });
  };
  return { sending, propose };
}
