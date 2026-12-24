import {
  creditorFileComments,
  DOCUMENT_SENDING_REFUSALS,
  DOCUMENT_TRASH_DAYS,
  documentSendingRefusal,
  formatDate,
  importedDocument,
  type DocumentCategory,
  type DocumentItem,
} from '@legarec/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { openFile, pickFiles, weight, type PickedFile } from '../../lib/files';
import { counted, namesOf } from '../../lib/groups';
import { failureText, useConfirm, useToast } from '../../ui/feedback';
import type { Tone } from '../../ui/theme';

/** The colour of each category, as on the web portal (documentFiles.ts). */
export const CATEGORY_TONE: Record<DocumentCategory, Tone> = {
  REMINDER_LETTER: 'info',
  FORMAL_NOTICE: 'warning',
  PAYMENT_PLAN: 'success',
  INVOICE: 'marine',
  EVIDENCE: 'neutral',
  COURT: 'danger',
  REMITTANCE: 'teal',
  RECEIPT: 'success',
};
export const documentPath = (id: string) => `/documents/${encodeURIComponent(id)}`;

/** Opens a file; `busy` names the one being read. */
export function useOpenDocument() {
  const toast = useToast();
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const read = async (id: string, path: string) => {
    setBusy(id);
    try {
      await openFile(path);
    } catch (failure) {
      toast({
        tone: 'danger',
        message:
          failure instanceof ApiError && failure.status === 409
            ? 'Ce document n’est pas encore disponible : son analyse antivirus n’est pas terminée.'
            : 'Le document n’a pas pu être ouvert. Réessayez.',
      });
    } finally {
      setBusy(null);
    }
  };
  const open = (item: DocumentItem) => {
    const path = `${documentPath(item.id)}/file`;
    if (!item.auditedReading) return void read(item.id, path);
    confirm({
      title: 'Ouvrir ce document ?',
      body: 'Ce document n’est rattaché à aucun de vos dossiers : son ouverture est inscrite au journal d’audit, comme un téléchargement.',
      confirmLabel: 'Ouvrir',
      details: [{ k: 'Document', v: item.name }],
      onConfirm: () => read(item.id, path),
    });
  };
  /** The original that left with the access code (question 118): the Director alone, each reading noted in the audit. */
  const openOriginal = (item: DocumentItem) =>
    confirm({
      title: 'Ouvrir l’original avec le code d’accès ?',
      body: 'C’est le courrier tel qu’il est parti, avec le code d’accès du débiteur. Votre consultation est inscrite au journal d’audit. Ne le transmettez pas : la copie du dossier n’a pas de code.',
      confirmLabel: 'Ouvrir l’original',
      details: [{ k: 'Document', v: item.name }],
      onConfirm: () => read(item.id, `${documentPath(item.id)}/original`),
    });
  return { busy, read, open, openOriginal };
}

/** Why the API refused to post a document (409), in the words of the firm; null for any other failure. */
export function sendingRefusalOf(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const code = documentSendingRefusal.safeParse(error.code);
  return code.success ? DOCUMENT_SENDING_REFUSALS[code.data] : null;
}

/** What the API would accept for this document, so that no button leads to a refusal; and, in words, why one is missing. */
export function allowed(item: DocumentItem) {
  const scanned = item.state !== 'SCANNING' && item.state !== 'BLOCKED';
  const free = scanned && !!item.caseId && item.canAct && !item.containsAccessCode;
  const why = () => {
    if (item.state === 'BLOCKED') return 'L’antivirus a bloqué ce fichier : il ne peut être ni ouvert, ni partagé, ni envoyé.';
    if (item.caseId && !item.canAct) return 'Lecture seule : ce dossier est suivi par un autre collaborateur.';
    if (!scanned) return 'L’ouverture, le partage et l’envoi attendent la fin de l’analyse antivirus.';
    if (!item.caseId) return 'Rattachez ce document à un dossier pour le partager ou l’envoyer.';
    if (item.containsAccessCode) return 'Ce document contient le code d’accès du débiteur : il ne peut être ni partagé, ni envoyé.';
    if (item.kind !== 'PDF') return 'Seul un PDF part par courrier.';
    if (item.creditorFile) return 'Dossier préparé pour le créancier : il ne part jamais au débiteur.';
    return null;
  };
  return { scanned, shareable: free && !item.sharedOn, sendable: free && item.kind === 'PDF' && !item.creditorFile, why: why() };
}

