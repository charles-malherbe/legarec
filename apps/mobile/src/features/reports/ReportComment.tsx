import { reportComment } from '@legarec/contracts';
import type { z } from 'zod';
import { ApiError } from '../../lib/client';
import { useChange } from '../../lib/data';
import { useToast } from '../../ui/feedback';
import { Button, Card, Txt } from '../../ui/kit';
import { Suggestion } from '../Suggestion';
import { useAct } from '../useAct';
import { useAttempts } from '../useAttempts';
import type { Period } from './figures';

const FAILURES: Record<NonNullable<z.infer<typeof reportComment>['last']>['outcome'], string> = {
  SUGGESTED: '',
  FAILED: 'L’IA n’a pas pu proposer de commentaire. Vous pouvez en demander un autre.',
  REFUSED_BY_GUARD: 'La proposition a été écartée par un garde-fou de l’IA. Vous pouvez en demander une autre.',
  OVER_BUDGET: 'Le budget mensuel de l’IA est atteint : aucune demande ne part avant le mois prochain.',
};

/** « Commentaire de la période »: proposed from the amounts, counts and rates only; applied, it goes into one's PDF of the same period. */
export function ReportComment({ creditor, period }: { creditor: string; period: Period }) {
  const change = useChange();
  const toast = useToast();
  const { act, busy } = useAct();
  const { data, waiting, watch } = useAttempts(reportComment, `/reports/ai-comment?${new URLSearchParams({ creditor, period }).toString()}`);
  if (!data?.available) return null;
  const last = data.last;
  const ask = async () => {
    try {
      await change('/reports/ai-comment', { body: { creditor, period } });
      watch(data.attempts);
    } catch (error) {
      toast({
        tone: 'danger',
        message:
          error instanceof ApiError && error.code === 'AI_OFF'
            ? 'L’assistant IA est désactivé pour les rapports.'
            : error instanceof ApiError && error.status === 429
              ? 'Trop de demandes en une heure : réessayez plus tard.'
              : 'La demande n’a pas abouti. Réessayez dans un instant.',
      });
    }
  };
  const decide = (id: string, decision: 'ACCEPTED' | 'IGNORED' | 'PENDING') => change(`/reports/ai-comment/${id}`, { method: 'PUT', body: { decision } });
  return (
    <Card title="Commentaire de la période">
      <Txt kind="small">Quelques phrases sur les chiffres de la période, à valider avant d’entrer dans le PDF.</Txt>
      {waiting ? (
        <Txt color="text-2">Commentaire en cours de rédaction…</Txt>
      ) : last?.outcome === 'SUGGESTED' ? (
        <Suggestion
          title="Commentaire proposé"
          subtitle={`Rédigé le ${last.made}`}
          status={last.decision === 'ACCEPTED' ? 'applied' : last.decision === 'IGNORED' ? 'ignored' : 'proposed'}
          applyLabel="Appliquer au PDF"
          appliedText="Commentaire appliqué : il figurera dans le PDF de cette période."
          ignoredText="Commentaire ignoré : le PDF sortira sans commentaire."
          note="Proposé par l’IA à partir des seuls chiffres de la période (montants, nombres, taux), à vérifier avant de l’appliquer."
          onApply={() => void act(() => decide(last.id, 'ACCEPTED'))}
          onIgnore={() =>
            void act(
              () => decide(last.id, 'IGNORED'),
              'Commentaire ignoré.',
              () => decide(last.id, 'PENDING'),
            )
          }
          onUndo={() => void act(() => decide(last.id, 'PENDING'))}
        >
          {last.paragraphs.map((text, index) => (
            <Txt key={index}>{text}</Txt>
          ))}
        </Suggestion>
      ) : (
        <Txt color="text-2">
          {last ? FAILURES[last.outcome] : 'L’IA rédige une proposition à partir des seuls montants, nombres et taux : aucun nom n’est envoyé.'}
        </Txt>
      )}
      <Button
        look="secondary"
        icon="sparkle"
        label={last ? 'Proposer un autre commentaire' : 'Proposer un commentaire'}
        busy={waiting || busy}
        onPress={() => void ask()}
      />
    </Card>
  );
}
