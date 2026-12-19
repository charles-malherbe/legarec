import {
  ENRICHMENT_COLUMNS,
  ENRICHMENT_FILE_MAX_MB,
  ENRICHMENT_REFUSALS,
  enrichmentJobs,
  enrichmentStarted,
  formatDate,
  type EnrichmentJob,
} from '@legarec/contracts';
import { ApiError, download, saveFile, upload } from '@legarec/platform';
import { Alerte, Bouton, Carte, DepotFichiers, EtatListe, PageHeader, Progression, Tableau, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi, useChange } from '../../app/data';

const JOBS = '/enrichment/jobs';
/** While a file is worked on, the page asks again; it never does otherwise. */
const READ_AGAIN_MS = 4_000;
const REFUSED = 'L’opération n’a pas abouti : réessayez dans quelques minutes.';
const lines = (count: number) => `${count.toLocaleString('fr-FR')} ligne${count > 1 ? 's' : ''}`;
const reasonOf = (failure: unknown) =>
  (failure instanceof ApiError && ENRICHMENT_REFUSALS[(failure.body as { code?: string } | null)?.code ?? '']) || REFUSED;

/** Enrichissement (19/12/2026): a file of companies and contacts, completed from public sources, then given back. */
export function EnrichmentPage() {
  const { data, isError, refetch } = useApi(enrichmentJobs, JOBS, {
    refetchInterval: ({ state }) => (state.data?.jobs.some((job) => job.status === 'RUNNING') ? READ_AGAIN_MS : false),
  });
  return (
    <>
      <PageHeader
        title="Enrichissement"
        description="Complétez un fichier d’entreprises et de contacts à partir de sources publiques : SIREN, adresse, téléphone, site, e-mail. Chaque valeur trouvée porte sa source."
      />
      <div className={layout.stack}>
        {isError ? (
          <EtatListe kind="error" actionLabel="Réessayer" onAction={() => void refetch()} />
        ) : !data ? (
          <EtatListe kind="loading" />
        ) : (
          <>
            {data.connected ? (
              <SendFile />
            ) : (
              <Alerte
                tone="info"
                title="Service non relié"
                text="Le service d’enrichissement n’est pas encore relié à l’espace. Le Développeur peut le mettre en marche."
              />
            )}
            <Files jobs={data.jobs} />
          </>
        )}
      </div>
    </>
  );
}

function SendFile() {
  const client = useQueryClient();
  const toast = useToast();
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const [file] = files;
    if (!file) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const job = await upload(enrichmentStarted, JOBS, file);
      setFiles([]);
      const seen = Object.entries(job.columns).map(([field, title]) => `${title} (${ENRICHMENT_COLUMNS[field as keyof typeof ENRICHMENT_COLUMNS] ?? field})`);
      toast({ message: `Fichier reçu : ${lines(job.total)}. Colonnes reconnues : ${seen.join(', ')}.` });
      await client.invalidateQueries({ queryKey: [JOBS] });
    } catch (failure) {
      setProblem(reasonOf(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Carte
      title="Compléter un fichier"
      description="La première ligne porte les titres des colonnes. Il faut au moins une société, un SIREN, un SIRET, un site web, un e-mail ou un téléphone. Rien de ce que contient le fichier n’est remplacé."
    >
      <div className={layout.stack}>
        <DepotFichiers
          label="Fichier à compléter"
          hint={`CSV, ${ENRICHMENT_FILE_MAX_MB} Mo et 5 000 lignes au plus`}
          accept=".csv"
          maxMb={ENRICHMENT_FILE_MAX_MB}
          files={files}
          onChange={setFiles}
          busy={busy}
        />
        {problem && <Alerte tone="danger" compact text={problem} />}
        <div className={layout.end}>
          <Bouton label="Compléter le fichier" disabled={!files.length} loading={busy} onPress={() => void send()} />
        </div>
      </div>
    </Carte>
  );
}

const sentAt = (job: EnrichmentJob) =>
  `${formatDate(job.createdAt.slice(0, 10))} à ${new Date(job.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' })}`;

function Files({ jobs }: { jobs: EnrichmentJob[] }) {
  const change = useChange();
  const confirm = useConfirm();
  const toast = useToast();
  const [loading, setLoading] = useState<string>();
  const take = async (job: EnrichmentJob) => {
    setLoading(job.id);
    try {
      const { blob, name } = await download(`${JOBS}/${job.id}/file`);
      saveFile(blob, name);
    } catch (failure) {
      toast({ message: reasonOf(failure), tone: 'danger' });
    } finally {
      setLoading(undefined);
    }
  };
  const remove = (job: EnrichmentJob) =>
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
    <Carte title="Mes fichiers" description="Visibles de vous seul, effacés au bout de 30 jours.">
      <Tableau
        caption="Mes fichiers envoyés à l’enrichissement"
        hideCaption
        narrowCards
        rows={jobs}
        rowId={(job) => job.id}
        emptyTitle="Aucun fichier envoyé"
        columns={[
          { key: 'sent', label: 'Envoyé le', value: sentAt },
          { key: 'lines', label: 'Contenu', value: (job) => lines(job.total) },
          {
            key: 'state',
            label: 'État',
            render: (job) =>
              job.status === 'FINISHED' ? (
                'Terminé'
              ) : (
                <div className={layout.tightStack}>
                  <span>{`En cours : ${job.done.toLocaleString('fr-FR')} sur ${lines(job.total)}`}</span>
                  <Progression label={`Fichier du ${sentAt(job)}`} value={(100 * job.done) / Math.max(1, job.total)} />
                </div>
              ),
          },
          { key: 'until', label: 'Effacé le', value: (job) => formatDate(job.expiresAt.slice(0, 10)) },
          {
            key: 'actions',
            label: 'Actions',
            align: 'right',
            render: (job) => (
              <div className={layout.end}>
                <Bouton
                  label="Télécharger"
                  ariaLabel={`Télécharger le fichier du ${sentAt(job)}`}
                  size="sm"
                  disabled={job.status !== 'FINISHED'}
                  loading={loading === job.id}
                  onPress={() => void take(job)}
                />
                <Bouton label="Supprimer" ariaLabel={`Supprimer le fichier du ${sentAt(job)}`} size="sm" variant="secondary" onPress={() => remove(job)} />
              </div>
            ),
          },
        ]}
      />
    </Carte>
  );
}
