import {
  ANNOUNCEMENT_FAMILIES,
  BODACC_FACTORS,
  BODACC_LEVELS,
  BODACC_STATUS_TEXT,
  formatDate,
  INSOLVENCY_NATURES,
  type BodaccLevel,
  type CaseDetail,
  type DebtorBodacc,
} from '@legarec/contracts';
import { openExternal } from '@legarec/platform';
import { Badge, Bouton, Carte, Jauge, ListeBarres, Tableau, useToast } from '@legarec/ui';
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
  return (
    <Carte
      title="BODACC"
      description="Annonces légales de l’entreprise et score BODACC"
      {...(bodacc.canRefresh ? { actionLabel: 'Actualiser', actionLoading: asked, onAction: () => void refresh() } : {})}
    >
      <div className={layout.text}>
        {scored && bodacc.score !== null && bodacc.level ? (
          // The score as a gauge from 0 to 100, in the colour of its level (17/12/2026); its figure written beside it.
          <Jauge
            value={bodacc.score}
            label={`Score BODACC ${bodacc.score} sur 100, risque ${BODACC_LEVELS[bodacc.level].toLowerCase()}`}
            tone={BODACC_TONE[bodacc.level]}
            size={72}
          >
            <BodaccScore bodacc={bodacc} />
          </Jauge>
        ) : (
          <BodaccScore bodacc={bodacc} />
        )}
        <span className={layout.hint}>
          Risque de ne pas recouvrer la créance d’après le BODACC : 0 = aucun signe, 100 = risque maximal. Indicatif, aucune décision automatique.
        </span>
        {bodacc.checkedAt && (
          <span className={layout.hint}>
            Lu le {formatDate(day(bodacc.checkedAt))} à {time.format(new Date(bodacc.checkedAt))}
          </span>
        )}
      </div>
      {scored && bodacc.factors.some((row) => row.points > 0) && (
        // What makes the score, as bars (17/12/2026): the factors that count, the heaviest first; the detail stays in the table.
        <ListeBarres
          label="Points du score BODACC par facteur"
          data={bodacc.factors
            .filter((row) => row.points > 0)
            .sort((a, b) => b.points - a.points)
            .map((row) => ({ name: BODACC_FACTORS[row.factor].label, value: row.points }))}
          valueFormatter={(value) => `${value} pts`}
        />
      )}
      {scored && (
        <div className={css.table}>
          <Tableau
            caption="Détail du score BODACC"
            tight="fit"
            sticky={false}
            bordered={false}
            rows={bodacc.factors}
            rowId={(row) => row.factor}
            rowLabel={(row) => BODACC_FACTORS[row.factor].label}
            columns={[
              { key: 'factor', label: 'Facteur', value: (row) => ({ text: BODACC_FACTORS[row.factor].label, sub: row.finding }) },
              { key: 'points', label: 'Points', align: 'right', value: (row) => `${row.points} / ${BODACC_FACTORS[row.factor].max}` },
            ]}
          />
        </div>
      )}
      {scored && bodacc.announcements.length === 0 && <span className={layout.muted}>Aucune annonce publiée au BODACC pour ce SIREN.</span>}
      {scored && bodacc.announcements.length > 0 && (
        <div className={css.table}>
          <Tableau
            caption={`Annonces publiées (${bodacc.announcementCount})`}
            tight="fit"
            narrowCards
            sticky={false}
            bordered={false}
            rows={bodacc.announcements}
            rowId={(row) => row.id}
            rowLabel={(row) => `${ANNOUNCEMENT_FAMILIES[row.family]} du ${formatDate(row.publishedOn)}`}
            columns={[
              { key: 'date', label: 'Publication', value: (row) => formatDate(row.publishedOn) },
              {
                key: 'family',
                label: 'Annonce',
                value: (row) => ({
                  text: `${ANNOUNCEMENT_FAMILIES[row.family]}${row.kind === 'CORRECTION' ? ' (rectificatif)' : row.kind === 'CANCELLATION' ? ' (annulation)' : ''}`,
                  sub: [
                    row.nature && row.nature !== 'OTHER' ? INSOLVENCY_NATURES[row.nature] : row.summary,
                    row.court,
                    row.administrator ? `Mandataire : ${row.administrator}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                }),
              },
              {
                key: 'link',
                label: 'Avis',
                render: (row) => (
                  <Bouton
                    variant="link"
                    size="sm"
                    iconRight="external"
                    label="Voir l’avis"
                    ariaLabel={`Voir l’avis du ${formatDate(row.publishedOn)} au BODACC`}
                    onPress={() => openExternal(row.url)}
                  />
                ),
              },
            ]}
          />
        </div>
      )}
    </Carte>
  );
}
