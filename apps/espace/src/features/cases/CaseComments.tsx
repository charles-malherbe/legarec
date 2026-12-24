import {
  CASE_COMMENT_MAX,
  caseCommentBody,
  caseCommentChange,
  caseCommentCreated,
  caseComments,
  formatDateTime,
  fullName,
  type CaseCommentItem,
  type CaseComments as Comments,
} from '@legarec/contracts';
import { Bouton, Carte, Champ, EtatListe, useToast, TexteIdentifiants } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { ApiError } from '../../app/api';
import { useApi, useChange } from '../../app/data';
import css from './CaseComments.module.css';

/** The target « Le débiteur » in the selector and the filter; an invoice is its own id. */
export const ON_DEBTOR = 'debtor';
/** Every comment, whatever it is about. */
export const ALL_COMMENTS = 'all';
const HELP =
  'Visible de l’équipe seulement, jamais du débiteur, ni dans un courrier, un e-mail ou un export. Le créancier ne lit un commentaire que si un collaborateur choisit de l’inclure dans le dossier qu’il lui prépare.';

/** The comments of a case, read once for the tab, its count and the counts of the invoices. */
export const useCaseComments = (caseId: string) => useApi(caseComments, `/cases/${caseId}/comments`);
/** « Le débiteur » or « Facture F-2026-1132 ». */
const targetOf = (item: Pick<CaseCommentItem, 'invoiceNumber'>) => (item.invoiceNumber ? `Facture ${item.invoiceNumber}` : 'Le débiteur');
const plural = (count: number) => (count > 1 ? `${count} commentaires` : `${count} commentaire`);
const counter = (text: string) => `${text.length.toLocaleString('fr-FR')} / ${CASE_COMMENT_MAX.toLocaleString('fr-FR')} caractères`;
/** Comments of one invoice, by its number: the column of the table of invoices. */
export const commentsByInvoice = (data: Comments | undefined) => {
  const counts = new Map<string, number>();
  for (const item of data?.items ?? []) if (item.invoiceNumber) counts.set(item.invoiceNumber, (counts.get(item.invoiceNumber) ?? 0) + 1);
  return counts;
};

/**
 * The tab « Commentaires » of a case (17/12/2026): internal comments of the team on the debtor in general or on one invoice,
 * filtered by what they are about. Each author changes or deletes their own; a deletion is undone by « Annuler ».
 */
export function CaseComments({ caseId, filter, onFilter }: { caseId: string; filter: string; onFilter: (value: string) => void }) {
  const { data, isPending, error, refetch } = useCaseComments(caseId);
  if (isPending)
    return (
      <Carte title="Commentaires internes">
        <EtatListe kind="loading" compact />
      </Carte>
    );
  if (error || !data)
    return (
      <Carte title="Commentaires internes">
        <EtatListe kind="error" onAction={() => void refetch()} />
      </Carte>
    );
  // An invoice gone from the case since: back to every comment.
  const shownFilter = filter === ALL_COMMENTS || filter === ON_DEBTOR || data.invoices.some((invoice) => invoice.id === filter) ? filter : ALL_COMMENTS;
  const shown = data.items.filter((item) =>
    shownFilter === ALL_COMMENTS ? true : shownFilter === ON_DEBTOR ? item.invoiceId === null : item.invoiceId === shownFilter,
  );
  const options = [
    { value: ALL_COMMENTS, label: `Tous les commentaires (${data.items.length})` },
    { value: ON_DEBTOR, label: `Le débiteur (${data.items.filter((item) => item.invoiceId === null).length})` },
    ...data.invoices.map((invoice) => ({
      value: invoice.id,
      label: `Facture ${invoice.number} (${data.items.filter((item) => item.invoiceId === invoice.id).length})`,
    })),
  ];
  return (
    <Carte title="Commentaires internes" description={HELP}>
      <div className={layout.stack}>
        {data.canWrite && <CommentForm caseId={caseId} data={data} initial={shownFilter === ALL_COMMENTS ? ON_DEBTOR : shownFilter} />}
        {data.items.length > 0 && <Champ label="Afficher" type="select" value={shownFilter} options={options} onChange={onFilter} />}
        {data.items.length === 0 ? (
          <EtatListe
            compact
            title="Aucun commentaire"
            text={data.canWrite ? 'Écrivez le premier : il reste interne à l’équipe.' : 'Personne n’a encore commenté ce dossier.'}
          />
        ) : shown.length === 0 ? (
          <EtatListe compact kind="noresult" title="Aucun commentaire ici" text="Choisissez « Tous les commentaires » pour les revoir tous." />
        ) : (
          <ul className={layout.list} aria-label="Commentaires du dossier">
            {shown.map((item) => (
              <Comment key={item.id} caseId={caseId} item={item} />
            ))}
          </ul>
        )}
      </div>
    </Carte>
  );
}

