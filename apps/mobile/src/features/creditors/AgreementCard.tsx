import { creditorAgreement, formatDate } from '@legarec/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { api } from '../../lib/api';
import { ApiError } from '../../lib/client';
import { useApi } from '../../lib/data';
import { openFile, pickFiles, weight } from '../../lib/files';
import { failureText, useConfirm, useToast } from '../../ui/feedback';
import { Button, Card, Failure, Loading, Notice, Txt } from '../../ui/kit';

/** A newer file than the one shown to the creditor, and why it is not shown (yet). */
const LATEST = {
  PENDING: 'Nouveau fichier en cours d’analyse antivirus : il sera affiché au créancier dès qu’il sera jugé sain.',
  INFECTED: 'Le dernier fichier déposé a été bloqué par l’antivirus : il n’est pas affiché au créancier. Déposez un autre fichier.',
  FAILED: 'Le dernier fichier déposé n’a pas pu être analysé : il n’est pas affiché au créancier. Déposez-le de nouveau.',
} as const;
const MAX_BYTES = 15 * 1024 * 1024;

/** « Convention signée » (question 198): put here by the Director or the manager, shown to the creditor once found clean. */
export function AgreementCard({ creditorId, creditorName, canChange }: { creditorId: string; creditorName: string; canChange: boolean }) {
  const confirm = useConfirm();
  const toast = useToast();
  const queries = useQueryClient();
  const path = `/creditors/${encodeURIComponent(creditorId)}/agreement`;
  const [waiting, setWaiting] = useState(false);
  // Read again while the antivirus works.
  const { data, error, refetch } = useApi(creditorAgreement, path, { refetchInterval: waiting ? 5000 : undefined });
  const pending = data?.latest?.status === 'PENDING';
  if (data && pending !== waiting) setWaiting(pending);
  const [busy, setBusy] = useState(false);
  const replaces = data?.shown;
  const put = async () => {
    const [file] = await pickFiles(['application/pdf']);
    if (!file) return;
    if (file.size > MAX_BYTES) return toast({ tone: 'danger', message: 'Ce fichier dépasse 15 Mo.' });
    confirm({
      title: replaces ? 'Remplacer la convention signée ?' : 'Déposer la convention signée ?',
      body: 'Le fichier est analysé par l’antivirus, puis affiché au créancier dans son espace (Relevés et rapports). Chaque fichier déposé reste conservé.',
      confirmLabel: replaces ? 'Remplacer' : 'Déposer',
      details: [
        { k: 'Créancier', v: creditorName },
        { k: 'Fichier', v: `${file.name} · ${weight(file.size)}` },
        ...(replaces ? [{ k: 'Remplace', v: `la convention déposée le ${formatDate(replaces.on)}` }] : []),
      ],
      onConfirm: async () => {
        try {
          await api(z.undefined(), path, { method: 'POST', file: await file.read() });
        } catch (problem) {
          if (!(problem instanceof ApiError) || problem.status !== 415) throw problem;
          return toast({ tone: 'danger', message: 'Format refusé : PDF uniquement.' });
        }
        await queries.invalidateQueries({ predicate: ({ queryKey }) => String(queryKey[0]).startsWith('/creditors') });
        toast({ message: 'Convention déposée : elle sera affichée au créancier après l’analyse antivirus.' });
      },
    });
  };
  const read = async () => {
    setBusy(true);
    try {
      await openFile(`${path}/file`);
    } catch (problem) {
      toast({ tone: 'danger', message: failureText(problem) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Convention signée">
      {!data ? (
        error ? (
          <Failure error={error} onRetry={() => void refetch()} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          {data.shown ? (
            <>
              <Txt color="text-2">
                PDF · {data.shown.size} · déposée le {formatDate(data.shown.on)}
              </Txt>
              <Button look="secondary" icon="file" label="Ouvrir la convention" busy={busy} onPress={() => void read()} />
            </>
          ) : (
            <Txt color="text-2">Aucune convention signée déposée.</Txt>
          )}
          {data.latest && <Notice tone={pending ? 'info' : 'warning'} text={LATEST[data.latest.status]} />}
          {canChange && (
            <Button
              look="secondary"
              icon="upload"
              label={data.shown ? 'Remplacer par un nouveau PDF' : 'Déposer la convention signée'}
              onPress={() => void put()}
            />
          )}
        </>
      )}
    </Card>
  );
}
