import {
  companyName,
  creditorFileComments,
  DOCUMENT_CATEGORIES,
  DOCUMENT_TRASH_REFUSALS,
  documentCases,
  documentHistory,
  formatDate,
  formatDateTime,
  type DocumentItem,
} from '@legarec/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useApi, useChange } from '../../lib/data';
import { Sheet, useConfirm, useToast } from '../../ui/feedback';
import { Badge, Button, Fact, Failure, Loading, Notice, Row, Txt } from '../../ui/kit';
import { CaseChoice, type ChosenCase } from './CaseChoice';
import { allowed, documentPath, onDay, useDocumentActions, useOpenDocument } from './useDocuments';

/** « Aperçu du document »: what it is, where it stands, and what may be done with it. */
export function DocumentSheet({ item, onClose }: { item: DocumentItem; onClose: () => void }) {
  const files = useOpenDocument();
  const actions = useDocumentActions();
  const [panel, setPanel] = useState<'attach' | 'history' | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const { scanned, shareable, sendable, why } = allowed(item);
  if (panel === 'attach') return <Attach item={item} onClose={() => setPanel(null)} />;
  if (panel === 'history') return <History item={item} onClose={() => setPanel(null)} />;
  const shared = [item.sharedOn && `Créancier,${onDay(item.sharedOn)}`, item.visibleToDebtor && 'Débiteur'].filter(Boolean).join(', ');
  return (
    <Sheet
      title={item.name}
      description={`${DOCUMENT_CATEGORIES[item.category]} · ${item.kind} · ${item.size}`}
      onClose={onClose}
      foot={
        item.state !== 'BLOCKED' && (
          <Button
            icon="eye"
            label="Ouvrir"
            hint="Pour le lire, l’imprimer ou le partager"
            busy={files.busy === item.id}
            disabled={!scanned}
            onPress={() => files.open(item)}
          />
        )
      }
    >
      <Badge label={item.status} tone={item.tone} />
      <View style={{ gap: 8 }}>
        <Fact label="Dossier" value={item.caseId ? companyName(item.debtor) : 'À classer : aucun dossier'} />
        <Fact label="Créancier" value={companyName(item.creditor)} />
        {item.tracking !== '—' && <Fact label="Suivi" value={item.tracking} />}
        <Fact label="Partage" value={shared || 'Non partagé'} />
        <Fact label="Ajouté" value={`${formatDate(item.date)} · ${item.author}`} />
        <Fact
          label="Antivirus"
          value={item.state === 'SCANNING' ? 'Analyse en cours' : `${item.state === 'BLOCKED' ? 'Fichier bloqué' : 'Aucune menace'}${onDay(item.scannedOn)}`}
        />
        {item.creditorFile && <Fact label="Commentaires" value={creditorFileComments(item.creditorFile.comments)} />}
      </View>
      {why && <Txt kind="small">{why}</Txt>}
      {refusal && <Notice tone="danger" text={`Le document n’est pas parti : ${refusal}.`} />}
      {item.caseId && (
        <Button
          look="secondary"
          icon="folder"
          label="Voir le dossier"
          onPress={() => {
            onClose();
            router.push({ pathname: '/debiteurs/[id]', params: { id: item.caseId! } });
          }}
        />
      )}
      {!item.caseId && item.state !== 'BLOCKED' && <Button look="secondary" icon="link" label="Rattacher à un dossier" onPress={() => setPanel('attach')} />}
      {item.sealedOriginal && <Button look="secondary" icon="lock" label="Original avec code" onPress={() => files.openOriginal(item)} />}
      {shareable && <Button look="secondary" icon="users" label="Partager au créancier" onPress={() => actions.share([item])} />}
      {sendable && <Button look="secondary" icon="send" label="Envoyer au débiteur" onPress={() => actions.send(item, setRefusal)} />}
      <Button look="secondary" icon="clock" label="Historique" onPress={() => setPanel('history')} />
      {item.trash === 'ALLOWED' && <Button look="danger" icon="trash" label="Supprimer" onPress={() => actions.trash([item], onClose)} />}
      {item.trash && item.trash !== 'ALLOWED' && <Txt kind="small">Ne peut pas être supprimé : {DOCUMENT_TRASH_REFUSALS[item.trash]}.</Txt>}
    </Sheet>
  );
}

function History({ item, onClose }: { item: DocumentItem; onClose: () => void }) {
  const { data, error, refetch } = useApi(documentHistory, `${documentPath(item.id)}/history`);
  return (
    <Sheet title="Historique du document" description={item.name} onClose={onClose}>
      {!data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        <View>
          {data.items.map((entry, index) => (
            <Row key={`${entry.at}:${index}`} last={index === data.items.length - 1}>
              <Txt kind="strong">{entry.title}</Txt>
              {!!entry.detail && <Txt>{entry.detail}</Txt>}
              <Txt kind="small">{[formatDateTime(entry.at), entry.who].filter(Boolean).join(' · ')}</Txt>
            </Row>
          ))}
        </View>
      )}
    </Sheet>
  );
}

/** « Rattacher à un dossier » (06/12/2026): the API checks it all again, and the histories and the audit say it. */
function Attach({ item, onClose }: { item: DocumentItem; onClose: () => void }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const path = `${documentPath(item.id)}/cases`;
  const attach = (chosen: ChosenCase) =>
    confirm({
      title: `Rattacher ce document au dossier ${chosen.debtor} ?`,
      body: 'Le document rejoint le dossier et quitte « À classer ». L’historique du dossier, celui du document et le journal d’audit le notent.',
      confirmLabel: 'Rattacher',
      details: [
        { k: 'Document', v: item.name },
        { k: 'Dossier', v: `${chosen.debtor} · ${chosen.reference}` },
        { k: 'Créancier', v: chosen.creditor },
      ],
      onConfirm: async () => {
        try {
          await change(`${documentPath(item.id)}/attach`, { body: { caseId: chosen.id } });
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.status !== 409) throw failure;
          return toast({ tone: 'danger', message: 'Le document ou le dossier a changé entre-temps : rien n’a été rattaché.' });
        }
        onClose();
        toast({ message: `Document rattaché au dossier ${chosen.debtor}.` });
      },
    });
  return (
    <Sheet title="Rattacher à un dossier" description={item.name} onClose={onClose}>
      <CaseChoice
        name={path}
        read={async (query, signal) => (await api(documentCases, path, { method: 'POST', body: { query }, signal })).items}
        onPick={attach}
      />
    </Sheet>
  );
}
