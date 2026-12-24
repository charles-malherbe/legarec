import {
  CASE_COMMENT_MAX,
  caseCommentBody,
  caseCommentChange,
  caseCommentCreated,
  caseComments,
  formatDateTime,
  fullName,
  type CaseCommentItem,
  type CaseComments as Known,
} from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi, useChange } from '../../lib/data';
import { failureText, Sheet, useToast } from '../../ui/feedback';
import { Select } from '../../ui/forms';
import { Button, Card, css, Empty, Failure, Field, Loading, Problem, Txt } from '../../ui/kit';

const ON_DEBTOR = 'debtor';
const HELP = 'Visible de l’équipe seulement, jamais du débiteur.';

/** Internal comments of the team, on the debtor or on one invoice. Each author changes or deletes their own. */
export function Comments({ caseId }: { caseId: string }) {
  const change = useChange();
  const toast = useToast();
  const { data, error, refetch } = useApi(caseComments, `/cases/${caseId}/comments`);
  const [writing, setWriting] = useState<CaseCommentItem | 'new' | null>(null);
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  const setDeleted = async (item: CaseCommentItem, deleted: boolean) => {
    try {
      await change(`/cases/${caseId}/comments/${item.id}/deleted`, { method: 'PUT', body: { deleted } });
      if (deleted) toast({ message: 'Commentaire supprimé.', undo: () => void setDeleted(item, false) });
    } catch {
      toast({ tone: 'danger', message: deleted ? 'Le commentaire n’a pas pu être supprimé. Réessayez.' : 'Le commentaire n’a pas pu être rétabli.' });
    }
  };
  return (
    <>
      {data.canWrite && <Button look="secondary" icon="plus" label="Ajouter un commentaire" onPress={() => setWriting('new')} />}
      {data.items.length === 0 && <Empty icon="note" title="Aucun commentaire" text={HELP} />}
      {data.items.map((item) => (
        <Card key={item.id}>
          <View>
            <Txt kind="strong">{item.invoiceNumber ? `Facture ${item.invoiceNumber}` : 'Le débiteur'}</Txt>
            <Txt kind="small">
              {[
                fullName(item.author),
                formatDateTime(item.createdAt),
                item.onBehalfOf && `pour le compte du Directeur ${fullName(item.onBehalfOf)}`,
                item.editedAt && `modifié le ${formatDateTime(item.editedAt)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Txt>
          </View>
          <Txt selectable>{item.text}</Txt>
          {item.mine && (
            <View style={css.wrap}>
              <Button look="link" icon="edit" label="Modifier" onPress={() => setWriting(item)} />
              <Button look="link" icon="trash" label="Supprimer" onPress={() => void setDeleted(item, true)} />
            </View>
          )}
        </Card>
      ))}
      {writing && <CommentSheet caseId={caseId} known={data} item={writing === 'new' ? null : writing} onClose={() => setWriting(null)} />}
    </>
  );
}

function CommentSheet({ caseId, known, item, onClose }: { caseId: string; known: Known; item: CaseCommentItem | null; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [target, setTarget] = useState(ON_DEBTOR);
  const [text, setText] = useState(item?.text ?? '');
  const [error, setError] = useState<string | undefined>();
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const parsed = item ? caseCommentChange.safeParse({ text }) : caseCommentBody.safeParse({ invoiceId: target === ON_DEBTOR ? null : target, text });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    setFailed('');
    setBusy(true);
    try {
      if (item) await change(`/cases/${caseId}/comments/${item.id}`, { method: 'PUT', body: parsed.data });
      else await change(`/cases/${caseId}/comments`, { body: parsed.data, schema: caseCommentCreated });
      toast({ message: item ? 'Commentaire modifié.' : 'Commentaire ajouté. Il reste interne à l’équipe.' });
      onClose();
    } catch (failure) {
      setFailed(failureText(failure));
      setBusy(false);
    }
  };
  return (
    <Sheet
      title={item ? 'Modifier le commentaire' : 'Ajouter un commentaire'}
      description={HELP}
      busy={busy}
      onClose={onClose}
      foot={<Button label="Enregistrer" busy={busy} onPress={() => void save()} />}
    >
      {!item && (
        <Select
          label="Concerne"
          value={target}
          options={[{ value: ON_DEBTOR, label: 'Le débiteur' }, ...known.invoices.map(({ id, number }) => ({ value: id, label: `Facture ${number}` }))]}
          onChange={setTarget}
        />
      )}
      <Field
        label="Commentaire"
        multiline
        autoFocus
        maxLength={CASE_COMMENT_MAX}
        help={`${text.length.toLocaleString('fr-FR')} / ${CASE_COMMENT_MAX.toLocaleString('fr-FR')} caractères`}
        value={text}
        error={error}
        onChangeText={setText}
      />
      {!!failed && <Problem text={failed} />}
    </Sheet>
  );
}
