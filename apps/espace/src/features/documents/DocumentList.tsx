import { creditorFileComments, DOCUMENT_CATEGORIES, DOCUMENT_TRASH_DAYS, formatDate, type DocumentItem } from '@legarec/contracts';
import { Badge, Bouton, Tableau, useConfirm, useToast, type EtatListeProps } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useChange } from '../../app/data';
import { counted, eachOf, isBigGroup, namesOf } from '../../shared/groupAction';
import { TexteSuivi } from '../../shared/TexteSuivi';
import { CATEGORY_TONE, saveDocument } from './documentFiles';
import css from './Documents.module.css';

interface Props {
  /** The documents of one case (11/12/2026): neither its debtor nor its creditor on each line. */
  inCase?: boolean;
  /** The page of documents the API sent, in its order. */
  items: DocumentItem[];
  view: 'list' | 'grid';
  state: EtatListeProps | undefined;
  current: DocumentItem | undefined;
  onPick: (id: string) => void;
  /** The Director's checkboxes (06/12/2026). */
  selection?: { selected: string[]; onChange: (ids: string[]) => void };
}

/** The documents of the page, as a table or as tiles: picking one shows it in the detail. */
export function DocumentList({ items, view, state, current, onPick, selection, inCase }: Props) {
  if (view === 'grid' && !state)
    return (
      <div className={css.tiles}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className={css.tile}
            data-document={item.id}
            aria-pressed={item.id === current?.id}
            onClick={() => onPick(item.id)}
          >
            <span aria-hidden className={css.thumb}>
              <Badge label={item.kind} tone={CATEGORY_TONE[item.category]} />
            </span>
            <strong>{item.name}</strong>
            <span className={layout.hint}>
              {item.debtor} · {formatDate(item.date)}
            </span>
          </button>
        ))}
      </div>
    );
  return (
    <Tableau
      caption="Documents"
      opens="name"
      hideCaption
      tight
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
          render: (row) => (
            <button type="button" className={css.pick} data-document={row.id} aria-pressed={row.id === current?.id} onClick={() => onPick(row.id)}>
              <Badge label={row.kind} tone={CATEGORY_TONE[row.category]} />
              <span className={layout.text}>
                <span className={layout.strong}>{row.name}</span>
                <span className={layout.hint}>
                  {DOCUMENT_CATEGORIES[row.category]} · {row.size}
                </span>
              </span>
            </button>
          ),
        },
        inCase
          ? { key: 'tracking', label: 'Suivi', render: (row) => <TexteSuivi text={row.tracking} /> }
          : { key: 'debtor', label: 'Débiteur · créancier', value: (row) => ({ text: row.debtor, sub: row.creditor }) },
        { key: 'status', label: 'Statut', render: (row) => <Badge label={row.status} tone={row.tone} /> },
        { key: 'date', label: 'Date', align: 'right', value: (row) => formatDate(row.date) },
      ]}
    />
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
  // « Mettre à la corbeille » (17/12/2026): those that may go; a proof or a document communicated stays, and says so.
  const trashMany = () => {
    const items = picked.filter((item) => item.trash === 'ALLOWED');
    const kept = picked.length - items.length;
    confirm({
      title: `Mettre ${counted(items.length, 'document')} à la corbeille ?`,
      body: `Ils disparaissent des listes et des dossiers. Vous pouvez les restaurer depuis « Corbeille » pendant ${DOCUMENT_TRASH_DAYS} jours ; ils sont ensuite effacés définitivement.${kept ? ` ${counted(kept, 'document')} sélectionné${kept > 1 ? 's restent' : ' reste'} : preuve, document communiqué ou en cours d’analyse.` : ''}`,
      confirmLabel: 'Mettre à la corbeille',
      tone: 'danger',
      details: [{ k: 'Documents', v: namesOf(items.map((item) => item.name)) }],
      onConfirm: async () => {
        const { done, failed } = await eachOf(items, (item) => change(`/documents/${item.id}/trash`));
        onChosen(failed.map((item) => item.id));
        toast({
          message: failed.length
            ? `${counted(done.length, 'document')} mis à la corbeille ; ${counted(failed.length, 'document')} n’a pas pu l’être et reste sélectionné.`
            : `${counted(done.length, 'document')} mis à la corbeille.`,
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
      {picked.some((item) => item.trash === 'ALLOWED') && <Bouton variant="dark" size="sm" icon="trash" label="Mettre à la corbeille" onPress={trashMany} />}
      <Bouton variant="dark" size="sm" label="Tout désélectionner" onPress={() => onChosen([])} />
    </div>
  );
}
