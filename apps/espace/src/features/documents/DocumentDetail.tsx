import {
  companyName,
  creditorFileComments,
  DOCUMENT_CATEGORIES,
  DOCUMENT_TRASH_REFUSALS,
  documentHistory,
  formatDate,
  formatDateTime,
  type DocumentItem,
} from '@legarec/contracts';
import { Alerte, Badge, Bouton, Chronologie, EtatListe, Faits, useFenetre, usePages, TexteIdentifiants } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState, type Ref } from 'react';
import { Link } from 'react-router';
import { useApi } from '../../app/data';
import { soon } from '../../app/features';
import { TexteSuivi } from '../../shared/TexteSuivi';
import { AttachToCase } from './AttachToCase';
import { DocumentPreview } from './DocumentPreview';
import css from './Documents.module.css';
import { useDocumentActions } from './useDocumentActions';
import { allowed, useSharing } from './useSharing';
import { useTrash } from './useTrash';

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
  const openWindow = useFenetre();
  const trash = useTrash();
  // Why « Envoyer » was refused (question 210), for the document it was asked for: nothing has left.
  const [refusal, setRefusal] = useState<{ id: string; text: string } | null>(null);
  const { scanned, shareable, sendable, why } = allowed(item);
  const { save, open } = useDocumentActions();
  const { original, share, send } = useSharing();
  return (
    <aside ref={ref} aria-label="Aperçu du document" className={`${layout.card} ${css.aside}`} data-under={under || undefined}>
      <div className={css.back}>
        <Bouton variant="link" size="sm" icon="arrow-left" label="Retour à la liste" onPress={onBack} />
      </div>
      <DocumentPreview item={item} wide={false} />
      <div className={`${layout.stack} ${css.details}`}>
        <div className={layout.text}>
          {/* Reached from the list when the detail is under it: the focus comes here. */}
          <h2 className={css.h2} tabIndex={-1}>
            {item.name}
          </h2>
          <span className={layout.hint}>
            {DOCUMENT_CATEGORIES[item.category]} · {item.kind} · {item.size}
          </span>
          <span>
            <Badge label={item.status} tone={item.tone} />
          </span>
        </div>
        {/* What may be done first, in sight without scrolling; what it is, under it (26/12/2026). */}
        {why && <p className={css.why}>{why}</p>}
        <div className={css.buttons}>
          {item.state !== 'BLOCKED' && open && (
            <Bouton label="Ouvrir" title="Avec Word ou votre lecteur de PDF" disabled={!scanned} onPress={() => void open(item)} />
          )}
          {item.state !== 'BLOCKED' && (
            <Bouton variant={open ? 'secondary' : 'primary'} label="Télécharger" disabled={!scanned} onPress={() => void save(item)} />
          )}
          {/* To file (06/12/2026): it joins a case; a file blocked by the antivirus joins none. Its key is not the one of the
              history, beside it: two children of the same key would leave one behind. */}
          {!item.caseId && item.state !== 'BLOCKED' && <AttachToCase key={`rattacher-${item.id}`} item={item} />}
          {item.sealedOriginal && <Bouton variant="secondary" label="Original avec code" onPress={() => original(item)} />}
          {shareable && <Bouton variant="secondary" label="Partager au créancier" onPress={() => share(item)} />}
          {sendable && (
            <Bouton
              variant="secondary"
              label="Envoyer"
              onPress={() => send(item, (text) => setRefusal(text ? { id: item.id, text } : null))}
              soon={soon('document-sending')}
            />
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
          {item.trash === 'ALLOWED' && <Bouton variant="danger-outline" icon="trash" label="Supprimer" onPress={() => trash(item)} />}
        </div>
        {item.trash && item.trash !== 'ALLOWED' && <p className={css.why}>Ne peut pas être supprimé : {DOCUMENT_TRASH_REFUSALS[item.trash]}.</p>}
        {refusal?.id === item.id && <Alerte tone="danger" compact text={`Le document n’est pas parti : ${refusal.text}.`} />}
        <DocumentFacts item={item} />
      </div>
    </aside>
  );
}

/** What it is, whose it is and what became of it. */
export function DocumentFacts({ item }: { item: DocumentItem }) {
  return (
    <Faits
      items={[
        [
          'Dossier',
          item.caseId ? (
            <Link to={`/debiteurs/${item.caseId}`} className={layout.link}>
              {companyName(item.debtor)}
            </Link>
          ) : (
            'À classer : aucun dossier'
          ),
        ],
        ['Créancier', companyName(item.creditor)],
        // The last sending of the document, once there is one.
        item.tracking !== '—' && ['Suivi', <TexteSuivi key="suivi" text={item.tracking} />],
        ['Partage', [item.sharedOn && `Créancier${on(item.sharedOn)}`, item.visibleToDebtor && 'Débiteur'].filter(Boolean).join(', ') || 'Non partagé'],
        ['Ajouté', `${formatDate(item.date)} · ${item.author}`],
        ['Antivirus', item.state === 'SCANNING' ? 'Analyse en cours' : `${item.state === 'BLOCKED' ? 'Fichier bloqué' : 'Aucune menace'}${on(item.scannedOn)}`],
        item.creditorFile && ['Commentaires', creditorFileComments(item.creditorFile.comments)],
      ]}
    />
  );
}

/** « le 12/11/2026 », after what happened that day; nothing without a day. */
const on = (day: string | null) => (day ? ` · le ${formatDate(day)}` : '');

/**
 * « Historique » of a document: what the role may read of its life, shown under the actions when asked for; in pages of
 * 10 events once longer (requests of the user, 14/12/2026: « historique sur plusieurs pages si trop long », then « Quand
 * historique fichier de la page /documents trop long sur plusieurs page »: 25 lines made the panel too long).
 */
const HISTORY_SIZES = [10, 25, 50] as const;
function HistoryButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const { data } = useApi(documentHistory, `/documents/${id}/history`);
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
          <DocumentHistory id={id} />
        </div>
      )}
    </>
  );
}

export function DocumentHistory({ id }: { id: string }) {
  const { data, error, refetch } = useApi(documentHistory, `/documents/${id}/history`);
  const pages = usePages(data?.items ?? [], 'événements', 'Pagination de l’historique du document', '', HISTORY_SIZES);
  if (!data) return <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} compact />;
  return (
    <>
      <Chronologie
        label="Historique du document"
        items={pages.shown.map((item, index) => ({
          id: `${item.at}:${index}`,
          tone: item.tone === 'neutral' ? undefined : item.tone,
          title: <TexteIdentifiants text={item.title} />,
          lines: [item.detail && <TexteIdentifiants key="detail" text={item.detail} />, `${formatDateTime(item.at)}${item.who ? ` · ${item.who}` : ''}`],
        }))}
      />
      {pages.bar}
    </>
  );
}
