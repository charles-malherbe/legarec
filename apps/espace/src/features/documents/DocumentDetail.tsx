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
import { Alerte, Badge, Bouton, Chronologie, EtatListe, Faits, FenetreModale, useFenetre, usePages, TexteIdentifiants } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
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
  onClose: () => void;
  /** The documents of the list on each side of this one: read one after the other without closing. */
  before?: () => void;
  after?: () => void;
}

/**
 * The document picked in a list, in a window over the page (02/01/2027): its page first, beside it what it is, where it
 * stands and what may be done with it, « Télécharger » included. It was a block under the list, far from the line picked.
 */
export function DocumentDetail({ item, onClose, before, after }: Props) {
  const openWindow = useFenetre();
  const trash = useTrash();
  // Why « Envoyer » was refused (question 210), for the document it was asked for: nothing has left.
  const [refusal, setRefusal] = useState<{ id: string; text: string } | null>(null);
  const { scanned, shareable, sendable, why } = allowed(item);
  const { save, open } = useDocumentActions();
  const { original, share, send } = useSharing();
  return (
    <FenetreModale open title={item.name} description={`${DOCUMENT_CATEGORIES[item.category]} · ${item.kind} · ${item.size}`} onClose={onClose}>
      <aside aria-label="Aperçu du document" className={css.window}>
        <div className={css.windowBody}>
          <DocumentPreview item={item} wide={false} />
          <div className={layout.stack}>
            <div className={css.windowHead}>
              <Badge label={item.status} tone={item.tone} />
              {(before || after) && (
                <span className={layout.inline}>
                  <Bouton variant="secondary" size="sm" icon="chevron-left" iconOnly label="Document précédent" disabled={!before} onPress={() => before?.()} />
                  <Bouton variant="secondary" size="sm" icon="chevron-right" iconOnly label="Document suivant" disabled={!after} onPress={() => after?.()} />
                </span>
              )}
            </div>
            {/* What may be done first, in sight without scrolling; what it is, under it (26/12/2026). */}
            {why && <p className={css.why}>{why}</p>}
            <div className={css.buttons}>
              {item.state !== 'BLOCKED' && open && (
                <Bouton label="Ouvrir" title="Avec Word ou votre lecteur de PDF" disabled={!scanned} onPress={() => void open(item)} />
              )}
              {item.state !== 'BLOCKED' && (
                <Bouton variant={open ? 'secondary' : 'primary'} icon="download" label="Télécharger" disabled={!scanned} onPress={() => void save(item)} />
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
                  onPress={() => {
                    onClose();
                    openWindow({ id: item.id, title: item.name, content: <DocumentPreview fill wide item={item} /> });
                  }}
                />
              )}
              <HistoryButton key={item.id} id={item.id} />
              {item.trash === 'ALLOWED' && <Bouton variant="danger-outline" icon="trash" label="Supprimer" onPress={() => trash(item)} />}
            </div>
            {item.trash && item.trash !== 'ALLOWED' && <p className={css.why}>Ne peut pas être supprimé : {DOCUMENT_TRASH_REFUSALS[item.trash]}.</p>}
            {refusal?.id === item.id && <Alerte tone="danger" compact text={`Le document n’est pas parti : ${refusal.text}.`} />}
            <DocumentFacts item={item} />
          </div>
        </div>
      </aside>
    </FenetreModale>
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
