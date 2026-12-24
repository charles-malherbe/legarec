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
  type BodaccLevel,
} from '@legarec/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { Select } from '../../ui/forms';
import { Badge, Button, Card, css, Fact, Txt } from '../../ui/kit';
import { Meter } from '../../ui/Meter';
import type { Tone } from '../../ui/theme';
import { BlockView } from '../help/Blocks';
import { Pairs } from './Guides';

const TONES: Record<BodaccLevel, Tone> = { LOW: 'success', MEDIUM: 'warning', HIGH: 'danger', CRITICAL: 'danger' };
const FACTORS = bodaccFactor.options;
/** The last finding of each factor: no sign, 0 point. */
const NOTHING = Object.fromEntries(FACTORS.map((factor) => [factor, String(BODACC_SCALE[factor].rules.length - 1)])) as Record<BodaccFactor, string>;
const plural = (points: number) => `${points} point${points > 1 ? 's' : ''}`;
const MOST = FACTORS.reduce((sum, factor) => sum + BODACC_FACTORS[factor].max, 0);

/** How the score is made (19/12/2026), from the rules that the score itself follows; nothing here can be changed. */
export function BodaccScale() {
  return (
    <>
      <Card title="Score BODACC : le calcul">
        <Txt kind="small">Le risque de ne pas recouvrer la créance, d’après les annonces du BODACC : 0, aucun signe ; 100, le plus élevé.</Txt>
        <BlockView
          block={{
            kind: 'steps',
            items: [
              'Les annonces de l’entreprise sont lues avec son SIREN. Une annonce annulée ne compte pas.',
              `Chacun des ${FACTORS.length} facteurs retient un seul constat et ajoute ses points, jusqu’à son maximum.`,
              `Les points s’additionnent (${MOST} au plus) et le score s’arrête à 100.`,
              'Le score donne le niveau affiché sur la fiche et dans la liste des débiteurs.',
            ],
          }}
        />
        {bodaccLevel.options.map((level) => {
          const [from, to] = bodaccBand(level);
          return (
            <View key={level} accessible style={css.wrap}>
              <Badge label={BODACC_LEVELS[level]} tone={TONES[level]} />
              <Txt>{`${from} à ${to}`}</Txt>
            </View>
          );
        })}
        <Txt kind="small">
          Règles fixes, sans IA. Le score informe : il ne déclenche aucune décision. Seule une procédure collective publiée suspend les relances, quel que soit
          le score.
        </Txt>
      </Card>
      <Card title="Barème">
        <Txt kind="small">Ce que chaque facteur regarde, et les points de chaque constat.</Txt>
        {FACTORS.map((factor) => (
          <View key={factor} style={{ gap: 4 }}>
            <Txt kind="strong">{`${BODACC_FACTORS[factor].label} (${BODACC_FACTORS[factor].max} au plus)`}</Txt>
            <Txt kind="small">{BODACC_SCALE[factor].reads}</Txt>
            {BODACC_SCALE[factor].rules.map((rule) => (
              <Fact key={rule.when} label={rule.when} value={String(rule.points)} />
            ))}
          </View>
        ))}
      </Card>
      <Simulation />
      <Card title="Lecture et limites">
        <Pairs
          items={[
            [
              'Quand le score est mis à jour',
              `À l’ouverture d’un dossier, chaque semaine tant qu’un dossier est en cours, et sur « Actualiser », une fois toutes les ${BODACC_REFRESH_MINUTES} minutes au plus par débiteur.`,
            ],
            ['Sans score', 'Les particuliers, les entrepreneurs individuels, une entreprise sans SIREN ou pas encore lue.'],
            ['Qui le voit', 'L’équipe, sur la fiche et dans la liste des débiteurs. Le créancier ne le voit pas.'],
            [
              'À ne pas confondre',
              'Le score de risque d’un dossier suit ses propres règles : promesses non tenues, retard et montant. Voir [l’aide sur le score BODACC](/aide/statuts-dossier#score-bodacc).',
            ],
          ]}
        />
      </Card>
    </>
  );
}

/** What the score looks like for the findings chosen: nothing is read, sent nor saved. */
function Simulation() {
  const [chosen, setChosen] = useState(NOTHING);
  const points = FACTORS.map((factor) => BODACC_SCALE[factor].rules[Number(chosen[factor])]!.points);
  const sum = points.reduce((total, value) => total + value, 0);
  const score = cappedScore(points);
  const level = levelOf(score);
  return (
    <Card title="Simuler un score">
      <Txt kind="small">Choisissez un constat par facteur pour voir le calcul. Rien n’est lu au BODACC, ni enregistré.</Txt>
      {FACTORS.map((factor) => (
        <Select
          key={factor}
          label={BODACC_FACTORS[factor].label}
          value={chosen[factor]}
          options={BODACC_SCALE[factor].rules.map((rule, index) => ({ value: String(index), label: `${rule.when} · ${plural(rule.points)}` }))}
          onChange={(value) => setChosen((current) => ({ ...current, [factor]: value }))}
        />
      ))}
      <Meter label="Score simulé" value={`${score}/100 · ${BODACC_LEVELS[level]}`} percent={score} tone={TONES[level]} />
      {FACTORS.map((factor, index) => (
        <Fact key={factor} label={BODACC_FACTORS[factor].label} value={`${index > 0 ? '+ ' : ''}${points[index]}`} />
      ))}
      <Fact strong label="Somme des points" value={String(sum)} />
      {sum > 100 && <Fact strong label="Score, plafonné à 100" value="100" />}
      {sum > 0 && <Button look="link" icon="refresh" label="Tout remettre à zéro" onPress={() => setChosen(NOTHING)} />}
    </Card>
  );
}
