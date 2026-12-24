import {
  isSecurityEmail,
  TRANSACTIONAL_EMAIL_GROUP_LABELS,
  transactionalEmailDetail,
  transactionalEmailPreview,
  type TransactionalEmailDetail,
} from '@legarec/contracts';
import { View } from 'react-native';
import { ApiError } from '../../lib/client';
import { useApi } from '../../lib/data';
import { open } from '../../lib/open';
import { FormPage } from '../../ui/FormPage';
import { Badge, Button, Card, Empty, Fact, Failure, Loading, Notice, Txt } from '../../ui/kit';
import type { Tone } from '../../ui/theme';
import { Words as Paper } from './Preview';
import { wordsOf } from './text';
import { FirmIncomplete } from './TransactionalEmails';
import { firmIncomplete, History, PendingVersion, useVersions, Waiting, type Words } from './Versions';

const STATUS: Record<TransactionalEmailDetail['status'], (version: number) => { label: string; tone: Tone }> = {
  PUBLISHED: (version) => ({ label: version > 1 ? `Version ${version} du cabinet publiée` : 'Modèle du kit en service', tone: 'success' }),
  IMPORTED: (version) => ({ label: `Version ${version + 1} importée, à soumettre`, tone: 'warning' }),
  RESTORED: () => ({ label: 'Version restaurée, à soumettre', tone: 'warning' }),
  WAITING: () => ({ label: 'En attente de validation', tone: 'info' }),
};

/**
 * An e-mail that Legarec sends on its own: read, submitted, validated and restored here. Its file is written in Handlebars:
 * changing it stays on the web portal (24/12/2026).
 */
export function EmailPage({ id }: { id: string }) {
  const { data, error, refetch } = useApi(transactionalEmailDetail, `/transactional-emails/${encodeURIComponent(id)}`);
  if (data) return <Email key={data.id} item={data} onRefresh={() => void refetch()} />;
  if (error instanceof ApiError && error.status === 404)
    return <Empty title="E-mail introuvable" text="Cet e-mail n’existe pas, ou c’est une relance : voyez l’onglet « Recouvrement »." icon="mail" />;
  return error ? <Failure error={error} onRetry={() => void refetch()} /> : <Loading />;
}

function Email({ item, onRefresh }: { item: TransactionalEmailDetail; onRefresh: () => void }) {
  const words: Words = {
    submitBody: `Le Directeur valide la nouvelle version, ou le titulaire de la délégation administrative. Jusque-là, la version ${item.version} reste celle qui part.`,
    submitDetails: [
      { k: 'E-mail', v: item.name },
      { k: 'Nouvelle version', v: `v${item.version + 1}` },
      { k: 'Validation', v: item.validator },
    ],
    approveBody: 'Elle part dès maintenant, à la place de la précédente, dans chaque e-mail de ce type.',
    refuseBody: `La version ${item.version} reste celle qui part.`,
    reviewDetails: [
      { k: 'E-mail', v: item.name },
      { k: 'Destinataires', v: item.to },
    ],
    what: 'Fichier',
    inService: 'En service',
    restored: (version) =>
      version === 1 ? 'Modèle du kit copié dans une nouvelle version, à soumettre.' : `Version ${version} copiée dans une nouvelle version, à soumettre.`,
    kit: true,
  };
  const versions = useVersions(`/transactional-emails/${item.id}`, item, words);
  const pending = item.pending?.accepted ?? false;
  return (
    <FormPage onRefresh={onRefresh}>
      <View style={{ gap: 6 }}>
        <Txt kind="title">{item.name}</Txt>
        <Txt kind="small">{`E-mail transactionnel · ${TRANSACTIONAL_EMAIL_GROUP_LABELS[item.group]} · ${item.to}`}</Txt>
        <Badge {...STATUS[item.status](item.version)} />
      </View>
      {!item.editable &&
        (isSecurityEmail(item.id) ? (
          <Notice
            tone="info"
            title="E-mail de sécurité"
            text="Il garde le texte du kit d’e-mails validé : un e-mail de mot de passe, d’invitation, de vérification d’adresse, de double authentification, de nouvel appareil ou de code de signature ne se modifie pas."
          />
        ) : (
          <Notice tone="info" title="Modèle du cabinet" text="Écrit par le cabinet, il se lit ici avec la démonstration, et aucune règle ne l’envoie encore." />
        ))}
      <Waiting item={item} versions={versions} text={`${item.validator}. La version ${item.version} reste celle qui part jusqu’à la validation.`} />
      <Card title={pending ? 'Aperçu du fichier importé' : 'Aperçu'}>
        <Txt kind="small">{item.trigger}</Txt>
        <EmailPreview item={item} pending={pending} />
      </Card>
      {item.editable && (
        <Card title="Fichier du modèle">
          <Fact label="Destinataires" value={item.to} />
          <Fact label="Version en service" value={item.version > 1 ? `v${item.version} du ${item.date}` : 'v1, modèle du kit'} />
          <Fact label="Validation" value={item.validator} />
          <PendingVersion item={item} words={words} versions={versions} />
          {item.canImport && item.status !== 'WAITING' && (
            <Button
              look="secondary"
              icon="external"
              label="Modifier dans l’espace web"
              onPress={() => open(`/parametres/modeles/e-mails/${item.id}`, { onWeb: true })}
            />
          )}
        </Card>
      )}
      <History item={item} words={words} versions={versions} />
    </FormPage>
  );
}

/** Who sends it, to whom, its subject, then its words, filled by the API with the demonstration. */
function EmailPreview({ item, pending }: { item: TransactionalEmailDetail; pending: boolean }) {
  const { data, error, refetch } = useApi(transactionalEmailPreview, `/transactional-emails/${item.id}/preview${pending ? '?version=pending' : ''}`);
  return (
    <>
      <Fact label="De" value={item.from} />
      <Fact label="À" value={item.to} />
      <Fact label="Objet" value={data?.subject ?? (pending ? '…' : item.subject)} />
      <Fact label="Réponses" value={item.replies} />
      {!!item.attachment && <Fact label="Pièce jointe" value={item.attachment} />}
      {data ? (
        <Paper text={wordsOf(data.html)} />
      ) : firmIncomplete(error) ? (
        <FirmIncomplete />
      ) : error instanceof ApiError && error.status === 422 ? (
        <Notice tone="danger" title="Aperçu impossible" text="Ce fichier ne se remplit pas avec les données de démonstration : un champ lui manque." />
      ) : error ? (
        <Failure error={error} onRetry={() => void refetch()} />
      ) : (
        <Loading />
      )}
    </>
  );
}
