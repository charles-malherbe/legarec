import { formatCents, formatDate, MANDATE_INTEREST_LABELS, reminderScenarios, SCENARIO_LABELS, type MandateVersion } from '@legarec/contracts';
import { Alerte, Carte, Chiffre } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useApi } from '../../app/data';
import { percentOf } from './MandateFields';
import css from './MandateTerms.module.css';

type Fact = readonly [label: string, value: string];
/** No line break inside « ≤ 6 mois » nor « 5 % ». */
const NBSP = '\u00a0';

/** The name of the scenario a mandate follows (13/12/2026): one of the firm, else the one of the catalogue its code names. */
function useScenarioName({ scenario, scenarioId }: Pick<MandateVersion, 'scenario' | 'scenarioId'>): string {
  const { data, isPending } = useApi(reminderScenarios, '/reminder-scenarios');
  const found = data?.items.find((item) => (scenarioId ? item.id === scenarioId : item.builtIn && item.audience === scenario));
  if (found) return found.name;
  if (!scenarioId) return SCENARIO_LABELS[scenario];
  return isPending ? 'Chargement…' : 'Scénario du cabinet';
}

/**
 * The terms of a mandate by theme, as the form « 3. Mandat » asks for them (13/12/2026): the commissions first, as key
 * figures, then the agreements of the creditor (its thresholds), what is claimed from the debtor, and the follow-up.
 * The tab « Convention et contacts » of a creditor and its form show the same.
 */
export function MandateTerms({ mandate }: { mandate: MandateVersion }) {
  const scenario = useScenarioName(mandate);
  const rates: { label: string; value: string; note?: string }[] = [
    { label: 'Honoraires amiable', value: `${percentOf(mandate.amicableRateBp)} %`, note: 'HT du recouvré' },
    { label: 'Honoraires judiciaire', value: `${percentOf(mandate.litigationRateBp)} %`, note: 'HT' },
    mandate.openingFeeCents
      ? { label: 'Frais d’ouverture', value: formatCents(mandate.openingFeeCents, { decimals: 'always' }), note: 'HT par dossier' }
      : { label: 'Frais d’ouverture', value: 'Aucun' },
  ];
  const contract: Fact[] =
    mandate.interestMode === 'CONTRACT' && mandate.contractRateBp !== null ? [['Taux du contrat', `${percentOf(mandate.contractRateBp)}${NBSP}%`]] : [];
  const groups: [title: string, facts: Fact[]][] = [
    [
      'Accords du créancier',
      [
        ['Échéancier sans accord', `≤${NBSP}${mandate.planMonthsWithoutConsent}${NBSP}mois`],
        ['Remise autorisée', `≤${NBSP}${percentOf(mandate.discountMaxBp)}${NBSP}%`],
        ['Passage en contentieux', mandate.litigationNeedsConsent ? 'Sur accord écrit' : 'Sans accord écrit'],
        ['Report des reversements sous 100 €', mandate.deferSmallRemittances ? 'Prévu par la convention' : 'Non : reversé chaque mois'],
      ],
    ],
    [
      'Sommes réclamées au débiteur',
      [
        ['Intérêts de retard', MANDATE_INTEREST_LABELS[mandate.interestMode]],
        ...contract,
        ['Indemnité forfaitaire', mandate.fixedIndemnity ? '40 € / facture (professionnels)' : 'Non réclamée'],
      ],
    ],
    [
      'Suivi',
      [
        ['Scénario de relance', scenario],
        ['Reporting', `Mensuel, le ${mandate.reportingDay}`],
      ],
    ],
  ];
  return (
    <div className={css.terms}>
      <div className={css.group}>
        <h3 className={css.heading}>Rémunération</h3>
        <dl className={css.rates}>
          {rates.map((rate) => (
            <div key={rate.label}>
              <dt>{rate.label}</dt>
              <dd>
                <span className={css.rate}>
                  <Chiffre value={rate.value} />
                </span>{' '}
                {rate.note && <span className={css.note}>{rate.note}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className={css.groups}>
        {groups.map(([title, facts]) => (
          <div key={title} className={css.group}>
            <h3 className={css.heading}>{title}</h3>
            <dl className={css.facts}>
              {facts.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Its dates, under the title of the card: « Depuis le 12/03/2024 · durée indéterminée », or « Du … au … ». */
const periodOf = (mandate: MandateVersion) =>
  mandate.endsOn ? `Du ${formatDate(mandate.startsOn)} au ${formatDate(mandate.endsOn)}` : `Depuis le ${formatDate(mandate.startsOn)} · durée indéterminée`;

/**
 * « Convention de mandat » of the tab « Convention et contacts » (13/12/2026): the mandate in force, its dates, and an
 * amendment to come, which only applies to the cases opened from its day. No button: « Modifier » stays at the top of the
 * page (06/12/2026).
 */
export function MandateCard({ mandate, nextOn }: { mandate: MandateVersion | null; nextOn: string | null }) {
  if (!mandate)
    return (
      <Carte title="Convention de mandat">
        <p className={layout.muted}>
          Aucun mandat en vigueur.
          {nextOn && ` Le prochain prend effet le ${formatDate(nextOn)} : aucun dossier ne s’ouvre avant.`}
        </p>
      </Carte>
    );
  return (
    <Carte title="Convention de mandat" badge="En vigueur" badgeTone="success" description={periodOf(mandate)}>
      <div className={layout.stack}>
        {nextOn && (
          <Alerte
            tone="info"
            compact
            text={`Un avenant prend effet le ${formatDate(nextOn)} : les dossiers ouverts à partir de cette date suivent ses conditions ; les dossiers en cours gardent les leurs.`}
          />
        )}
        <MandateTerms mandate={mandate} />
      </div>
    </Carte>
  );
}
