import { CREDITOR_REPORT_PARTS, CREDITOR_REPORT_TEXT_MAX, creditorReport, todayInParis } from '@legarec/contracts';
import { Alerte, Bouton, Carte, Champ, SuggestionIA, useConfirm, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { z } from 'zod';
import { api, ApiError } from '../../app/api';
import { useChange } from '../../app/data';

type Report = z.infer<typeof creditorReport>;
type Parts = Report['parts'];
type Part = keyof Parts;
const PARTS = Object.entries(CREDITOR_REPORT_PARTS) as [Part, string][];
/** After this long without an answer, the screen stops reading again: the worker may be stopped. */
const WAIT_MS = 90_000;
const FAILURES: Record<NonNullable<Report['last']>['outcome'], string> = {
  SUGGESTED: '',
  FAILED: 'L’IA n’a pas pu proposer de rédaction. Vous pouvez en demander une autre.',
  REFUSED_BY_GUARD: 'La proposition a été écartée par un garde-fou de l’IA. Vous pouvez en demander une autre.',
  OVER_BUDGET: 'Le budget mensuel de l’IA est atteint : aucune demande ne part avant le mois prochain.',
};
const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1),
  );
/** The twelve ended months, the last one first. */
function endedMonths(): { value: string; label: string }[] {
  const [year, month] = todayInParis().split('-').map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, index) => {
    const value = new Date(Date.UTC(year, month - 2 - index, 1)).toISOString().slice(0, 7);
    return { value, label: monthLabel(value) };
  });
}
const codeOf = (error: unknown) => (error instanceof ApiError ? (error.body as { code?: string } | null)?.code : undefined);

/**
 * « Rapport rédigé au créancier » (question 313, 07/12/2026): for the creditor picked, the Director writes the synthesis,
 * the actions, the points of attention and the recommendations of an ended month; the assistant may propose them, from the
 * figures and the actions of the month only, and nothing is written into the draft without « Appliquer ». Sent after its
 * confirmation, the report joins the monthly report of that month in the creditor's space, and no longer changes.
 */
export function CreditorReport({ creditor, creditorName }: { creditor: string; creditorName: string }) {
  const months = endedMonths();
  const [month, setMonth] = useState(months[0]!.value);
  const path = `/creditor-reports?creditor=${creditor}&month=${month}`;
  const { data, error } = useQuery({ queryKey: [path], queryFn: () => api(creditorReport, path) });
  return (
    <Carte
      title="Rapport rédigé au créancier"
      description="Synthèse, actions menées, points d’attention et recommandations du mois, joints au rapport mensuel de son espace une fois envoyés."
    >
      <div className={layout.stack}>
        <Champ label="Mois du rapport" type="select" value={month} options={months} onChange={setMonth} />
        {error ? (
          <Alerte tone="danger" title="Le rapport n’a pas pu être chargé." />
        ) : data ? (
          <Draft key={`${path}|${data.status}|${data.version}`} creditor={creditor} creditorName={creditorName} month={month} path={path} report={data} />
        ) : (
          <p className={layout.muted}>Chargement…</p>
        )}
      </div>
    </Carte>
  );
}

