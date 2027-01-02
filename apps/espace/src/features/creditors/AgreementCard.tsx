import { creditorAgreement, formatDate } from '@legarec/contracts';
import { ApiError, download, upload } from '@legarec/platform';
import { Alerte, Bouton, Carte, DepotFichiers, tailleFichier, useConfirm, useToast, type EtatFichier, useApercuPdf } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { useApi } from '../../app/data';

/** A newer file than the one shown to the creditor, and why it is not shown (yet). */
const LATEST = {
  PENDING: 'Nouveau fichier en cours d’analyse antivirus : il sera affiché au créancier dès qu’il sera jugé sain.',
  INFECTED: 'Le dernier fichier déposé a été bloqué par l’antivirus : il n’est pas affiché au créancier. Déposez un autre fichier.',
  FAILED: 'Le dernier fichier déposé n’a pas pu être analysé : il n’est pas affiché au créancier. Déposez-le de nouveau.',
} as const;

interface AgreementCardProps {
  creditorId: string;
  creditorName: string;
  /** The Director and the manager put or replace it; the others read it. */
  canChange: boolean;
}

/**
 * « Convention signée » (question 198): the PDF the creditor signed, put here by the Director or the manager, then shown in
 * the creditor's portal (Relevés et rapports) once the antivirus found it clean. A replacement keeps the former one.
 */
export function AgreementCard({ creditorId, creditorName, canChange }: AgreementCardProps) {
  const confirm = useConfirm();
  const toast = useToast();
  const path = `/creditors/${encodeURIComponent(creditorId)}/agreement`;
  const { data, error, refetch } = useApi(creditorAgreement, path);
  const [files, setFiles] = useState<File[]>([]);
  const [state, setState] = useState<EtatFichier | undefined>();
  const [sending, setSending] = useState(false);
  const pending = data?.latest?.status === 'PENDING';
  // Read again while the antivirus works: the creditor sees the file as soon as it is clean.
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => void refetch(), 5_000);
    return () => window.clearInterval(timer);
  }, [pending, refetch]);
  const file = files[0];

  const put = () => {
    if (!file) return;
    const replaces = data?.shown;
    confirm({
      title: replaces ? 'Remplacer la convention signée ?' : 'Déposer la convention signée ?',
      body: 'Le fichier est analysé par l’antivirus, puis affiché au créancier dans son espace (Relevés et rapports). Chaque fichier déposé reste conservé.',
      confirmLabel: replaces ? 'Remplacer' : 'Déposer',
      details: [
        { k: 'Créancier', v: creditorName },
        { k: 'Fichier', v: `${file.name} · ${tailleFichier(file.size)}` },
        ...(replaces ? [{ k: 'Remplace', v: `la convention déposée le ${formatDate(replaces.on)}` }] : []),
      ],
      onConfirm: async () => {
        setSending(true);
        setState({ label: 'Envoi…', tone: 'info', locked: true });
        try {
          await upload(z.undefined(), path, file);
          setFiles([]);
          setState(undefined);
          toast({ message: 'Convention déposée : elle sera affichée au créancier après l’analyse antivirus.' });
          await refetch();
        } catch (problem) {
          setState({ label: problem instanceof ApiError && problem.status === 415 ? 'Format refusé : PDF uniquement' : 'Échec', tone: 'danger' });
        } finally {
          setSending(false);
        }
      },
    });
  };

  const show = useApercuPdf();
  const save = async () => {
    try {
      const { blob, name } = await download(`${path}/file`);
      show({ blob, name, title: 'Convention de mandat signée' });
    } catch {
      toast({ message: 'La convention n’a pas pu être ouverte. Réessayez dans un instant.' });
    }
  };

  return (
    <Carte title="Convention signée">
      <div className={layout.stack}>
        {!data ? (
          error ? (
            <Alerte tone="danger" compact text="La convention signée n’a pas pu être chargée." />
          ) : (
            <p className={layout.muted}>Chargement…</p>
          )
        ) : data.shown ? (
          <div className={layout.inline}>
            <span className={`${layout.text} ${layout.grow}`}>
              <strong>Convention de mandat signée</strong>
              <span className={layout.hint}>
                PDF · {data.shown.size} · déposée le {formatDate(data.shown.on)}
              </span>
            </span>
            <Bouton variant="link" size="sm" label="Aperçu" ariaLabel="Aperçu de la convention de mandat signée" onPress={() => void save()} />
          </div>
        ) : (
          <p className={layout.muted}>Aucune convention signée déposée.</p>
        )}
        {data?.latest && <Alerte tone={data.latest.status === 'PENDING' ? 'info' : 'warning'} compact text={LATEST[data.latest.status]} />}
        {canChange && data && (
          <>
            <DepotFichiers
              label={data.shown ? 'Remplacer par un nouveau PDF' : 'Déposez la convention signée'}
              hint="PDF uniquement · 15 Mo max. Affichée au créancier dans son espace."
              accept=".pdf"
              maxMb={15}
              files={files}
              onChange={(picked) => {
                setFiles(picked.slice(-1));
                setState(undefined);
              }}
              states={[state]}
              busy={sending}
            />
            {file && <Bouton full icon="upload" loading={sending} label={data.shown ? 'Remplacer la convention' : 'Déposer la convention'} onPress={put} />}
          </>
        )}
      </div>
    </Carte>
  );
}
