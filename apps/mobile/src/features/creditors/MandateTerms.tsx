import { formatCents, formatDate, MANDATE_INTEREST_LABELS, reminderScenarios, SCENARIO_LABELS, type MandateVersion } from '@legarec/contracts';
import { View } from 'react-native';
import { useApi } from '../../lib/data';
import { Badge, Card, css, Fact, Notice, Row, Txt } from '../../ui/kit';
import { percentOf } from './mandate';

/** The scenario a mandate follows: one of the firm, else the one of the catalogue its code names. */
function useScenarioName({ scenario, scenarioId }: Pick<MandateVersion, 'scenario' | 'scenarioId'>): string {
  const { data } = useApi(reminderScenarios, '/reminder-scenarios');
  const found = data?.items.find((item) => (scenarioId ? item.id === scenarioId : item.builtIn && item.audience === scenario));
  return found?.name ?? (scenarioId ? 'Scénario du cabinet' : SCENARIO_LABELS[scenario]);
}
/** The terms by theme, in the order of the form. */
export function MandateTerms({ mandate }: { mandate: MandateVersion }) {
  const scenario = useScenarioName(mandate);
  return (
    <View style={{ gap: 8 }}>
      <Fact strong label="Honoraires amiable" value={`${percentOf(mandate.amicableRateBp)} % HT du recouvré`} />
      <Fact strong label="Honoraires judiciaire" value={`${percentOf(mandate.litigationRateBp)} % HT`} />
      <Fact
        label="Frais d’ouverture"
        value={mandate.openingFeeCents ? `${formatCents(mandate.openingFeeCents, { decimals: 'always' })} HT par dossier` : 'Aucun'}
      />
      <Fact label="Échéancier sans accord" value={`≤ ${mandate.planMonthsWithoutConsent} mois`} />
      <Fact label="Remise autorisée" value={`≤ ${percentOf(mandate.discountMaxBp)} %`} />
      <Fact label="Passage en contentieux" value={mandate.litigationNeedsConsent ? 'Sur accord écrit' : 'Sans accord écrit'} />
      <Fact label="Report des reversements sous 100 €" value={mandate.deferSmallRemittances ? 'Prévu par la convention' : 'Non : reversé chaque mois'} />
      <Fact label="Intérêts de retard" value={MANDATE_INTEREST_LABELS[mandate.interestMode]} />
      {mandate.interestMode === 'CONTRACT' && mandate.contractRateBp !== null && (
        <Fact label="Taux du contrat" value={`${percentOf(mandate.contractRateBp)} %`} />
      )}
      <Fact label="Indemnité forfaitaire" value={mandate.fixedIndemnity ? '40 € / facture (professionnels)' : 'Non réclamée'} />
      <Fact label="Scénario de relance" value={scenario} />
      <Fact label="Reporting" value={`Mensuel, le ${mandate.reportingDay}`} />
    </View>
  );
}
const periodOf = (mandate: MandateVersion) =>
  mandate.endsOn ? `Du ${formatDate(mandate.startsOn)} au ${formatDate(mandate.endsOn)}` : `Depuis le ${formatDate(mandate.startsOn)} · durée indéterminée`;

export function MandateCard({ mandate, nextOn }: { mandate: MandateVersion | null; nextOn: string | null }) {
  return (
    <Card title="Convention de mandat" action={mandate && <Badge label="En vigueur" tone="success" />}>
      {mandate ? (
        <>
          <Txt kind="small">{periodOf(mandate)}</Txt>
          {nextOn && (
            <Notice
              tone="info"
              text={`Un avenant prend effet le ${formatDate(nextOn)} : les dossiers ouverts à partir de cette date suivent ses conditions ; les dossiers en cours gardent les leurs.`}
            />
          )}
          <MandateTerms mandate={mandate} />
        </>
      ) : (
        <Txt color="text-2">Aucun mandat en vigueur.{nextOn && ` Le prochain prend effet le ${formatDate(nextOn)} : aucun dossier ne s’ouvre avant.`}</Txt>
      )}
    </Card>
  );
}

const STATE = { CURRENT: ['En vigueur', 'success'], TO_COME: ['À venir', 'info'], ENDED: ['Clos', 'neutral'] } as const;
export function MandateVersions({ versions }: { versions: MandateVersion[] }) {
  return (
    <View>
      <Txt kind="strong">Versions du mandat</Txt>
      {versions.map((item, index) => (
        <Row key={item.id} last={index === versions.length - 1}>
          <View style={css.grow}>
            <Txt>{periodOf(item)}</Txt>
            <Txt kind="small">
              Amiable {percentOf(item.amicableRateBp)} % · judiciaire {percentOf(item.litigationRateBp)} % · convention{' '}
              {item.hasContract ? 'signée' : 'à déposer'}
            </Txt>
          </View>
          <Badge label={STATE[item.state][0]} tone={STATE[item.state][1]} />
        </Row>
      ))}
    </View>
  );
}
