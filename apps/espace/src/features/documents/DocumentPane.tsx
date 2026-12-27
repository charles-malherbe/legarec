import { companyName, DOCUMENT_CATEGORIES, DOCUMENT_TRASH_REFUSALS, type DocumentItem } from '@legarec/contracts';
import { Alerte, Badge, Bouton, Onglets, TexteIdentifiants, useFenetre } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { soon } from '../../app/features';
import { AttachToCase } from './AttachToCase';
import { DocumentFacts, DocumentHistory } from './DocumentDetail';
import { DocumentPreview } from './DocumentPreview';
import css from './Library.module.css';
import { useDocumentActions } from './useDocumentActions';
import { allowed, useSharing } from './useSharing';
import { useTrash } from './useTrash';

const VIEWS = { preview: 'Aperçu', facts: 'Détails', history: 'Historique' } as const;
export type PaneView = keyof typeof VIEWS;

interface Props {
  item: DocumentItem;
  /** Kept from one document to the next: the arrows compare the previews, or the details. */
  view: PaneView;
  onView: (view: PaneView) => void;
}

/**
 * The document chosen, in the desktop application (27/12/2026): its name, then its page, its details or its history on all
 * the height left, and what can be done with it always at the foot.
 */
export function DocumentPane({ item, view, onView }: Props) {
  const openWindow = useFenetre();
  const trash = useTrash();
  const { save, open } = useDocumentActions();
  const { original, share, send } = useSharing();
  const [refusal, setRefusal] = useState<{ id: string; text: string } | null>(null);
  const { scanned, shareable, sendable, why } = allowed(item);
  const blocked = item.state === 'BLOCKED';
  const panel = useId();
  return (
    <aside aria-label="Aperçu du document" className={`${layout.card} ${css.pane}`}>
      <header className={css.head}>
        <h2 className={css.name}>
          <TexteIdentifiants text={item.name} />
        </h2>
        <span className={`${layout.hint} ${css.debtor}`}>
          {item.caseId ? (
            <Link to={`/debiteurs/${item.caseId}`} className={layout.link}>
              {companyName(item.debtor)}
            </Link>
          ) : (
            companyName(item.debtor)
          )}{' '}
          · {companyName(item.creditor)}
        </span>
        <span className={css.kind}>
          <span className={layout.hint}>
            {DOCUMENT_CATEGORIES[item.category]} · {item.kind} · {item.size}
          </span>
          <Badge label={item.status} tone={item.tone} />
        </span>
      </header>
      <Onglets
        variant="underline"
        label="Volet du document"
        items={(Object.keys(VIEWS) as PaneView[]).map((id) => ({ label: VIEWS[id], selected: view === id, controls: panel, pick: () => onView(id) }))}
      />
      <div id={panel} role="tabpanel" aria-label={VIEWS[view]} tabIndex={0} className={css.body} data-view={view}>
        {view === 'preview' ? (
          <DocumentPreview fill item={item} wide={false} />
        ) : view === 'facts' ? (
          <DocumentFacts item={item} />
        ) : (
          <DocumentHistory key={item.id} id={item.id} />
        )}
      </div>
      <footer className={css.foot}>
        {why && <p className={css.why}>{why}</p>}
        {refusal?.id === item.id && <Alerte tone="danger" compact text={`Le document n’est pas parti : ${refusal.text}.`} />}
        <div className={css.buttons}>
          {!blocked && open && <Bouton label="Ouvrir" title="Avec Word ou votre lecteur de PDF" disabled={!scanned} onPress={() => void open(item)} />}
          {!blocked && <Bouton variant="secondary" icon="download" iconOnly label="Télécharger" disabled={!scanned} onPress={() => void save(item)} />}
          {scanned && item.kind !== 'DOCX' && (
            <Bouton
              variant="secondary"
              icon="external"
              iconOnly
              label="Ouvrir dans une fenêtre"
              title="Ouvrir dans une fenêtre, pour le comparer à un autre document"
              onPress={() => openWindow({ id: item.id, title: item.name, content: <DocumentPreview fill wide item={item} /> })}
            />
          )}
          {item.trash && (
            <Bouton
              variant="danger-outline"
              icon="trash"
              iconOnly
              label="Supprimer"
              title={item.trash === 'ALLOWED' ? 'Supprimer' : `Ne peut pas être supprimé : ${DOCUMENT_TRASH_REFUSALS[item.trash]}`}
              disabled={item.trash !== 'ALLOWED'}
              onPress={() => trash(item)}
            />
          )}
          {shareable && <Bouton variant="secondary" label="Partager au créancier" onPress={() => share(item)} />}
          {sendable && (
            <Bouton
              variant="secondary"
              label="Envoyer"
              soon={soon('document-sending')}
              onPress={() => send(item, (text) => setRefusal(text ? { id: item.id, text } : null))}
            />
          )}
          {item.sealedOriginal && <Bouton variant="secondary" label="Original avec code" onPress={() => original(item)} />}
          {!item.caseId && !blocked && <AttachToCase key={item.id} item={item} />}
        </div>
      </footer>
    </aside>
  );
}
