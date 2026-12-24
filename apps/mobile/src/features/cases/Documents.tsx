import { DOCUMENT_CATEGORIES, documentList, formatDate, type CaseDetail, type DocumentItem } from '@legarec/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { openFile, photograph, pickFiles } from '../../lib/files';
import { CASE_FILES } from '../../lib/handed';
import { useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Card, css, Empty, Failure, Icon, Loading, Row, Txt } from '../../ui/kit';
import { caseOf } from './shared';
import { useCaseFiles } from './useCaseFiles';

export function Documents({ data }: { data: CaseDetail }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [size, setSize] = useState(25);
  const [reading, setReading] = useState<string | null>(null);
  const { sending, propose } = useCaseFiles();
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
  const target = { id: data.id, label: caseOf(data) };
  const drop = async () => {
    const picked = await pickFiles(CASE_FILES, true);
    if (picked.length) propose(target, picked);
  };
  const shoot = async () => {
    const photo = await photograph();
    if (photo) propose(target, [photo]);
  };
  if (!found) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
  return (
    <>
      {/* A settled or lost case takes no more file. */}
      {data.canAct && data.status !== 'SETTLED' && data.status !== 'LOST' && (
        <>
          <Button look="secondary" icon="camera" label="Photographier un document" disabled={sending} onPress={() => void shoot()} />
          <Button look="secondary" icon="upload" label="Déposer un fichier" busy={sending} hint="PDF ou images, 10 Mo au plus" onPress={() => void drop()} />
        </>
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
