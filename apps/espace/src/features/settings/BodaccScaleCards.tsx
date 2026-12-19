import {
  BODACC_FACTORS,
  BODACC_LEVELS,
  BODACC_REFRESH_MINUTES,
  BODACC_SCALE,
  bodaccBand,
  bodaccFactor,
  bodaccLevel,
  cappedScore,
  levelOf,
  type BodaccFactor,
} from '@legarec/contracts';
import { Badge, Carte, Champ, Jauge, Tableau, TicketMontants, type LigneTicket } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { Link } from 'react-router';
import { BODACC_TONE } from '../cases/BodaccCard';
import css from './BodaccScaleCards.module.css';

const FACTORS = bodaccFactor.options;
/** The last finding of each factor: no sign, 0 point. */
const NOTHING = Object.fromEntries(FACTORS.map((factor) => [factor, String(BODACC_SCALE[factor].rules.length - 1)])) as Record<BodaccFactor, string>;
const plural = (points: number) => `${points} point${points > 1 ? 's' : ''}`;

/** What the score looks like for the findings chosen: nothing is read, sent nor saved. */
function Simulation() {
  const [chosen, setChosen] = useState(NOTHING);
  const rules = FACTORS.map((factor) => ({ factor, rule: BODACC_SCALE[factor].rules[Number(chosen[factor])]! }));
  const sum = rules.reduce((total, { rule }) => total + rule.points, 0);
  const score = cappedScore(rules.map(({ rule }) => rule.points));
  const level = levelOf(score);
  const lines: LigneTicket[] = rules.map(({ factor, rule }, index) => ({
    label: BODACC_FACTORS[factor].label,
    value: String(rule.points),
    ...(index > 0 ? { sign: '+' as const } : {}),
  }));
  return (
    <Carte
      title="Simuler un score"
      description="Choisissez un constat par facteur pour voir le calcul. Rien n’est lu au BODACC, ni enregistré."
      {...(sum > 0 ? { actionLabel: 'Tout remettre à zéro', onAction: () => setChosen(NOTHING) } : {})}
    >
      <div className={css.simulation}>
        <div className={css.fields}>
          {FACTORS.map((factor) => (
            <Champ
              key={factor}
              type="select"
              label={BODACC_FACTORS[factor].label}
              value={chosen[factor]}
              options={BODACC_SCALE[factor].rules.map((rule, index) => ({ value: String(index), label: `${rule.when} · ${plural(rule.points)}` }))}
              onChange={(value) => setChosen((current) => ({ ...current, [factor]: value }))}
            />
          ))}
        </div>
        <div className={css.result}>
          <div role="status">
            <Jauge value={score} label={`Score simulé : ${score} sur 100, risque ${BODACC_LEVELS[level].toLowerCase()}`} tone={BODACC_TONE[level]} size={72}>
              <span className={layout.inline}>
                <strong className={css.score}>{score}/100</strong>
                <Badge label={BODACC_LEVELS[level]} tone={BODACC_TONE[level]} variant={level === 'CRITICAL' ? 'solid' : 'soft'} />
              </span>
            </Jauge>
          </div>
          <TicketMontants
            caption="Calcul du score simulé"
            hideCaption
            lines={[
              ...lines,
              { label: 'Somme des points', value: String(sum), sign: '=', total: true },
              ...(sum > 100 ? [{ label: 'Score, plafonné à 100', value: '100', sign: '=' as const, total: true }] : []),
            ]}
          />
        </div>
      </div>
    </Carte>
  );
}

/**
 * Paramètres techniques › BODACC (19/12/2026): how the score is made, under its switch. The levels, the whole scale and a
 * simulation, all drawn from the rules the score itself follows (`BODACC_SCALE`); nothing here can be changed.
 */
