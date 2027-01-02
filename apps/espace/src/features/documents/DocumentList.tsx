import {
  companyName,
  creditorFileComments,
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATES,
  DOCUMENT_TRASH_DAYS,
  DOCUMENT_TRASH_REFUSALS,
  formatDate,
  type DocumentItem,
} from '@legarec/contracts';
import { Badge, Bouton, Tableau, useConfirm, useToast, type EtatListeProps, TexteIdentifiants, BoutonLibre } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Link } from 'react-router';
import { useChange } from '../../app/data';
import { counted, eachOf, isBigGroup, namesOf } from '../../shared/groupAction';
import { TexteSuivi } from '../../shared/TexteSuivi';
import { CATEGORY_TONE, saveDocument } from './documentFiles';
import css from './Documents.module.css';
import library from './Library.module.css';
import { isWaiting, useDocumentActions } from './useDocumentActions';
import { useTrash } from './useTrash';

interface Props {
  /** The documents of one case (11/12/2026): neither its debtor nor its creditor on each line. */
  inCase?: boolean;
  /** The page of documents the API sent, in its order. */
  items: DocumentItem[];
  view: 'list' | 'grid';
  state: EtatListeProps | undefined;
  current: DocumentItem | undefined;
  onPick: (id: string) => void;
  /** The arrows, Home and End go from one document to the next, its preview following (26/12/2026); the focus stays in the list. */
  onBrowse?: (id: string) => void;
  /** A pane of the window (27/12/2026): the debtor under the name of the file, one row per document whatever the width. */
  pane?: boolean;
  /** The Director's checkboxes (06/12/2026). */
  selection?: { selected: string[]; onChange: (ids: string[]) => void };
}

/** « Télécharger » on the line (22/12/2026): the file itself, once the antivirus has read it. */
/**
 * « Avisée le 14/11/2026 », from « Lettre recommandée n° … · avisée le 14/11/2026, en instance au bureau de poste »: whole in
 * its column, dates being never cut. The detail says the rest.
 */
function lastStep(tracking: string): string {
  const step = /[^·]* le \d{2}\/\d{2}\/\d{4}/u.exec(tracking.slice(tracking.lastIndexOf('·') + 1))?.[0].trim() ?? tracking;
  return step.charAt(0).toUpperCase() + step.slice(1);
}

function DownloadButton({ item }: { item: DocumentItem }) {
  const { save } = useDocumentActions();
  const [busy, setBusy] = useState(false);
  const waiting = isWaiting(item);
  const fetch = async () => {
    setBusy(true);
    await save(item);
    setBusy(false);
  };
  return (
    <Bouton
      variant="ghost"
      size="sm"
      icon="download"
      iconOnly
      label="Télécharger"
      ariaLabel={`Télécharger ${item.name}`}
      title={waiting ? DOCUMENT_STATES[item.state] : 'Télécharger'}
      disabled={waiting}
      loading={busy}
      onPress={() => void fetch()}
    />
  );
}

/** « Aperçu » on the line (02/01/2027): the file is read in the window, where « Télécharger » saves it. */
const PreviewButton = ({ item, onPick }: { item: DocumentItem; onPick: (id: string) => void }) => (
  <Bouton variant="ghost" size="sm" icon="eye" iconOnly label="Aperçu" ariaLabel={`Aperçu de ${item.name}`} onPress={() => onPick(item.id)} />
);

/** « Supprimer » on the line (23/12/2026), for whoever may; a proof or a document communicated stays, and says why. */
function TrashButton({ item }: { item: DocumentItem }) {
  const trash = useTrash();
  if (!item.trash) return null;
  const kept = item.trash === 'ALLOWED' ? null : DOCUMENT_TRASH_REFUSALS[item.trash];
  return (
    <Bouton
      variant="ghost"
      size="sm"
      icon="trash"
      iconOnly
      label="Supprimer"
      ariaLabel={`Supprimer ${item.name}`}
      title={kept ? `Ne peut pas être supprimé : ${kept}` : 'Supprimer'}
      disabled={!!kept}
      onPress={() => trash(item)}
    />
  );
}

