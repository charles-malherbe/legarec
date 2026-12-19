import {
  creditorFileComments,
  DOCUMENT_CATEGORIES,
  DOCUMENT_SENDING_REFUSALS,
  DOCUMENT_TRASH_DAYS,
  DOCUMENT_TRASH_REFUSALS,
  documentHistory,
  documentSendingRefusal,
  formatDate,
  formatDateTime,
  type DocumentItem,
} from '@legarec/contracts';
import { ApiError, download, saveFile } from '@legarec/platform';
import { Alerte, Badge, Bouton, EtatListe, useConfirm, useFenetre, usePages, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState, type Ref } from 'react';
import { Link } from 'react-router';
import { useApi, useChange } from '../../app/data';
import { soon } from '../../app/features';
import { TexteSuivi } from '../../shared/TexteSuivi';
import { AttachToCase } from './AttachToCase';
import { saveDocument } from './documentFiles';
import { DocumentPreview } from './DocumentPreview';
import css from './Documents.module.css';

interface Props {
  item: DocumentItem;
  /** Back to the document in the list, when the detail is under it (narrow page). */
  onBack: () => void;
  ref?: Ref<HTMLElement>;
  /** Always under its list, as in « Documents » of a case: never a column beside it. */
  under?: boolean;
}

/** « Aperçu du document »: what it is, where it stands, and what may be done with it. */
export function DocumentDetail({ item, onBack, ref, under }: Props) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const openWindow = useFenetre();
  // Why « Envoyer » was refused (question 210), for the document it was asked for: nothing has left.
  const [refusal, setRefusal] = useState<{ id: string; text: string } | null>(null);
  // Enlarged across the page, to be read without being downloaded.
  const [wide, setWide] = useState(false);
  const { scanned, shareable, sendable, why } = allowed(item);
  const fetchFile = async () => {
    try {
      await saveDocument(item);
    } catch (error) {
      toast({
        message:
          error instanceof ApiError && error.status === 409
            ? 'Ce document n’est pas encore disponible : l’analyse antivirus est en cours.'
            : 'Le document n’a pas pu être téléchargé. Réessayez dans un instant.',
      });
    }
  };
  // The original that left with the access code (question 118): the Director alone, each reading noted in the audit.
  const fetchOriginal = () =>
    confirm({
      title: 'Télécharger l’original avec le code d’accès ?',
      body: 'C’est le courrier tel qu’il est parti, avec le code d’accès du débiteur. Votre consultation est inscrite au journal d’audit. Ne le transmettez pas : la copie du dossier n’a pas de code.',
      confirmLabel: 'Télécharger l’original',
      details: [{ k: 'Document', v: item.name }],
      onConfirm: async () => {
        try {
          const { blob, name } = await download(`/documents/${encodeURIComponent(item.id)}/original`);
          saveFile(blob, name);
        } catch {
          toast({ message: 'L’original n’a pas pu être téléchargé. Réessayez dans un instant.' });
        }
      },
    });
  const share = () =>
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
  const send = () =>
    confirm({
      title: 'Envoyer ce document ?',
      body: 'L’envoi part immédiatement et est ajouté à l’historique du dossier.',
      confirmLabel: 'Envoyer',
      details: [
        { k: 'Document', v: item.name },
        { k: 'Destinataire', v: item.debtor },
      ],
      onConfirm: async () => {
        setRefusal(null);
        try {
          await change(`/documents/${item.id}/send`);
        } catch (error) {
          const reason = refusalOf(error);
          if (!reason) throw error;
          setRefusal({ id: item.id, text: reason });
          return;
        }
        toast({ message: 'Document envoyé.' });
      },
    });
  // « Mettre à la corbeille » (17/12/2026): out of every list at once, restored from « Corbeille » for 30 days.
  const trash = () =>
    confirm({
      title: 'Mettre ce document à la corbeille ?',
      body: `Il disparaît des listes et du dossier. Vous pouvez le restaurer depuis « Corbeille » pendant ${DOCUMENT_TRASH_DAYS} jours ; il est ensuite effacé définitivement.`,
      confirmLabel: 'Mettre à la corbeille',
      tone: 'danger',
      details: [{ k: 'Document', v: item.name }, ...(item.caseId ? [{ k: 'Dossier', v: `${item.debtor} · ${item.creditor}` }] : [])],
      onConfirm: async () => {
        await change(`/documents/${item.id}/trash`);
        toast({ message: 'Document mis à la corbeille.', undo: () => void change(`/documents/${item.id}/restore`) });
      },
    });
  return (
    <aside ref={ref} aria-label="Aperçu du document" className={`${layout.card} ${css.aside}`} data-wide={wide || undefined} data-under={under || undefined}>
      <div className={css.back}>
        <Bouton variant="link" size="sm" icon="arrow-left" label="Retour à la liste" onPress={onBack} />
      </div>
      <DocumentPreview item={item} wide={wide} />
      <div className={`${layout.stack} ${css.details}`}>
        <div className={layout.text}>
          {/* Reached from the list when the detail is under it: the focus comes here. */}
          <h2 className={css.h2} tabIndex={-1}>
            {item.name}
          </h2>
          <span className={layout.hint}>
            {DOCUMENT_CATEGORIES[item.category]} · {item.kind} · {item.size}
          </span>
        </div>
        <dl className={css.facts}>
          <div>
            <dt>Dossier</dt>
            <dd>
              {item.caseId ? (
                <Link to={`/debiteurs/${item.caseId}`} className={layout.link}>
                  {item.debtor}
                </Link>
              ) : (
                'À classer : aucun dossier'
              )}
            </dd>
          </div>
          <div>
            <dt>Créancier</dt>
            <dd>{item.creditor}</dd>
          </div>
          <div>
            <dt>Créé par</dt>
            <dd>{item.author}</dd>
          </div>
          <div>
            <dt>Ajouté le</dt>
            <dd>{formatDate(item.date)}</dd>
          </div>
          <div>
            <dt>Statut</dt>
            <dd>
              <Badge label={item.status} tone={item.tone} />
            </dd>
          </div>
          <div>
            <dt>Antivirus</dt>
            <dd>{item.state === 'SCANNING' ? 'Analyse en cours' : `${item.state === 'BLOCKED' ? 'Fichier bloqué' : 'Aucune menace'}${on(item.scannedOn)}`}</dd>
          </div>
          <div>
            <dt>Partage</dt>
            <dd>{[item.sharedOn && `Créancier${on(item.sharedOn)}`, item.visibleToDebtor && 'Débiteur'].filter(Boolean).join(', ') || 'Non partagé'}</dd>
          </div>
          {item.creditorFile && (
            <div>
              <dt>Commentaires</dt>
              <dd>{creditorFileComments(item.creditorFile.comments)}</dd>
            </div>
          )}
          {/* The last sending of the document, once there is one. */}
          {item.tracking !== '—' && (
            <div>
              <dt>Suivi</dt>
              <dd>
                <TexteSuivi text={item.tracking} />
              </dd>
            </div>
          )}
        </dl>
        {why && <p className={css.why}>{why}</p>}
        <div className={layout.inline}>
          {item.state !== 'BLOCKED' && <Bouton label="Télécharger" disabled={!scanned} onPress={() => void fetchFile()} />}
          {/* To file (06/12/2026): it joins a case; a file blocked by the antivirus joins none. Its key is not the one of the
              history, beside it: two children of the same key would leave one behind. */}
          {!item.caseId && item.state !== 'BLOCKED' && <AttachToCase key={`rattacher-${item.id}`} item={item} />}
          {item.sealedOriginal && <Bouton variant="secondary" label="Original avec code" onPress={fetchOriginal} />}
          {shareable && <Bouton variant="secondary" label="Partager au créancier" onPress={share} />}
          {sendable && <Bouton variant="secondary" label="Envoyer" onPress={send} soon={soon('document-sending')} />}
          {scanned && item.kind !== 'DOCX' && (
            <span className={css.enlarge}>
              <Bouton
                variant="secondary"
                icon={wide ? 'search-minus' : 'eye'}
                label={wide ? 'Réduire l’aperçu' : 'Agrandir l’aperçu'}
                onPress={({ currentTarget }) => {
                  setWide((value) => !value);
                  // It moves under the list, or back beside it: once there, it is brought into view.
                  requestAnimationFrame(() => currentTarget.closest('aside')?.scrollIntoView({ block: 'start' }));
                }}
              />
            </span>
          )}
          {scanned && item.kind !== 'DOCX' && (
            <Bouton
              variant="secondary"
              label="Ouvrir dans une fenêtre"
              title="Pour le comparer à un autre document"
              onPress={() => openWindow({ id: item.id, title: item.name, content: <DocumentPreview fill wide item={item} /> })}
            />
          )}
          <HistoryButton key={item.id} id={item.id} />
          {item.trash === 'ALLOWED' && <Bouton variant="danger-outline" icon="trash" label="Mettre à la corbeille" onPress={trash} />}
        </div>
        {item.trash && item.trash !== 'ALLOWED' && <p className={css.why}>Ne peut pas aller à la corbeille : {DOCUMENT_TRASH_REFUSALS[item.trash]}.</p>}
        {refusal?.id === item.id && <Alerte tone="danger" compact text={`Le document n’est pas parti : ${refusal.text}.`} />}
      </div>
    </aside>
  );
}