export function BodaccScaleCards() {
  const most = FACTORS.reduce((sum, factor) => sum + BODACC_FACTORS[factor].max, 0);
  return (
    <>
      <Carte
        title="Score BODACC : le calcul"
        description="Le risque de ne pas recouvrer la créance, d’après les annonces du BODACC : 0, aucun signe ; 100, le plus élevé."
      >
        <ol className={css.steps}>
          <li>Les annonces de l’entreprise sont lues avec son SIREN. Une annonce annulée ne compte pas.</li>
          <li>Chacun des {FACTORS.length} facteurs retient un seul constat et ajoute ses points, jusqu’à son maximum.</li>
          <li>Les points s’additionnent ({most} au plus) et le score s’arrête à 100.</li>
          <li>Le score donne le niveau affiché sur la fiche et dans la liste des débiteurs.</li>
        </ol>
        {/* The four bands on one scale, each as wide as it counts; the same figures are written in each. */}
        <ul className={css.bands} aria-label="Niveaux du score">
          {bodaccLevel.options.map((level) => {
            const [from, to] = bodaccBand(level);
            return (
              <li key={level} data-tone={BODACC_TONE[level]} data-solid={level === 'CRITICAL' || undefined}>
                <strong>{BODACC_LEVELS[level]}</strong>
                <span>
                  {from} à {to}
                </span>
              </li>
            );
          })}
        </ul>
        <p className={layout.hint}>
          Règles fixes, sans IA. Le score informe : il ne déclenche aucune décision. Seule une procédure collective publiée suspend les relances, quel que soit
          le score.
        </p>
      </Carte>
      <Carte title="Barème" description="Ce que chaque facteur regarde, et les points de chaque constat." padding="none">
        <Tableau
          caption="Barème du score BODACC"
          hideCaption
          tight
          bordered={false}
          narrowCards
          sticky={false}
          rows={FACTORS.map((factor) => ({ id: factor, factor }))}
          rowId={(row) => row.id}
          rowLabel={(row) => BODACC_FACTORS[row.factor].label}
          columns={[
            {
              key: 'factor',
              label: 'Facteur',
              value: (row) => ({ text: BODACC_FACTORS[row.factor].label, sub: BODACC_SCALE[row.factor].reads, strong: true }),
            },
            {
              key: 'rules',
              label: 'Constats et points',
              render: (row) => (
                <dl className={css.rules}>
                  {BODACC_SCALE[row.factor].rules.map((rule) => (
                    <div key={rule.when}>
                      <dt>{rule.when}</dt>
                      <dd data-zero={rule.points === 0 || undefined}>{rule.points}</dd>
                    </div>
                  ))}
                </dl>
              ),
            },
            { key: 'max', label: 'Maximum', align: 'right', value: (row) => ({ text: String(BODACC_FACTORS[row.factor].max), strong: true }) },
          ]}
        />
      </Carte>
      <Simulation />
      <Carte title="Lecture et limites">
        <dl className={layout.stacked}>
          <div>
            <dt>Quand le score est mis à jour</dt>
            <dd>
              À l’ouverture d’un dossier, chaque semaine tant qu’un dossier est en cours, et sur « Actualiser », une fois toutes les {BODACC_REFRESH_MINUTES}{' '}
              minutes au plus par débiteur.
            </dd>
          </div>
          <div>
            <dt>Sans score</dt>
            <dd>Les particuliers, les entrepreneurs individuels, une entreprise sans SIREN ou pas encore lue.</dd>
          </div>
          <div>
            <dt>Qui le voit</dt>
            <dd>L’équipe, sur la fiche et dans la liste des débiteurs. Le créancier ne le voit pas.</dd>
          </div>
          <div>
            <dt>À ne pas confondre</dt>
            <dd>
              Le score de risque d’un dossier suit ses propres règles : promesses non tenues, retard et montant. Voir{' '}
              <Link to="/aide/statuts-dossier#score-bodacc" className={layout.link}>
                l’aide sur le score BODACC
              </Link>
              .
            </dd>
          </div>
        </dl>
      </Carte>
    </>
  );
}
