import { DOCUMENT_CATEGORIES, documentList, formatDate, importedDocument, type CaseDetail, type DocumentItem } from '@legarec/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { openFile, pickFiles, type PickedFile } from '../../lib/files';
import { failureText, useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Empty, Failure, Icon, Loading, Row, Txt } from '../../ui/kit';
import { caseOf } from './shared';

const MAX_BYTES = 10 * 1024 * 1024;
const TYPES = ['application/pdf', 'image/png', 'image/jpeg'];
/** Why the API refused a file dropped in the case. */
const REFUSALS: Partial<Record<number, string>> = {
  403: 'vous n’agissez pas sur ce dossier',
  404: 'dossier introuvable',
  409: 'le dossier est clos',
  413: 'fichier trop lourd',
  415: 'format non accepté',
  422: 'fichier vide ou trop lourd',
};
const weight = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
const files = (count: number) => `${count} fichier${count > 1 ? 's' : ''}`;

export function Documents({ data }: { data: CaseDetail }) {
  const toast = useToast();
  const confirm = useConfirm();
  const queries = useQueryClient();
  const [size, setSize] = useState(25);
  const [reading, setReading] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const path = `/documents/search?${new URLSearchParams({ case: data.id, category: 'all', page: '1', size: String(size) }).toString()}`;
  const {
    data: found,
    error,
    refetch,
  } = useQuery({
    queryKey: [path],
    queryFn: ({ signal }) => api(documentList, path, { method: 'POST', body: { query: '' }, signal }),
    placeholderData: (previous) => previous,
  });
  const read = async (item: DocumentItem) => {
    setReading(item.id);
    try {
      await openFile(`/documents/${encodeURIComponent(item.id)}/file`);
    } catch (failure) {
      toast({
        tone: 'danger',
        message:
          failure instanceof ApiError && failure.status === 409
            ? 'Ce document est encore analysé par l’antivirus. Réessayez dans un instant.'
            : 'Le document n’a pas pu être ouvert. Réessayez.',
      });
    } finally {
      setReading(null);
    }
  };
  const open = (item: DocumentItem) =>
    item.auditedReading
      ? confirm({
          title: 'Ouvrir ce document ?',
          body: 'Vous n’agissez pas sur ce dossier : l’ouverture est notée dans le journal d’audit.',
          confirmLabel: 'Ouvrir',
          details: [{ k: 'Document', v: item.title }],
          onConfirm: () => read(item),
        })
      : void read(item);
  const send = async (batch: PickedFile[]) => {
    setSending(true);
    let done = 0;
    let reason = '';
    // One after the other: a refused file never stops the others.
    for (const file of batch) {
      try {
        await api(importedDocument, `/documents/import?${new URLSearchParams({ caseId: data.id }).toString()}`, { method: 'POST', file: await file.read() });
        done += 1;
      } catch (failure) {
        reason = (failure instanceof ApiError && REFUSALS[failure.status]) || failureText(failure);
      }
    }
    if (done > 0) await queries.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'session' });
    setSending(false);
    const missed = batch.length - done;
    toast(
      missed === 0
        ? { message: `${files(done)} dans le dossier.` }
        : { tone: 'danger', message: `${files(missed)} non déposé${missed > 1 ? 's' : ''} sur ${batch.length} : ${reason}` },
    );
  };
  const drop = async () => {
    const picked = await pickFiles(TYPES, true);
    if (!picked.length) return;
    if (picked.some((file) => file.size > MAX_BYTES)) return toast({ tone: 'danger', message: 'Un fichier dépasse 10 Mo : retirez-le, puis recommencez.' });
    confirm({
      title: `Déposer ${files(picked.length)} dans ce dossier ?`,
      body: `Chaque fichier va dans ce dossier seulement ; il s’ouvre une fois analysé par l’antivirus. S’il cite une seule facture du dossier, il est classé dans « ${DOCUMENT_CATEGORIES.INVOICE} » et le débiteur peut le télécharger dans son espace ; sinon, dans « ${DOCUMENT_CATEGORIES.EVIDENCE} ».`,
      confirmLabel: 'Déposer',
      details: [{ k: 'Dossier', v: caseOf(data) }, ...picked.map((file) => ({ k: 'Fichier', v: `${file.name} · ${weight(file.size)}` }))],
      onConfirm: () => send(picked),
    });
  };
  if (!found) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  return (
    <>
      {/* A settled or lost case takes no more file. */}
      {data.canAct && data.status !== 'SETTLED' && data.status !== 'LOST' && (
        <Button look="secondary" icon="upload" label="Déposer un fichier" busy={sending} hint="PDF ou images, 10 Mo au plus" onPress={() => void drop()} />
      )}
      {found.items.length === 0 ? (
        <Empty icon="folder" title="Aucun document" text="Les courriers envoyés, les pièces reçues et les quittances de ce dossier apparaîtront ici." />
      ) : (
        <Card>
          <View>
            {found.items.map((item, index) => {
              const ready = item.state !== 'SCANNING' && item.state !== 'BLOCKED';
              return (
                <Row
                  key={item.id}
                  last={index === found.items.length - 1}
                  label={`Ouvrir ${item.title}`}
                  chevron={false}
                  onPress={ready && !reading ? () => open(item) : undefined}
                >
                  <View style={[css.grow, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
                    <Icon name={reading === item.id ? 'clock' : 'file'} />
                    <View style={[css.grow, { gap: 2 }]}>
                      <Txt kind="strong">{item.title}</Txt>
                      <Txt kind="small">{[DOCUMENT_CATEGORIES[item.category], formatDate(item.date), item.kind, item.size].join(' · ')}</Txt>
                      {item.tracking !== '—' && <Txt kind="small">{item.tracking}</Txt>}
                      {!ready && <Badge label={item.status} tone={item.state === 'BLOCKED' ? 'danger' : 'info'} />}
                    </View>
                  </View>
                </Row>
              );
            })}
          </View>
          {found.found > found.items.length && size < 100 && (
            <Button look="secondary" label={`Afficher la suite (${found.found - found.items.length})`} onPress={() => setSize(size === 25 ? 50 : 100)} />
          )}
        </Card>
      )}
    </>
  );
}