/** « le 12/11/2026 », after what happened that day; nothing without a day. */
const on = (day: string | null) => (day ? ` · le ${formatDate(day)}` : '');

/** What the API would accept for this document, so that no button leads to a refusal; and, in words, why one is missing. */
function allowed(item: DocumentItem) {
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

/**
 * « Historique » of a document: what the role may read of its life, shown under the actions when asked for; in pages of
 * 10 events once longer (requests of the user, 14/12/2026: « historique sur plusieurs pages si trop long », then « Quand
 * historique fichier de la page /documents trop long sur plusieurs page »: 25 lines made the panel too long).
 */
const HISTORY_SIZES = [10, 25, 50] as const;
function HistoryButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const { data, error, refetch } = useApi(documentHistory, `/documents/${id}/history`);
  const pages = usePages(data?.items ?? [], 'événements', 'Pagination de l’historique du document', '', HISTORY_SIZES);
  const list = `historique-${id}`;
  return (
    <>
      <Bouton
        variant="secondary"
        label={data ? `Historique (${data.items.length})` : 'Historique'}
        expanded={open}
        controls={list}
        onPress={() => setOpen((value) => !value)}
      />
      {open && (
        <div id={list} className={css.panel}>
          {!data ? (
            <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} compact />
          ) : (
            <>
              <ol className={layout.timeline} aria-label="Historique du document">
                {pages.shown.map((item, index) => (
                  <li key={`${item.at}:${index}`}>
                    <span aria-hidden className={layout.dot} data-tone={item.tone === 'neutral' ? undefined : item.tone} />
                    <span className={layout.text}>
                      <strong className={layout.strong}>{item.title}</strong>
                      {item.detail && <span>{item.detail}</span>}
                      <span className={layout.hint}>
                        {formatDateTime(item.at)}
                        {item.who ? ` · ${item.who}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
              {pages.bar}
            </>
          )}
        </div>
      )}
    </>
  );
}
