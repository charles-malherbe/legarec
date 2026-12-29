import { creditorRequestAsked, creditorRequestSuggestion } from '@legarec/contracts';
import { Bouton, SuggestionIA, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiError } from '../../app/api';
import { useChange } from '../../app/data';

export type NoteDraft = { id: string; applied: boolean };
/** Beyond, the screen stops waiting for the summary. */
const WAIT_MS = 90_000;
const FAILURES = {
  SUGGESTED: 'L’IA n’a pas pu résumer la conversation : écrivez la note vous-même.',
  FAILED: 'L’IA n’a pas pu résumer la conversation : écrivez la note vous-même.',
  REFUSED_BY_GUARD: 'Le résumé a été écarté par un garde-fou de l’IA : écrivez la note vous-même.',
  OVER_BUDGET: 'Le budget mensuel de l’IA est atteint : écrivez la note vous-même.',
} as const;
const REFUSALS: Record<string, string> = {
  AI_OFF: 'L’assistant IA est désactivé pour les notes de suivi : écrivez la note vous-même.',
  CASE_CLOSED: 'Le dossier est clos : rouvrez la page.',
  NO_CONVERSATION: 'Aucun échange à résumer dans ce dossier.',
};

/**
 * « Résumer la conversation avec l'IA » (29/12/2026): from the last messages and calls of the case, a note shown as a
 * suggestion to check. « Appliquer » puts it in the field, « Annuler » puts back what was typed; the history gets nothing
 * without « Ajouter la note ».
 */
export function NoteAssistant({
  caseId,
  on,
  text,
  onText,
  onDraft,
}: {
  caseId: string;
  on: boolean;
  text: string;
  onText: (text: string) => void;
  onDraft: (draft: NoteDraft) => void;
}) {
  const change = useChange();
  const toast = useToast();
  const [asked, setAsked] = useState<{ id: string; expired: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<'proposed' | 'applied' | 'ignored'>('proposed');
  /** What was typed before « Appliquer ». */
  const [before, setBefore] = useState('');
  const path = asked ? `/cases/${caseId}/notes/ai-draft/${asked.id}` : '';
  const { data: found, isError } = useQuery({
    queryKey: [path],
    enabled: asked !== null,
    queryFn: () => api(creditorRequestSuggestion, path, { background: true }),
    refetchInterval: (query) => (asked && !asked.expired && query.state.data?.waiting !== false ? 2_000 : false),
  });
  const waiting = asked !== null && !asked.expired && !isError && found?.waiting !== false;
  const last = found?.last ?? null;

  const ask = async () => {
    setSending(true);
    try {
      const { id } = await change(`/cases/${caseId}/notes/ai-draft`, { method: 'POST', schema: creditorRequestAsked });
      setStatus('proposed');
      setAsked({ id, expired: false });
      onDraft({ id, applied: false });
      window.setTimeout(() => setAsked((current) => (current?.id === id ? { id, expired: true } : current)), WAIT_MS);
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : undefined;
      toast({
        tone: 'danger',
        message:
          (code && REFUSALS[code]) ??
          (error instanceof ApiError && error.status === 429
            ? 'Trop de résumés en une heure : réessayez plus tard.'
            : 'Le résumé n’a pas pu être demandé. Réessayez dans un instant.'),
      });
    } finally {
      setSending(false);
    }
  };
  const settle = (next: typeof status) => {
    setStatus(next);
    if (asked) onDraft({ id: asked.id, applied: next === 'applied' });
  };

  return (
    <>
      <div className={layout.tightStack}>
        <span>
          <Bouton
            variant="ai"
            size="sm"
            icon="sparkle"
            label={last ? 'Proposer un autre résumé' : 'Résumer la conversation avec l’IA'}
            disabled={!on}
            loading={sending || waiting}
            onPress={() => void ask()}
          />
        </span>
        <span className={layout.muted}>
          {on
            ? 'L’IA lit les derniers échanges du dossier (e-mails, SMS, espace paiement, notes d’appel). Les noms et coordonnées connus sont masqués avant l’envoi à l’IA.'
            : 'Résumé désactivé : « Notes de suivi » s’active dans Paramètres › Assistant IA.'}
        </span>
      </div>
      {waiting ? (
        <p role="status" className={layout.muted}>
          Résumé en cours de préparation…
        </p>
      ) : last?.outcome === 'SUGGESTED' && last.text ? (
        <SuggestionIA
          title="Résumé de la conversation"
          status={status}
          note="Proposé par l’IA, à vérifier : relisez et corrigez la note avant de l’ajouter."
          appliedText="Résumé placé dans « Note »."
          ignoredText="Résumé ignoré."
          onApply={() => {
            setBefore(text);
            onText(last.text!);
            settle('applied');
          }}
          onIgnore={() => settle('ignored')}
          onUndo={() => {
            if (status === 'applied') onText(before);
            settle('proposed');
          }}
        >
          {status === 'proposed' && last.text.split(/\n+/u).map((line, index) => <p key={index}>{line}</p>)}
        </SuggestionIA>
      ) : last ? (
        <p role="status" className={layout.muted}>
          {FAILURES[last.outcome]}
        </p>
      ) : asked && (asked.expired || isError) ? (
        <p role="status" className={layout.muted}>
          Aucun résumé n’est arrivé. Réessayez, ou écrivez la note vous-même.
        </p>
      ) : null}
    </>
  );
}