function Draft({ creditor, creditorName, month, path, report }: { creditor: string; creditorName: string; month: string; path: string; report: Report }) {
  const change = useChange();
  const toast = useToast();
  const confirm = useConfirm();
  const [parts, setParts] = useState<Parts>(report.parts);
  const [saving, setSaving] = useState(false);
  /** The tries already there when asking: read again every two seconds until one more comes. */
  const [asked, setAsked] = useState<{ attempts: number; expired: boolean } | null>(null);
  const { data } = useQuery({
    queryKey: [path],
    queryFn: () => api(creditorReport, path, { background: true }),
    initialData: report,
    refetchInterval: (query) => (asked && !asked.expired && (query.state.data?.attempts ?? 0) <= asked.attempts ? 2_000 : false),
  });
  const current = data ?? report;
  const waiting = asked !== null && !asked.expired && current.attempts <= asked.attempts;
  const last = current.last;
  const sent = current.status === 'SENT';
  const dirty = PARTS.some(([key]) => parts[key] !== report.parts[key]);
  const body = { creditor, month, ...parts };

  const save = async () => {
    setSaving(true);
    try {
      await change('/creditor-reports', { method: 'PUT', body });
      toast({ message: 'Brouillon enregistré.' });
    } catch (failure) {
      toast({
        tone: 'danger',
        message: codeOf(failure) === 'ALREADY_SENT' ? 'Ce rapport a déjà été envoyé.' : 'Le brouillon n’a pas été enregistré. Réessayez.',
      });
    } finally {
      setSaving(false);
    }
  };
  const ask = async () => {
    try {
      await change('/creditor-reports/ai', { body: { creditor, month } });
      const mark = { attempts: current.attempts, expired: false };
      setAsked(mark);
      window.setTimeout(() => setAsked((value) => (value === mark ? { ...mark, expired: true } : value)), WAIT_MS);
    } catch (failure) {
      const code = codeOf(failure);
      toast({
        tone: 'danger',
        message:
          code === 'AI_OFF'
            ? 'L’assistant IA est désactivé pour les rapports rédigés.'
            : failure instanceof ApiError && failure.status === 429
              ? 'Trop de demandes en une heure : réessayez plus tard.'
              : 'La demande n’a pas abouti. Réessayez dans un instant.',
      });
    }
  };
  const decide = (id: string, decision: 'ACCEPTED' | 'IGNORED' | 'PENDING') => change(`/creditor-reports/ai/${id}`, { method: 'PUT', body: { decision } });
  const apply = (proposal: Parts, id: string) => {
    const before = parts;
    setParts(proposal);
    void decide(id, 'ACCEPTED');
    toast({
      message: 'Proposition appliquée à la rédaction : relisez-la avant de l’envoyer.',
      undo: () => {
        setParts(before);
        void decide(id, 'PENDING');
      },
    });
  };
  const send = () =>
    confirm({
      title: 'Envoyer le rapport rédigé ?',
      body: 'Le rapport rejoint le rapport mensuel de ce mois dans l’espace du créancier. Une fois envoyé, il ne peut plus être modifié.',
      details: [
        { k: 'Créancier', v: creditorName },
        { k: 'Mois', v: monthLabel(month) },
        ...PARTS.map(([key, label]) => ({
          k: label,
          v: parts[key].trim() ? `${parts[key].trim().length.toLocaleString('fr-FR')} caractères` : 'Vide, absente du rapport',
        })),
      ],
      confirmLabel: 'Envoyer au créancier',
      onConfirm: async () => {
        try {
          // The text confirmed is the one saved: saved first if it changed, then sent with its version.
          if (dirty || current.version === 0) await change('/creditor-reports', { method: 'PUT', body });
          const fresh = await api(creditorReport, path);
          await change('/creditor-reports/send', { body: { creditor, month, version: fresh.version } });
          toast({ message: 'Rapport envoyé : il figure dans le rapport mensuel de l’espace du créancier.' });
        } catch (failure) {
          const code = codeOf(failure);
          toast({
            tone: 'danger',
            message:
              code === 'CHANGED'
                ? 'Le rapport a changé depuis votre confirmation : relisez-le avant de l’envoyer.'
                : code === 'ALREADY_SENT'
                  ? 'Ce rapport a déjà été envoyé.'
                  : code === 'INVALID'
                    ? 'Écrivez au moins la synthèse avant d’envoyer le rapport.'
                    : 'L’envoi n’a pas abouti. Réessayez.',
          });
        }
      },
    });

  if (sent)
    return (
      <div className={layout.stack}>
        <Alerte tone="success" title={`Envoyé le ${current.sent ?? ''}`}>
          Le rapport figure dans le rapport mensuel de {monthLabel(month)} de l’espace du créancier. Il ne peut plus être modifié.
        </Alerte>
        {PARTS.filter(([key]) => current.parts[key].trim()).map(([key, label]) => (
          <section key={key} aria-label={label}>
            <h3 className={layout.strong}>{label}</h3>
            {current.parts[key]
              .split(/\n+/u)
              .filter((line) => line.trim())
              .map((line, index) => (
                <p key={index} className={layout.body}>
                  {line}
                </p>
              ))}
          </section>
        ))}
      </div>
    );

  return (
    <div className={layout.stack}>
      {current.available &&
        (waiting ? (
          <p role="status" className={layout.muted}>
            Rédaction en cours de préparation…
          </p>
        ) : last?.outcome === 'SUGGESTED' && last.parts ? (
          <SuggestionIA
            title="Rédaction proposée"
            subtitle={`Proposée le ${last.made}`}
            status={last.decision === 'ACCEPTED' ? 'applied' : last.decision === 'IGNORED' ? 'ignored' : 'proposed'}
            applyLabel="Appliquer à la rédaction"
            appliedText="Proposition appliquée : relisez et complétez la rédaction ci-dessous avant de l’envoyer."
            ignoredText="Proposition ignorée : la rédaction reste la vôtre."
            note="Proposé par l’IA, à vérifier : rédigé à partir des seuls chiffres et actions du mois, sans nom ni référence."
            onApply={() => apply(last.parts!, last.id)}
            onIgnore={() => void decide(last.id, 'IGNORED').then(() => toast({ message: 'Proposition ignorée.', undo: () => void decide(last.id, 'PENDING') }))}
            onUndo={() => void decide(last.id, 'PENDING')}
          >
            {PARTS.filter(([key]) => last.parts![key].trim()).map(([key, label]) => (
              <p key={key} className={layout.body}>
                <strong>{label} : </strong>
                {last.parts![key]}
              </p>
            ))}
          </SuggestionIA>
        ) : last ? (
          <p role="status" className={layout.muted}>
            {FAILURES[last.outcome]}
          </p>
        ) : null)}
      {PARTS.map(([key, label]) => (
        <Champ
          key={key}
          label={label}
          type="textarea"
          rows={4}
          value={parts[key]}
          maxLength={CREDITOR_REPORT_TEXT_MAX}
          optional={key !== 'synthesis'}
          required={key === 'synthesis'}
          help={key === 'attention' ? 'Laissée vide, cette partie n’apparaît pas dans le rapport.' : undefined}
          onChange={(value) => setParts((before) => ({ ...before, [key]: value }))}
        />
      ))}
      <div className={layout.inline}>
        {current.available && (
          <Bouton
            variant="secondary"
            size="sm"
            icon="sparkle"
            label={last ? 'Proposer une autre rédaction' : 'Proposer une rédaction'}
            loading={waiting}
            onPress={() => void ask()}
          />
        )}
        <Bouton variant="secondary" size="sm" label="Enregistrer le brouillon" loading={saving} disabled={!dirty} onPress={() => void save()} />
        <Bouton size="sm" label="Envoyer au créancier" disabled={!parts.synthesis.trim()} onPress={send} />
      </div>
    </div>
  );
}
