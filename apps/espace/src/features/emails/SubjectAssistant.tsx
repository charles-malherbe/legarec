import { creditorRequestAsked, creditorRequestSuggestion, emailSubjectAsk } from '@legarec/contracts';
import { Bouton, SuggestionIA, useToast } from '@legarec/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, ApiError } from '../../app/api';
import { useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';

/** The subject proposed for this message, and whether it is in « Objet »: said to the API when the message leaves. */
export interface SubjectDraft {
  id: string;
  applied: boolean;
}
/** Beyond, the screen stops waiting for the subject. */
const WAIT_MS = 60_000;
const FAILURES = {
  SUGGESTED: 'L’IA n’a pas trouvé d’objet. Écrivez-le vous-même.',
  FAILED: 'L’IA n’a pas trouvé d’objet. Écrivez-le vous-même.',
  REFUSED_BY_GUARD: 'L’objet proposé a été écarté par un garde-fou de l’IA. Écrivez-le vous-même.',
  OVER_BUDGET: 'Le budget mensuel de l’IA est atteint : écrivez l’objet vous-même.',
} as const;

/**
 * « Proposer un objet » (22/12/2026): from the text of a message filed with a case, whose names and contacts are masked
 * before it leaves. Shown as a suggestion: « Appliquer » puts it in « Objet », « Annuler » puts back what was typed.
 */
export function SubjectAssistant({
  on,
  caseId,
  text,
  subject,
  onSubject,
  onDraft,
}: {
  on: boolean;
  /** Without a case, the names could not be masked: nothing is asked. */
  caseId: string | null;
  text: string;
  subject: string;
  onSubject: (subject: string) => void;
  onDraft: (draft: SubjectDraft | null) => void;
}) {
  const change = useChange();
  const toast = useToast();
  const [asked, setAsked] = useState<{ id: string; expired: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<'proposed' | 'applied' | 'ignored'>('proposed');
  /** What was typed before « Appliquer ». */
  const [before, setBefore] = useState('');
  const path = asked ? `/emails/ai-subject/${asked.id}` : '';
  const { data: found, isError } = useQuery({
    queryKey: [path],
    enabled: asked !== null,
    queryFn: () => api(creditorRequestSuggestion, path, { background: true }),
    refetchInterval: (query) => (asked && !asked.expired && query.state.data?.waiting !== false ? 2_000 : false),
  });
  const waiting = asked !== null && !asked.expired && !isError && found?.waiting !== false;
  const last = found?.last ?? null;
  const ask = async () => {
    const body = emailSubjectAsk.safeParse({ caseId, text });
    if (!body.success) {
      toast({ tone: 'danger', message: body.error.issues[0]?.message ?? 'Votre message est trop long.' });
      return;
    }
    setSending(true);
    try {
      const { id } = await change('/emails/ai-subject', { body: body.data, schema: creditorRequestAsked });
      setStatus('proposed');
      setAsked({ id, expired: false });
      onDraft({ id, applied: false });
      window.setTimeout(() => setAsked((current) => (current?.id === id ? { id, expired: true } : current)), WAIT_MS);
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { code?: string } | null)?.code : null;
      toast({
        tone: 'danger',
        message:
          code === 'AI_OFF'
            ? 'L’assistant IA est désactivé pour l’objet des e-mails : écrivez-le vous-même.'
            : error instanceof ApiError && error.status === 429
              ? 'Trop de demandes en une heure : réessayez plus tard.'
              : 'L’objet n’a pas pu être demandé. Réessayez dans un instant.',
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
    <div className={layout.tightStack}>
      <span>
        <Bouton
          variant="secondary"
          size="sm"
          icon="sparkle"
          label={last ? 'Proposer un autre objet' : 'Proposer un objet avec l’IA'}
          disabled={!on || !caseId || !text.trim()}
          loading={sending || waiting}
          onPress={() => void ask()}
        />
      </span>
      <span className={layout.muted}>
        {!on
          ? 'Désactivé : « Objet des e-mails » s’active dans Paramètres › Assistant IA.'
          : !caseId
            ? 'Disponible pour un message rattaché au dossier d’un débiteur.'
            : 'D’après votre message. Les noms et coordonnées connus du dossier sont masqués avant l’envoi à l’IA.'}
      </span>
      {waiting ? (
        <p role="status" className={layout.muted}>
          Recherche d’un objet…
        </p>
      ) : last?.outcome === 'SUGGESTED' && last.text ? (
        <SuggestionIA
          title="Objet proposé"
          status={status}
          note="Proposé par l’IA, à vérifier avant l’envoi."
          appliedText="Objet appliqué."
          ignoredText="Objet ignoré."
          onApply={() => {
            setBefore(subject);
            onSubject(last.text!);
            settle('applied');
          }}
          onIgnore={() => settle('ignored')}
          onUndo={() => {
            if (status === 'applied') onSubject(before);
            settle('proposed');
          }}
        >
          {status === 'proposed' && <p>{last.text}</p>}
        </SuggestionIA>
      ) : last ? (
        <p role="status" className={layout.muted}>
          {FAILURES[last.outcome]}
        </p>
      ) : asked && (asked.expired || isError) ? (
        <p role="status" className={layout.muted}>
          Aucun objet n’est arrivé. Réessayez, ou écrivez-le vous-même.
        </p>
      ) : null}
    </div>
  );
}
