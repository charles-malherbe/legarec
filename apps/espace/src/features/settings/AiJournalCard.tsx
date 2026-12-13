import {
  AI_DECISION_LABELS,
  AI_FEATURE_LABELS,
  AI_JOURNAL_PAGE,
  AI_OUTCOME_LABELS,
  aiJournal,
  canAccessTechnicalSettings,
  formatDateTime,
  formatMicroEuros,
  type AiJournal,
  type AiJournalEntry,
} from '@legarec/contracts';
import { ApiError } from '@legarec/platform';
import { Badge, Carte, EtatListe, Pagination, Tableau, type IconName, type Tone } from '@legarec/ui';
import { useId, useState } from 'react';
import { useApi } from '../../app/data';
import { useExport } from '../../app/exportFile';
import { useCurrentUser } from '../../app/session';
import layout from '@legarec/ui/layout.module.css';
import css from './AiSection.module.css';

/** Each decision with its colour and its icon (13/12/2026): never the colour alone, the label always says it. */
const DECISIONS: Record<AiJournalEntry['decision'], { tone: Tone; icon: IconName }> = {
  PENDING: { tone: 'neutral', icon: 'clock' },
  ACCEPTED: { tone: 'success', icon: 'check' },
  MODIFIED: { tone: 'info', icon: 'edit' },
  IGNORED: { tone: 'neutral', icon: 'x' },
  REPORTED: { tone: 'warning', icon: 'alert' },
};
const OUTCOMES: Record<Exclude<AiJournalEntry['outcome'], 'SUGGESTED'>, { tone: Tone; icon: IconName }> = {
  REFUSED_BY_GUARD: { tone: 'warning', icon: 'shield' },
  FAILED: { tone: 'danger', icon: 'x-circle' },
  OVER_BUDGET: { tone: 'warning', icon: 'euro' },
};
const percent = (part: number, whole: number) => `${Math.round((part * 100) / whole)} %`;

/**
 * « 30 derniers jours : 82 % acceptées telles quelles, 13 % modifiées, 5 % ignorées, 3 signalements », the words of the
 * mockup, one badge each in the colours of the decisions of the table (13/12/2026); nothing before a first decision.
 */
export function journalSummary({ last30Days: days }: AiJournal): { label: string; tone: Tone; icon: IconName }[] {
  const decided = days.accepted + days.modified + days.ignored;
  if (decided === 0 && days.reported === 0) return [];
  const shares = decided
    ? [
        { label: `${percent(days.accepted, decided)} acceptées telles quelles`, ...DECISIONS.ACCEPTED },
        { label: `${percent(days.modified, decided)} modifiées`, ...DECISIONS.MODIFIED },
        { label: `${percent(days.ignored, decided)} ignorées`, ...DECISIONS.IGNORED },
      ]
    : [];
  return [...shares, { label: `${days.reported} ${days.reported > 1 ? 'signalements' : 'signalement'}`, ...DECISIONS.REPORTED }];
}

/**
 * The journal of the assistant (docs/ia.md): every suggestion with the decision taken, what was sent in short, the model,
 * the version of the prompt and the cost; never the suggestion itself. The Director and the Developer only; the API says
 * which case to whoever may read it.
 */
export function AiJournalCard({ title, description }: { title: string; description: string }) {
  const user = useCurrentUser();
  const allowed = canAccessTechnicalSettings(user);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(AI_JOURNAL_PAGE);
  const { data, error, refetch } = useApi(aiJournal, `/ai/journal?page=${page}&size=${size}`, { enabled: allowed });
  const refused = !allowed || (error instanceof ApiError && error.status === 403);
  const { exportFile } = useExport();
  // Every line kept, with the columns of the screen, written in the audit log (07/12/2026, question 178).
  const exportable = !refused && data !== undefined && data.total > 0;
  const summaryId = useId();
  const summary = data && !refused ? journalSummary(data) : [];
  return (
    <Carte
      title={title}
      description={description}
      padding="none"
      actionLabel={exportable ? 'Exporter le journal' : undefined}
      actionIcon="download"
      onAction={() => void exportFile('/ai/journal/export')}
    >
      {refused ? (
        <EtatListe kind="empty" title="Accès réservé" text="Le journal de l’IA est réservé au Directeur et au Développeur." />
      ) : !data ? (
        <EtatListe kind={error ? 'error' : 'loading'} onAction={() => void refetch()} />
      ) : data.total === 0 ? (
        <EtatListe
          kind="empty"
          title="Aucune suggestion pour le moment"
          text="Chaque suggestion de l’IA apparaîtra ici avec la décision prise, dès que l’assistant sera activé."
        />
      ) : (
        <>
          {summary.length > 0 && (
            <div className={css.summary}>
              <span id={summaryId}>30 derniers jours :</span>
              <ul aria-labelledby={summaryId} className={css.summaryList}>
                {summary.map((item) => (
                  <li key={item.label}>
                    <Badge {...item} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className={layout.stack}>
            <Tableau
              caption={title}
              hideCaption
              bordered={false}
              tight
              // One card per suggestion as soon as the card is narrow, and the page whole, without an inner scroll box:
              // nothing to scroll sideways on a phone (13/12/2026), as the other tables of the settings.
              narrowCards="wide"
              sticky={false}
              rows={data.items}
              rowId={(row) => row.id}
              columns={[
                // The day and the hour stay on one line (03/12/2026).
                { key: 'date', label: 'Date', width: '150px', value: (row) => formatDateTime(row.at).replace(' ', '\u00a0') },
                { key: 'fn', label: 'Fonction', value: (row) => AI_FEATURE_LABELS[row.feature] },
                { key: 'dossier', label: 'Dossier', width: '140px', value: (row) => row.caseReference ?? '—' },
                { key: 'user', label: 'Collaborateur', value: (row) => row.colleague ?? '—' },
                {
                  key: 'decision',
                  label: 'Décision',
                  render: (row) =>
                    row.outcome === 'SUGGESTED' ? (
                      <Badge label={AI_DECISION_LABELS[row.decision]} {...DECISIONS[row.decision]} />
                    ) : (
                      <Badge label={AI_OUTCOME_LABELS[row.outcome]} {...OUTCOMES[row.outcome]} />
                    ),
                },
                {
                  key: 'sent',
                  label: 'Entrée envoyée',
                  width: '320px',
                  value: (row) => ({ text: row.input, sub: `${row.model ?? 'Aucun modèle'} · ${row.promptVersion}` }),
                },
                { key: 'cost', label: 'Coût', align: 'right', value: (row) => formatMicroEuros(row.costMicro) },
              ]}
            />
            <Pagination
              label="Pages du journal de l’IA"
              unit="suggestions"
              total={data.total}
              page={page}
              size={size}
              onPage={setPage}
              onSize={(next) => {
                setSize(next);
                setPage(1);
              }}
            />
          </div>
        </>
      )}
    </Carte>
  );
}
