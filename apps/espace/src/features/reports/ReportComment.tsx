import { reportComment } from '@legarec/contracts';
import { Bouton, Carte, SuggestionIA, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { z } from 'zod';
import { api, ApiError } from '../../app/api';
import { useChange } from '../../app/data';

type Period = 'month' | 'quarter' | 'year';
/** After this long without an answer, the screen stops reading again: the worker may be stopped. */
const WAIT_MS = 90_000;
const FAILURES: Record<NonNullable<z.infer<typeof reportComment>['last']>['outcome'], string> = {
  SUGGESTED: '',
  FAILED: 'L’IA n’a pas pu proposer de commentaire. Vous pouvez en demander un autre.',
  REFUSED_BY_GUARD: 'La proposition a été écartée par un garde-fou de l’IA. Vous pouvez en demander une autre.',
  OVER_BUDGET: 'Le budget mensuel de l’IA est atteint : aucune demande ne part avant le mois prochain.',
};

/**
 * « Commentaire de la période » (06/12/2026): a few sentences on the figures of the screen, proposed by the assistant from
 * the amounts, counts and rates only. Applied, they go into one's PDF of the same period; ignored or never applied, the PDF
 * has no comment. Absent when the AI is off, on the server or in Paramètres › Assistant IA.
 */
export function ReportComment({ creditor, period }: { creditor: string; period: Period }) {
  const change = useChange();
  const toast = useToast();
  const path = `/reports/ai-comment?creditor=${creditor}&period=${period}`;
  /** The tries already there when asking: read again every two seconds until one more comes. */
  const [asked, setAsked] = useState<{ path: string; attempts: number; expired: boolean } | null>(null);
  const awaits = (attempts: number | undefined) => asked !== null && asked.path === path && !asked.expired && (attempts ?? 0) <= asked.attempts;
  const { data } = useQuery({
    queryKey: [path],
    // Read again by the screen itself while it waits: it does not keep the session open.
    queryFn: () => api(reportComment, path, { background: true }),
    refetchInterval: (query) => (awaits(query.state.data?.attempts) ? 2_000 : false),
  });
  if (!data?.available) return null;
  const waiting = awaits(data.attempts);
  const last = data.last;

  const ask = async () => {
    const mark = { path, attempts: data.attempts, expired: false };
    try {
      await change('/reports/ai-comment', { body: { creditor, period } });
      setAsked(mark);
      window.setTimeout(() => setAsked((current) => (current === mark ? { ...mark, expired: true } : current)), WAIT_MS);
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : null;
      toast({
        tone: 'danger',
        message:
          code === 'AI_OFF'
            ? 'L’assistant IA est désactivé pour les rapports.'
            : error instanceof ApiError && error.status === 429
              ? 'Trop de demandes en une heure : réessayez plus tard.'
              : 'La demande n’a pas abouti. Réessayez dans un instant.',
      });
    }
  };
  const decide = (id: string, decision: 'ACCEPTED' | 'IGNORED' | 'PENDING') => change(`/reports/ai-comment/${id}`, { method: 'PUT', body: { decision } });

  return (
    <Carte
      title="Commentaire de la période"
      info="Quelques phrases sur les chiffres de la période, à valider avant d’entrer dans le PDF."
      // On the line of the title: without a comment yet, the card is two lines (02/01/2027).
      tools={
        <Bouton
          variant="ai"
          size="sm"
          icon="sparkle"
          label={last ? 'Proposer un autre commentaire' : 'Proposer un commentaire'}
          loading={waiting}
          onPress={() => void ask()}
        />
      }
    >
      <div className={layout.stack}>
        {waiting ? (
          <p role="status" className={layout.muted}>
            Commentaire en cours de rédaction…
          </p>
        ) : last?.outcome === 'SUGGESTED' ? (
          <SuggestionIA
            title="Commentaire proposé"
            subtitle={`Rédigé le ${last.made}`}
            status={last.decision === 'ACCEPTED' ? 'applied' : last.decision === 'IGNORED' ? 'ignored' : 'proposed'}
            applyLabel="Appliquer au PDF"
            appliedText="Commentaire appliqué : il figurera dans le PDF de cette période."
            ignoredText="Commentaire ignoré : le PDF sortira sans commentaire."
            note="Proposé par l’IA à partir des seuls chiffres de la période (montants, nombres, taux), à vérifier avant de l’appliquer."
            onApply={() => void decide(last.id, 'ACCEPTED')}
            onIgnore={() => void decide(last.id, 'IGNORED').then(() => toast({ message: 'Commentaire ignoré.', undo: () => void decide(last.id, 'PENDING') }))}
            onUndo={() => void decide(last.id, 'PENDING')}
          >
            {last.paragraphs.map((text, index) => (
              <p key={index} className={layout.body}>
                {text}
              </p>
            ))}
          </SuggestionIA>
        ) : last ? (
          <p role="status" className={layout.muted}>
            {FAILURES[last.outcome]}
          </p>
        ) : (
          <p className={layout.muted}>L’IA rédige une proposition à partir des seuls montants, nombres et taux : aucun nom n’est envoyé.</p>
        )}
      </div>
    </Carte>
  );
}
