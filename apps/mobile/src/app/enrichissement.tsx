import {
  ENRICHMENT_COLUMNS,
  ENRICHMENT_FILE_MAX_MB,
  ENRICHMENT_REFUSALS,
  enrichmentJobs,
  enrichmentStarted,
  formatDate,
  type EnrichmentJob,
} from '@legarec/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';
import { FileCard } from '../features/FileCard';
import { Allowed, Page } from '../features/Page';
import { api } from '../lib/api';
import { count } from '../lib/cases';
import { ApiError } from '../lib/client';
import { useApi, useChange } from '../lib/data';
import { openFile, type PickedFile } from '../lib/files';
import { counted } from '../lib/groups';
import { Progress } from '../ui/charts';
import { useConfirm, useToast } from '../ui/feedback';
import { Badge, Button, Card, css, Empty, Fact, Failure, Notice, PageOutline, Txt } from '../ui/kit';

const JOBS = '/enrichment/jobs';
/** While a file is worked on, the page asks again; it never does otherwise. */
const READ_AGAIN_MS = 4_000;
/** A CSV, under the names that phones give it. */
const CSV_TYPES = ['text/csv', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel', 'text/plain'];
const reasonOf = (failure: unknown) =>
  (failure instanceof ApiError && ENRICHMENT_REFUSALS[failure.code ?? '']) || 'L’opération n’a pas abouti : réessayez dans quelques minutes.';
const lines = (total: number) => counted(total, 'ligne');
const sentAt = (job: EnrichmentJob) =>
  `${formatDate(job.createdAt.slice(0, 10))} à ${new Date(job.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })}`;

export default function EnrichmentPage() {
  return (
    <Allowed path="/enrichissement">
      <Enrichment />
    </Allowed>
  );
}

/** Enrichissement (EnrichmentPage.tsx of the web portal): a file of companies completed from public sources, then given back. */
function Enrichment() {
  const [following, setFollowing] = useState(false);
  const { data, error, isRefetching, refetch } = useApi(enrichmentJobs, JOBS, { refetchInterval: following ? READ_AGAIN_MS : undefined });
  const running = data?.jobs.some((job) => job.status === 'RUNNING') ?? false;
  if (running !== following) setFollowing(running);
  const queries = useQueryClient();
  const toast = useToast();
  if (!data) return error ? <Failure error={error} onRetry={() => void refetch()} /> : <PageOutline />;
  const send = async (file: PickedFile) => {
    try {
      const job = await api(enrichmentStarted, JOBS, { method: 'POST', file: await file.read() });
      const seen = Object.entries(job.columns).map(([field, title]) => `${title} (${ENRICHMENT_COLUMNS[field as keyof typeof ENRICHMENT_COLUMNS] ?? field})`);
      toast({ message: `Fichier reçu : ${lines(job.total)}. Colonnes reconnues : ${seen.join(', ')}.` });
      void queries.invalidateQueries({ queryKey: [JOBS] });
      return null;
    } catch (failure) {
      return reasonOf(failure);
    }
  };
  return (
    <Page refreshing={isRefetching && !running} onRefresh={() => void refetch()}>
      <Txt color="text-2">Complétez un fichier avec des données publiques</Txt>
      {data.connected ? (
        <FileCard
          title="Compléter un fichier"
          description="La première ligne porte les titres des colonnes. Il faut au moins une société, un SIREN, un SIRET, un site web, un e-mail ou un téléphone. Rien de ce que contient le fichier n’est remplacé."
          hint={`CSV, ${ENRICHMENT_FILE_MAX_MB} Mo et 5 000 lignes au plus`}
          types={CSV_TYPES}
          maxMb={ENRICHMENT_FILE_MAX_MB}
          sendLabel="Compléter le fichier"
          onSend={send}
        />
      ) : (
        <Notice
          tone="info"
          title="Service non relié"
          text="Le service d’enrichissement n’est pas encore relié à l’espace. Le Développeur peut le mettre en marche."
        />
      )}
      <View style={{ gap: 4 }}>
        <Txt kind="heading">Mes fichiers</Txt>
        <Txt kind="small">Visibles de vous seul, effacés au bout de 30 jours.</Txt>
      </View>
      {data.jobs.length === 0 ? <Empty title="Aucun fichier envoyé" /> : data.jobs.map((job) => <SentFile key={job.id} job={job} />)}
    </Page>
  );
}

function SentFile({ job }: { job: EnrichmentJob }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const done = job.status === 'FINISHED';
  const take = async () => {
    setLoading(true);
    try {
      await openFile(`${JOBS}/${job.id}/file`);
    } catch (failure) {
      toast({ message: reasonOf(failure), tone: 'danger' });
    } finally {
      setLoading(false);
    }
  };
  const remove = () =>
    confirm({
      title: 'Supprimer ce fichier ?',
      body: 'Le fichier et son résultat sont effacés tout de suite, sans retour possible.',
      confirmLabel: 'Supprimer',
      tone: 'danger',
      details: [
        { k: 'Envoyé le', v: sentAt(job) },
        { k: 'Contenu', v: lines(job.total) },
      ],
      onConfirm: async () => {
        await change(`${JOBS}/${job.id}`, { method: 'DELETE' });
        toast({ message: 'Fichier supprimé.' });
      },
    });
  return (
    <Card>
      <View style={[css.wrap, { justifyContent: 'space-between' }]}>
        <Txt kind="strong">{sentAt(job)}</Txt>
        <Badge label={done ? 'Terminé' : 'En cours'} tone={done ? 'success' : 'info'} />
      </View>
      <View style={{ gap: 6 }}>
        <Fact label="Contenu" value={lines(job.total)} />
        <Fact label="Effacé le" value={formatDate(job.expiresAt.slice(0, 10))} />
      </View>
      {!done && (
        <View accessible style={{ gap: 6 }}>
          <Txt kind="small">{`En cours : ${count(job.done)} sur ${lines(job.total)}`}</Txt>
          <Progress value={(100 * job.done) / Math.max(1, job.total)} />
        </View>
      )}
      <View style={css.wrap}>
        <Button icon="download" label="Télécharger" style={css.grow} disabled={!done} busy={loading} onPress={() => void take()} />
        <Button look="danger" icon="trash" label="Supprimer" onPress={remove} />
      </View>
    </Card>
  );
}