/** « Ajouter un commentaire »: what it is about, then its text. */
function CommentForm({ caseId, data, initial }: { caseId: string; data: Comments; initial: string }) {
  const change = useChange();
  const toast = useToast();
  const [target, setTarget] = useState(initial);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [sending, setSending] = useState(false);
  const submit = async () => {
    const parsed = caseCommentBody.safeParse({ invoiceId: target === ON_DEBTOR ? null : target, text });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    setSending(true);
    try {
      await change(`/cases/${caseId}/comments`, { body: parsed.data, schema: caseCommentCreated });
    } catch (failure) {
      toast({
        message:
          failure instanceof ApiError && failure.status === 409
            ? 'Cette facture n’est plus dans le dossier : choisissez de nouveau ce que concerne le commentaire.'
            : 'Le commentaire n’a pas pu être ajouté. Réessayez.',
        tone: 'danger',
      });
      return;
    } finally {
      setSending(false);
    }
    setText('');
    toast({ message: 'Commentaire ajouté. Il reste interne à l’équipe.' });
  };
  return (
    <form
      className={layout.stack}
      aria-label="Ajouter un commentaire"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Champ
        label="Concerne"
        type="select"
        value={target}
        options={[{ value: ON_DEBTOR, label: 'Le débiteur' }, ...data.invoices.map((invoice) => ({ value: invoice.id, label: `Facture ${invoice.number}` }))]}
        onChange={setTarget}
      />
      <Champ
        label="Commentaire"
        type="textarea"
        required
        rows={3}
        maxLength={CASE_COMMENT_MAX}
        help={counter(text)}
        value={text}
        error={error}
        onChange={(value) => {
          setText(value);
          setError(undefined);
        }}
      />
      <div className={layout.end}>
        <Bouton type="submit" label="Ajouter le commentaire" loading={sending} />
      </div>
    </form>
  );
}

/** One comment: what it is about, who wrote it and when; « Modifier » and « Supprimer » for its author. */
function Comment({ caseId, item }: { caseId: string; item: CaseCommentItem }) {
  const change = useChange();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.text);
  const [error, setError] = useState<string | undefined>();
  const path = `/cases/${caseId}/comments/${item.id}`;
  const save = async () => {
    const parsed = caseCommentChange.safeParse({ text });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    try {
      await change(path, { method: 'PUT', body: parsed.data });
    } catch {
      toast({ message: 'Le commentaire n’a pas pu être modifié : il a peut-être été supprimé.', tone: 'danger' });
      return;
    }
    setEditing(false);
    toast({ message: 'Commentaire modifié.' });
  };
  const remove = async () => {
    try {
      await change(`${path}/deleted`, { method: 'PUT', body: { deleted: true } });
    } catch {
      toast({ message: 'Le commentaire n’a pas pu être supprimé. Réessayez.', tone: 'danger' });
      return;
    }
    toast({
      message: 'Commentaire supprimé.',
      undo: () => {
        void change(`${path}/deleted`, { method: 'PUT', body: { deleted: false } }).catch(() =>
          toast({ message: 'Le commentaire n’a pas pu être rétabli.', tone: 'danger' }),
        );
      },
    });
  };
  const written = formatDateTime(item.createdAt);
  return (
    <li className={layout.tightStack}>
      <span className={layout.text}>
        <strong className={layout.strong}>
          <TexteIdentifiants text={targetOf(item)} />
        </strong>
        <span className={layout.hint}>
          {fullName(item.author)} · {written}
          {item.onBehalfOf && ` · pour le compte du Directeur ${fullName(item.onBehalfOf)}`}
          {item.editedAt && ` · modifié le ${formatDateTime(item.editedAt)}`}
        </span>
      </span>
      {editing ? (
        <form
          className={layout.stack}
          aria-label={`Modifier le commentaire du ${written}`}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <Champ
            label="Commentaire"
            type="textarea"
            required
            rows={3}
            autoFocus
            maxLength={CASE_COMMENT_MAX}
            help={counter(text)}
            value={text}
            error={error}
            onChange={(value) => {
              setText(value);
              setError(undefined);
            }}
          />
          <div className={layout.end}>
            <Bouton
              variant="secondary"
              label="Annuler"
              onPress={() => {
                setEditing(false);
                setText(item.text);
                setError(undefined);
              }}
            />
            <Bouton type="submit" label="Enregistrer" />
          </div>
        </form>
      ) : (
        <p className={css.text}>{item.text}</p>
      )}
      {item.mine && !editing && (
        <span className={layout.inline}>
          <Bouton variant="ghost" size="sm" icon="edit" label="Modifier" ariaLabel={`Modifier le commentaire du ${written}`} onPress={() => setEditing(true)} />
          <Bouton variant="ghost" size="sm" icon="trash" label="Supprimer" ariaLabel={`Supprimer le commentaire du ${written}`} onPress={() => void remove()} />
        </span>
      )}
    </li>
  );
}

export { plural as commentCount };