/** What changes documents, one or several, always after a confirmation. `onDone` receives those that failed. */
export function useDocumentActions() {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  /** One after the other: one that fails never stops the others. */
  const each = async (items: DocumentItem[], act: string) => {
    const done: DocumentItem[] = [];
    const failed: DocumentItem[] = [];
    let last: unknown;
    for (const item of items)
      try {
        await change(`${documentPath(item.id)}/${act}`);
        done.push(item);
      } catch (error) {
        last = error;
        failed.push(item);
      }
    return { done, failed, last };
  };
  const agree = (count: number) => (count > 1 ? 's' : '');
  const share = (items: DocumentItem[], onDone?: (failed: DocumentItem[]) => void) => {
    const comments = items.reduce((sum, item) => sum + (item.creditorFile?.comments ?? 0), 0);
    const one = items.length === 1;
    confirm({
      title: one ? 'Partager ce document au créancier ?' : `Partager ${counted(items.length, 'document')} au créancier ?`,
      body: `${comments ? 'Des commentaires internes sont dans ce dossier : le créancier pourra les lire et garder le fichier. ' : ''}${
        one
          ? 'Le document devient visible dans l’espace créancier. Vérifiez qu’il ne contient pas'
          : 'Les documents deviennent visibles dans l’espace de leur créancier. Vérifiez qu’aucun ne contient'
      } le code d’accès du débiteur : ce code ouvre les dossiers de tous ses créanciers.`,
      confirmLabel: 'Partager',
      details: [
        { k: one ? 'Document' : 'Documents', v: namesOf(items.map((item) => item.name)) },
        { k: 'Créancier', v: namesOf([...new Set(items.map((item) => item.creditor))]) },
        ...(comments ? [{ k: 'Commentaires', v: creditorFileComments(comments) }] : []),
      ],
      onConfirm: async () => {
        const { done, failed, last } = await each(items, 'share');
        if (!done.length) throw last;
        onDone?.(failed);
        toast({
          tone: failed.length ? 'danger' : undefined,
          message: `${counted(done.length, 'document')} partagé${agree(done.length)} au créancier${failed.length ? ` ; ${counted(failed.length, 'document')} n’a pas pu l’être et reste sélectionné` : ''}.`,
        });
      },
    });
  };
  const trash = (items: DocumentItem[], onDone?: (failed: DocumentItem[]) => void) => {
    const going = items.filter((item) => item.trash === 'ALLOWED');
    const kept = items.length - going.length;
    const one = going.length === 1;
    confirm({
      tone: 'danger',
      title: one ? 'Supprimer ce document ?' : `Supprimer ${counted(going.length, 'document')} ?`,
      body: `${one ? 'Il disparaît' : 'Ils disparaissent'} des listes et des dossiers. Vous pouvez ${one ? 'le' : 'les'} restaurer depuis « Corbeille » pendant ${DOCUMENT_TRASH_DAYS} jours, puis l’effacement est définitif.${
        kept ? ` ${counted(kept, 'document')} sélectionné${kept > 1 ? 's restent' : ' reste'} : preuve, document communiqué ou en cours d’analyse.` : ''
      }`,
      confirmLabel: 'Supprimer',
      details: [{ k: one ? 'Document' : 'Documents', v: namesOf(going.map((item) => item.name)) }],
      onConfirm: async () => {
        const { done, failed, last } = await each(going, 'trash');
        if (!done.length) throw last;
        onDone?.(failed);
        toast({
          tone: failed.length ? 'danger' : undefined,
          message: failed.length
            ? `${counted(done.length, 'document')} supprimé${agree(done.length)} ; ${counted(failed.length, 'document')} n’a pas pu l’être et reste sélectionné.`
            : `${counted(done.length, 'document')} supprimé${agree(done.length)}, gardé${agree(done.length)} dans la corbeille.`,
          undo: () =>
            void each(done, 'restore').then((back) => {
              if (back.failed.length) toast({ tone: 'danger', message: failureText(back.last) });
            }),
        });
      },
    });
  };
  /** Posts a PDF to the debtor; `onRefused` receives why nothing has left (question 210). */
  const send = (item: DocumentItem, onRefused: (reason: string | null) => void) =>
    confirm({
      title: 'Envoyer ce document ?',
      body: 'L’envoi part immédiatement et est ajouté à l’historique du dossier.',
      confirmLabel: 'Envoyer',
      details: [
        { k: 'Document', v: item.name },
        { k: 'Destinataire', v: item.debtor },
      ],
      onConfirm: async () => {
        onRefused(null);
        try {
          await change(`${documentPath(item.id)}/send`);
        } catch (error) {
          const reason = sendingRefusalOf(error);
          if (!reason) throw error;
          return onRefused(reason);
        }
        toast({ message: 'Document envoyé.' });
      },
    });
  return { share, trash, send };
}

const MAX_BYTES = 25 * 1024 * 1024;
const TYPES = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/png', 'image/jpeg'];
/** « Importer des fichiers »: each one attached to its case by invoice number, or left to file. */
export function useImportDocuments() {
  const confirm = useConfirm();
  const toast = useToast();
  const queries = useQueryClient();
  const [sending, setSending] = useState(false);
  const send = async (batch: PickedFile[]) => {
    setSending(true);
    let attached = 0;
    let filed = 0;
    let reason = '';
    for (const file of batch)
      try {
        const { status } = await api(importedDocument, '/documents/import', { method: 'POST', file: await file.read() });
        if (status === 'ATTACHED') attached += 1;
        else filed += 1;
      } catch (error) {
        reason = error instanceof ApiError && error.status === 415 ? 'format refusé.' : failureText(error);
      }
    setSending(false);
    if (attached + filed) await queries.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'session' });
    const failed = batch.length - attached - filed;
    toast({
      tone: failed ? 'danger' : undefined,
      message: `Fichiers importés : ${attached} rattaché${agree(attached)}, ${filed} à classer.${failed ? ` ${failed} en échec : ${reason}` : ''}`,
    });
  };
  const agree = (count: number) => (count > 1 ? 's' : '');
  const start = async () => {
    const picked = await pickFiles(TYPES, true);
    if (!picked.length) return;
    if (picked.some((file) => file.size > MAX_BYTES)) return toast({ tone: 'danger', message: 'Un fichier dépasse 25 Mo : retirez-le, puis recommencez.' });
    confirm({
      title: `Importer ${counted(picked.length, 'fichier')} ?`,
      body: 'Les fichiers sont rattachés automatiquement à leur dossier par numéro de facture. Les fichiers non reconnus restent à classer.',
      confirmLabel: 'Importer',
      details: picked.map((file) => ({ k: 'Fichier', v: `${file.name} · ${weight(file.size)}` })),
      onConfirm: () => send(picked),
    });
  };
  return { sending, start };
}
export const onDay = (day: string | null) => (day ? ` le ${formatDate(day)}` : '');