/** The documents of the page, as a table or as tiles: picking one shows it in the detail. */
export function DocumentList({ items, view, state, current, onPick, onBrowse, selection, inCase, pane }: Props) {
  const { open, menu, remove } = useDocumentActions();
  /** The document of the line, of the tile or of its button. */
  const under = (target: EventTarget) => {
    const element = target as Element;
    const button = element.closest('[data-document]') ?? element.closest('tr')?.querySelector('[data-document]');
    return items.find((item) => item.id === button?.getAttribute('data-document'));
  };
  /** From the document shown to this one, added to those checked. */
  const reach = (to: DocumentItem) => {
    if (!selection) return;
    const [a, b] = [items.findIndex((item) => item.id === current?.id), items.indexOf(to)].sort((x, y) => x - y) as [number, number];
    selection.onChange([...new Set([...selection.selected, ...items.slice(Math.max(a, 0), b + 1).map((item) => item.id)])]);
  };
  // Ctrl, Cmd or Maj on a row checks it, as in the Explorer and the Finder: for whoever has the checkboxes.
  const checks =
    pane && selection
      ? {
          onMouseDown: (event: MouseEvent) => {
            if (event.shiftKey) event.preventDefault();
          },
          onClickCapture: (event: MouseEvent) => {
            const several = event.ctrlKey || event.metaKey;
            const item =
              (several || event.shiftKey) && !(event.target as Element).closest('a, input, label, button:not([data-document])')
                ? under(event.target)
                : undefined;
            if (!item) return;
            event.preventDefault();
            event.stopPropagation();
            if (several)
              selection.onChange(selection.selected.includes(item.id) ? selection.selected.filter((id) => id !== item.id) : [...selection.selected, item.id]);
            else reach(item);
            onPick(item.id);
          },
        }
      : {};
  // The habits of the Explorer and of the Finder, in the desktop application alone: a double click opens, a right click offers.
  const asFiles = menu
    ? {
        onContextMenu: (event: MouseEvent) => {
          const item = getSelection()?.toString().trim() ? undefined : under(event.target);
          if (!item) return;
          event.preventDefault();
          onPick(item.id);
          void menu(item);
        },
        onDoubleClick: (event: MouseEvent) => {
          const item = (event.target as Element).closest('a, button:not([data-document]), input') ? undefined : under(event.target);
          if (item) void open?.(item);
        },
      }
    : {};
  const browse = (event: KeyboardEvent<HTMLButtonElement>) => {
    const item = open ? under(event.currentTarget) : undefined;
    if (item && (event.key === 'Delete' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o'))) {
      event.preventDefault();
      if (event.key === 'Delete') remove(item);
      else void open?.(item);
      return;
    }
    if (item && pane && event.key === 'Enter') {
      event.preventDefault();
      void open?.(item);
      return;
    }
    if (pane && selection && (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') || (event.key === 'Escape' && selection.selected.length))) {
      event.preventDefault();
      selection.onChange(event.key === 'Escape' ? [] : items.map((entry) => entry.id));
      return;
    }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, Home: -Infinity, End: Infinity }[event.key];
    if (!onBrowse || !step || event.altKey || event.ctrlKey || event.metaKey) return;
    const rows = [...(event.currentTarget.closest('table, [data-tiles]')?.querySelectorAll<HTMLElement>('[data-document]') ?? [])];
    const next = rows[Math.max(0, Math.min(rows.length - 1, rows.indexOf(event.currentTarget) + step))];
    if (!next?.dataset.document) return;
    event.preventDefault();
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
    const reached = pane && event.shiftKey ? items.find((entry) => entry.id === next.dataset.document) : undefined;
    if (reached) reach(reached);
    onBrowse(next.dataset.document);
  };
  if (view === 'grid' && !state)
    return (
      <div data-tiles className={css.tiles} {...asFiles} {...checks}>
        {items.map((item) => (
          <BoutonLibre
            key={item.id}
            className={css.tile}
            data-document={item.id}
            aria-pressed={item.id === current?.id}
            data-checked={(pane && selection?.selected.includes(item.id)) || undefined}
            onClick={() => onPick(item.id)}
            onKeyDown={browse}
          >
            <span aria-hidden className={css.thumb}>
              <Badge label={item.kind} tone={CATEGORY_TONE[item.category]} />
            </span>
            <strong>
              <TexteIdentifiants text={item.name} />
            </strong>
            <span className={layout.hint}>
              {companyName(item.debtor)} · {formatDate(item.date)}
            </span>
          </BoutonLibre>
        ))}
      </div>
    );
  return (
    <div className={css.list} data-pane={pane || undefined} {...asFiles} {...checks}>
      <Tableau
        caption="Documents"
        opens="name"
        hideCaption
        tight="fit"
        narrowCards={pane ? undefined : 'compact'}
        bordered={false}
        rows={items}
        rowId={(row) => row.id}
        rowLabel={(row) => row.name}
        selection={selection}
        activeRowId={current?.id}
        state={state}
        columns={[
          {
            key: 'name',
            label: 'Document',
            width: pane ? '100%' : '42%',
            card: 'title',
            render: (row) => (
              <BoutonLibre className={css.pick} data-document={row.id} aria-pressed={row.id === current?.id} onClick={() => onPick(row.id)} onKeyDown={browse}>
                <Badge label={row.kind} tone={CATEGORY_TONE[row.category]} />
                <span className={layout.text}>
                  <span className={layout.strong}>
                    <TexteIdentifiants text={row.name} />
                  </span>
                  {!pane && (
                    <span className={layout.hint}>
                      {DOCUMENT_CATEGORIES[row.category]} · {row.size}
                    </span>
                  )}
                  {pane && (
                    <span className={layout.hint}>
                      {companyName(row.debtor)} · {companyName(row.creditor)}
                    </span>
                  )}
                </span>
              </BoutonLibre>
            ),
          },
          ...(pane
            ? []
            : [
                inCase
                  ? { key: 'tracking', label: 'Suivi', render: (row: DocumentItem) => <TexteSuivi text={row.tracking} /> }
                  : {
                      key: 'debtor',
                      label: 'Débiteur · créancier',
                      width: '21%',
                      // The debtor leads to its case, the rest of the line to the preview (22/12/2026).
                      render: (row: DocumentItem) => (
                        <span className={layout.text}>
                          {row.caseId ? (
                            <Link to={`/debiteurs/${row.caseId}`} className={layout.link}>
                              {companyName(row.debtor)}
                            </Link>
                          ) : (
                            <span>{row.debtor}</span>
                          )}
                          <span className={layout.hint}>{companyName(row.creditor)}</span>
                        </span>
                      ),
                    },
              ]),
          {
            key: 'status',
            label: 'Statut',
            render: (row) => (
              <span className={layout.text}>
                <span>
                  <Badge label={row.status} tone={row.tone} />
                </span>
                {/* The last sending of a letter, where it was only in the preview. */}
                {pane && (
                  <span className={`${layout.hint} ${library.shortDate}`} title={row.tracking === '—' ? undefined : row.tracking}>
                    {formatDate(row.date)}
                  </span>
                )}
                {!inCase && row.tracking !== '—' && (
                  <span className={pane ? `${layout.hint} ${library.step}` : layout.hint} title={row.tracking}>
                    {lastStep(row.tracking)}
                  </span>
                )}
              </span>
            ),
          },
          { key: 'date', label: 'Date', align: 'right', value: (row) => formatDate(row.date) },
          {
            key: 'file',
            label: 'Fichier',
            align: 'right',
            card: 'end',
            render: (row) => (
              <span className={css.rowActions}>
                {pane || row.kind === 'DOCX' ? <DownloadButton item={row} /> : <PreviewButton item={row} onPick={onPick} />}
                <TrashButton item={row} />
              </span>
            ),
          },
        ]}
      />
    </div>
  );
}

/**
 * « Actions groupées » of the Director (06/12/2026) on the documents checked in the page: downloading asks first from
 * BIG_GROUP files; sharing always does, it shows them to someone else. What failed stays checked.
 */
export function GroupActions({ picked, onChosen }: { picked: DocumentItem[]; onChosen: (ids: string[]) => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const downloadAll = async (items: DocumentItem[]) => {
    const { done, failed } = await eachOf(items, saveDocument);
    onChosen(failed.map((item) => item.id));
    toast({
      message: failed.length
        ? `${counted(done.length, 'document')} téléchargé${done.length > 1 ? 's' : ''} ; ${counted(failed.length, 'document')} pas encore disponible (analyse antivirus en cours, ou erreur) : ${failed.length > 1 ? 'ils restent sélectionnés' : 'il reste sélectionné'}.`
        : `${counted(done.length, 'document')} téléchargé${done.length > 1 ? 's' : ''}.`,
      tone: failed.length ? 'danger' : undefined,
    });
  };
  const fetchMany = () => {
    const items = picked;
    if (!isBigGroup(items.length)) return void downloadAll(items);
    confirm({
      title: `Télécharger ${counted(items.length, 'document')} ?`,
      body: 'Chaque fichier est enregistré à part sur cet ordinateur. Votre navigateur peut demander d’autoriser plusieurs téléchargements.',
      confirmLabel: 'Télécharger',
      details: [{ k: 'Documents', v: namesOf(items.map((item) => item.name)) }],
      onConfirm: () => downloadAll(items),
    });
  };
  const shareMany = () => {
    const items = picked;
    const comments = items.reduce((sum, item) => sum + (item.creditorFile?.comments ?? 0), 0);
    confirm({
      title: `Partager ${counted(items.length, 'document')} au créancier ?`,
      body: 'Les documents deviennent visibles dans l’espace de leur créancier. Vérifiez qu’aucun ne contient le code d’accès du débiteur : ce code ouvre les dossiers de tous ses créanciers.',
      confirmLabel: 'Partager',
      details: [
        { k: 'Documents', v: namesOf(items.map((item) => item.name)) },
        { k: 'Créanciers', v: namesOf([...new Set(items.map((item) => item.creditor))]) },
        ...(comments > 0 ? [{ k: 'Commentaires', v: creditorFileComments(comments) }] : []),
      ],
      onConfirm: async () => {
        const { done, failed } = await eachOf(items, (item) => change(`/documents/${item.id}/share`));
        onChosen(failed.map((item) => item.id));
        toast({
          message: failed.length
            ? `${counted(done.length, 'document')} partagé${done.length > 1 ? 's' : ''} ; ${counted(failed.length, 'document')} n’a pas pu l’être et reste sélectionné.`
            : `${counted(done.length, 'document')} partagé${done.length > 1 ? 's' : ''} au créancier.`,
          tone: failed.length ? 'danger' : undefined,
        });
      },
    });
  };
  // « Supprimer » (17/12/2026): those that may go; a proof or a document communicated stays, and says so.
  const trashMany = () => {
    const items = picked.filter((item) => item.trash === 'ALLOWED');
    const kept = picked.length - items.length;
    confirm({
      title: `Supprimer ${counted(items.length, 'document')} ?`,
      body: `Ils disparaissent des listes et des dossiers. Vous pouvez les restaurer depuis « Corbeille » pendant ${DOCUMENT_TRASH_DAYS} jours ; ils sont ensuite effacés définitivement.${kept ? ` ${counted(kept, 'document')} sélectionné${kept > 1 ? 's restent' : ' reste'} : preuve, document communiqué ou en cours d’analyse.` : ''}`,
      confirmLabel: 'Supprimer',
      tone: 'danger',
      details: [{ k: 'Documents', v: namesOf(items.map((item) => item.name)) }],
      onConfirm: async () => {
        const { done, failed } = await eachOf(items, (item) => change(`/documents/${item.id}/trash`));
        onChosen(failed.map((item) => item.id));
        toast({
          message: failed.length
            ? `${counted(done.length, 'document')} supprimé${done.length > 1 ? 's' : ''} ; ${counted(failed.length, 'document')} n’a pas pu l’être et reste sélectionné.`
            : `${counted(done.length, 'document')} supprimé${done.length > 1 ? 's' : ''}, gardé${done.length > 1 ? 's' : ''} dans la corbeille.`,
          tone: failed.length ? 'danger' : undefined,
          undo: done.length ? () => void eachOf(done, (item) => change(`/documents/${item.id}/restore`)) : undefined,
        });
      },
    });
  };
  if (!picked.length) return null;
  return (
    <div role="region" aria-label="Actions groupées" data-dark className={layout.bulk}>
      <span>
        {picked.length} sélectionné{picked.length > 1 ? 's' : ''}
      </span>
      <Bouton variant="dark" size="sm" label="Télécharger" onPress={fetchMany} />
      <Bouton variant="dark" size="sm" label="Partager au créancier" onPress={shareMany} />
      {picked.some((item) => item.trash === 'ALLOWED') && <Bouton variant="dark" size="sm" icon="trash" label="Supprimer" onPress={trashMany} />}
      <Bouton variant="dark" size="sm" label="Tout désélectionner" onPress={() => onChosen([])} />
    </div>
  );
}
