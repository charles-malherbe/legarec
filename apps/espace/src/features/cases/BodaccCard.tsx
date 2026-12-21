import {
  ANNOUNCEMENT_FAMILIES,
  BODACC_FACTORS,
  BODACC_LEVELS,
  BODACC_STATUS_TEXT,
  BODACC_THRESHOLDS,
  formatDate,
  INSOLVENCY_NATURES,
  type BodaccLevel,
  type CaseDetail,
  type DebtorBodacc,
} from '@legarec/contracts';
import { openExternal } from '@legarec/platform';
import { Badge, Bouton, Carte, Jauge, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import css from './BodaccCard.module.css';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';

/** The colour of each level: the risk of not recovering, from the lowest. */
export const BODACC_TONE: Record<BodaccLevel, 'success' | 'warning' | 'danger'> = { LOW: 'success', MEDIUM: 'warning', HIGH: 'danger', CRITICAL: 'danger' };

/** « 62/100 », its level, or why there is none: what the figures of the case and the list Débiteurs show. */
export function BodaccScore({ bodacc }: { bodacc: Pick<DebtorBodacc, 'status' | 'score' | 'level'> }) {
  if (bodacc.status !== 'SCORED' || bodacc.score === null || !bodacc.level)
    return <span className={layout.muted}>{BODACC_STATUS_TEXT[bodacc.status === 'SCORED' ? 'PENDING' : bodacc.status]}</span>;
  return (
    <span className={layout.inline}>
      <span>{bodacc.score}/100</span>
      <Badge label={BODACC_LEVELS[bodacc.level]} tone={BODACC_TONE[bodacc.level]} variant={bodacc.level === 'CRITICAL' ? 'solid' : 'soft'} />
    </span>
  );
}

const LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
/** The highest score of a level: one below the next level, 100 for the last. */
const next = (level: BodaccLevel) => {
  const after = LEVELS[LEVELS.indexOf(level) + 1];
  return after ? BODACC_THRESHOLDS[after] - 1 : 100;
};

const time = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const day = (iso: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date(iso));

/**
 * The BODACC of the debtor (17/12/2026): the score from 0 to 100 and its level, the detail of each factor with its points,
 * the announcements found, and « Actualiser » (asked to the worker; the answer comes within a minute or two). The score
 * says the risk of not recovering as the BODACC shows it; it informs, it decides nothing.
 */
export function BodaccCard({ data }: { data: Pick<CaseDetail, 'id' | 'bodacc'> }) {
  const { bodacc } = data;
  const change = useChange();
  const toast = useToast();
  const [asked, setAsked] = useState(false);
  const refresh = async () => {
    setAsked(true);
    try {
      await change(`/cases/${data.id}/bodacc-refresh`);
      toast({ message: 'Lecture du BODACC demandée : le score se met à jour dans une minute ou deux.' });
    } catch (error) {
      setAsked(false);
      const code = error instanceof ApiError ? String((error.body as { code?: unknown } | null)?.code ?? (error.status === 429 ? 'TOO_MANY' : '')) : '';
      const said: Record<string, string> = {
        BODACC_RECENT: 'Le BODACC vient d’être lu pour ce débiteur : réessayez dans quelques minutes.',
        TOO_MANY: 'Trop de lectures demandées : réessayez dans quelques minutes.',
        BODACC_OFF: 'La lecture du BODACC est désactivée dans Paramètres techniques.',
      };
      toast({ message: said[code] ?? 'La lecture du BODACC n’a pas pu être demandée. Réessayez.', tone: 'danger' });
    }
  };
  const scored = bodacc.status === 'SCORED';
  const counted = scored ? bodacc.factors.filter((row) => row.points > 0).sort((a, b) => b.points - a.points) : [];
  const quiet = scored ? bodacc.factors.filter((row) => row.points === 0) : [];
  return (
    <Carte
      title="Score de risque"
      description="Score BODACC et annonces légales de l’entreprise"
      {...(bodacc.canRefresh ? { actionLabel: 'Actualiser', actionLoading: asked, onAction: () => void refresh() } : {})}
    >
      <div className={css.stack}>
        {scored && bodacc.score !== null && bodacc.level ? (
          // The score on the scale of the four levels (20/12/2026, « améliorer visuel score BODACC »): where it stands, at a glance.
          <div className={css.head}>
            {/* The score as a chart (20/12/2026, « Mettre charts score BODACC »): the gauge of Recharts, in the colour of its level. */}
            <div className={css.figure}>
              <Jauge value={bodacc.score} size={132} tone={BODACC_TONE[bodacc.level]} label={`Jauge du score BODACC : ${bodacc.score} sur 100`}>
                <span className={css.gaugeText}>
                  <strong className={css.score} data-level={bodacc.level}>
                    {bodacc.score}
                    <span>/100</span>
                  </strong>
                  <Badge label={BODACC_LEVELS[bodacc.level]} tone={BODACC_TONE[bodacc.level]} variant={bodacc.level === 'CRITICAL' ? 'solid' : 'soft'} />
                </span>
              </Jauge>
            </div>
            <div className={css.scale} role="img" aria-label={`Score BODACC ${bodacc.score} sur 100, risque ${BODACC_LEVELS[bodacc.level].toLowerCase()}`}>
              {LEVELS.map((level) => (
                <span key={level} className={css.zone} data-level={level} data-on={level === bodacc.level || undefined} />
              ))}
              <span aria-hidden className={css.marker} style={{ insetInlineStart: `${bodacc.score}%` }} />
            </div>
            <div aria-hidden className={css.legend}>
              {LEVELS.map((level) => (
                <span key={level} data-on={level === bodacc.level || undefined}>
                  {BODACC_LEVELS[level]}
                  <small>
                    {BODACC_THRESHOLDS[level]}–{next(level)}
                  </small>
                </span>
              ))}
            </div>
          </div>
        ) : (
          <BodaccScore bodacc={bodacc} />
        )}
        <span className={layout.hint}>
          Risque de ne pas recouvrer la créance d’après le BODACC : 0 = aucun signe, 100 = risque maximal. Indicatif, aucune décision automatique.
          {bodacc.checkedAt && ` Lu le ${formatDate(day(bodacc.checkedAt))} à ${time.format(new Date(bodacc.checkedAt))}.`}
        </span>
      </div>
      {scored && (
        // Every factor once (20/12/2026): those that count first, each with its points on its maximum; the others folded.
        <section className={css.block} aria-label="Détail du score BODACC">
          <h3 className={css.subtitle}>Ce qui fait le score</h3>
          {counted.length > 0 ? (
            <ul className={css.factors}>
              {counted.map((row) => (
                <li key={row.factor}>
                  <span className={css.factorHead}>
                    <strong>{BODACC_FACTORS[row.factor].label}</strong>
                    <span className={css.points}>
                      {row.points} / {BODACC_FACTORS[row.factor].max}
                    </span>
                  </span>
                  <span className={css.bar} aria-hidden>
                    <span style={{ width: `${(row.points / BODACC_FACTORS[row.factor].max) * 100}%` }} />
                  </span>
                  <span className={layout.hint}>{row.finding}</span>
                </li>
              ))}
            </ul>
          ) : (
            <span className={layout.muted}>Aucun signe de risque publié.</span>
          )}
          {quiet.length > 0 && (
            <details className={css.quiet}>
              <summary>
                {quiet.length} facteur{quiet.length > 1 ? 's' : ''} sans point
              </summary>
              <ul className={css.factors}>
                {quiet.map((row) => (
                  <li key={row.factor}>
                    <span className={css.factorHead}>
                      <span>{BODACC_FACTORS[row.factor].label}</span>
                      <span className={css.points}>0 / {BODACC_FACTORS[row.factor].max}</span>
                    </span>
                    <span className={layout.hint}>{row.finding}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
      {scored && bodacc.announcements.length === 0 && <span className={layout.muted}>Aucune annonce publiée au BODACC pour ce SIREN.</span>}
      {scored && bodacc.announcements.length > 0 && (
        // The announcements as a timeline, the latest first (20/12/2026).
        <section className={css.block} aria-label={`Annonces publiées (${bodacc.announcementCount})`}>
          <h3 className={css.subtitle}>Annonces publiées ({bodacc.announcementCount})</h3>
          <ol className={css.timeline}>
            {bodacc.announcements.map((row) => (
              <li key={row.id}>
                <span className={css.date}>{formatDate(row.publishedOn)}</span>
                <strong>
                  {ANNOUNCEMENT_FAMILIES[row.family]}
                  {row.kind === 'CORRECTION' ? ' (rectificatif)' : row.kind === 'CANCELLATION' ? ' (annulation)' : ''}
                </strong>
                <span className={layout.hint}>
                  {[
                    row.nature && row.nature !== 'OTHER' ? INSOLVENCY_NATURES[row.nature] : row.summary,
                    row.court,
                    row.administrator ? `Mandataire : ${row.administrator}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <Bouton
                  variant="link"
                  size="sm"
                  iconRight="external"
                  label="Voir l’avis"
                  ariaLabel={`Voir l’avis du ${formatDate(row.publishedOn)} au BODACC`}
                  onPress={() => openExternal(row.url)}
                />
              </li>
            ))}
          </ol>
        </section>
      )}
    </Carte>
  );
}
