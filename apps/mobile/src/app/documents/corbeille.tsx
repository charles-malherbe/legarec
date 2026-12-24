import { DOCUMENT_CATEGORIES, DOCUMENT_TRASH_DAYS, documentTrash, formatDate, type TrashedDocument } from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { CATEGORY_TONE, documentPath } from '../../features/documents/useDocuments';
import { PagedList } from '../../features/PagedList';
import { useApi, useChange } from '../../lib/data';
import { failureText, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Txt } from '../../ui/kit';

/** « Corbeille » of Documents (17/12/2026): kept 30 days; « Restaurer » puts it back where it was. */
export default function Trash() {
  const { data, isPending, isRefetching, error, refetch } = useApi(documentTrash, '/documents/trash');
  const change = useChange();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const restore = async (item: TrashedDocument) => {
    setBusy(item.id);
    try {
      await change(`${documentPath(item.id)}/restore`);
      toast({
        message: `« ${item.name} » est restauré.`,
        undo: () => void change(`${documentPath(item.id)}/trash`).catch((failure: unknown) => toast({ tone: 'danger', message: failureText(failure) })),
      });
    } catch {
      toast({ message: 'Le document n’a pas pu être restauré. Réessayez dans un instant.', tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };
  return (
    <PagedList
      items={data?.items ?? []}
      pending={isPending}
      error={error}
      refreshing={isRefetching}
      onRefresh={() => void refetch()}
      empty={{
        title: 'La corbeille est vide',
        text: `Un document mis à la corbeille y reste ${DOCUMENT_TRASH_DAYS} jours : vous pouvez le restaurer pendant ce temps.`,
      }}
      header={
        <Txt kind="small" style={css.page}>
          Chaque document y reste {DOCUMENT_TRASH_DAYS} jours, puis il est effacé définitivement, la nuit, avec son fichier.
        </Txt>
      }
      row={(item) => (
        <Card>
          <View style={css.between}>
            <Txt kind="strong" style={css.grow}>
              {item.name}
            </Txt>
            <Badge label={item.kind} tone={CATEGORY_TONE[item.category]} />
          </View>
          <Txt kind="small">
            {DOCUMENT_CATEGORIES[item.category]} · {item.debtor} · {item.creditor}
          </Txt>
          <Txt kind="small">
            Mis à la corbeille le {formatDate(item.trashedOn)} par {item.trashedBy} · effacé le {formatDate(item.erasedOn)}
          </Txt>
          <Button look="secondary" icon="reply" label="Restaurer" busy={busy === item.id} onPress={() => void restore(item)} />
        </Card>
      )}
    />
  );
}
