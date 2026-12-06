import { DOCUMENT_CATEGORIES, DOCUMENT_SENDING_REFUSALS, documentHistory, documentSendingRefusal, formatDateTime, type DocumentItem } from '@legarec/contracts';
import { ApiError, download, saveFile } from '@legarec/platform';
import { Alerte, Bouton, EtatListe, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState, type Ref } from 'react';
import { Link } from 'react-router';
import { useApi, useChange } from '../../app/data';
import { soon } from '../../app/features';
import { AttachToCase } from './AttachToCase';
import { saveDocument } from './documentFiles';
import { DocumentPreview } from './DocumentPreview';
import css from './Documents.module.css';

interface Props {
  item: DocumentItem;
  /** Back to the document in the list, when the detail is under it (narrow page). */
  onBack: () => void;
  ref?: Ref<HTMLElement>;
}

/** « Aperçu du document »: what it is, where it stands, and what may be done with it. */
export function DocumentDetail({ item, onBack, ref }: Props) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  // Why « Envoyer » was refused (question 210), for the document it was asked for: nothing has left.
  const [refusal, setRefusal] = useState<{ id: string; text: string } | null>(null);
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
      body: 'Le document devient visible dans l’espace créancier. Vérifiez qu’il ne contient pas le code d’accès du débiteur : ce code ouvre les dossiers de tous ses créanciers.',
      confirmLabel: 'Partager',
      details: [
        { k: 'Document', v: item.name },
        { k: 'Créancier', v: item.creditor },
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
  return (
    <aside ref={ref} aria-label="Aperçu du document" className={`${layout.card} ${css.aside}`}>
      <div className={css.back}>
        <Bouton variant="link" size="sm" icon="arrow-left" label="Retour à la liste" onPress={onBack} />
      </div>
      <DocumentPreview item={item} />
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
        <dl className={layout.facts}>
          <div>
            <dt>Dossier</dt>
            <dd>
              {item.caseId ? (
                <Link to={`/debiteurs/${item.caseId}`} className={layout.link}>
                  {item.debtor}
                </Link>
              ) : (
                item.debtor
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
            <dt>Statut</dt>
            <dd>{item.status}</dd>
          </div>
          {/* The last sending of the document, once there is one. */}
          {item.tracking !== '—' && (
            <div>
              <dt>Suivi</dt>
              <dd>{item.tracking}</dd>
            </div>
          )}
        </dl>
        <div className={layout.inline}>
          <Bouton label="Télécharger" onPress={() => void fetchFile()} />
          {/* To file (06/12/2026): it joins a case; a file blocked by the antivirus joins none. Its key is not the one of the
              history, beside it: two children of the same key would leave one behind. */}
          {!item.caseId && item.state !== 'BLOCKED' && <AttachToCase key={`rattacher-${item.id}`} item={item} />}
          {item.sealedOriginal && <Bouton variant="secondary" label="Original avec code" onPress={fetchOriginal} />}
          <Bouton variant="secondary" label="Partager au créancier" onPress={share} />
          <Bouton variant="secondary" label="Envoyer" onPress={send} soon={soon('document-sending')} />
          <HistoryButton key={item.id} id={item.id} />
        </div>
        {refusal?.id === item.id && <Alerte tone="danger" compact text={`Le document n’est pas parti : ${refusal.text}.`} />}
      </div>
    </aside>
  );
}

/** Why the API refused to post a document (409), in the words of the firm; null for any other failure. */
function refusalOf(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const code = documentSendingRefusal.safeParse((error.body as { code?: unknown } | null)?.code);
  return code.success ? DOCUMENT_SENDING_REFUSALS[code.data] : null;
}

/** « Historique » of a document: what the role may read of its life, shown under the actions when asked for. */
function HistoryButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const { data, error, refetch } = useApi(documentHistory, `/documents/${id}/history`);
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
        <div id={list} className={layout.grow}>
          {!data ? (
            <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} compact />
          ) : (
            <ol className={layout.timeline} aria-label="Historique du document">
              {data.items.map((item, index) => (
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
          )}
        </div>
      )}
    </>
  );
}
