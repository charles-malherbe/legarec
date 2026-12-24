import { MANDATE_INTEREST_LABELS, PLAN_MONTHS, type MandateVersion } from '@legarec/contracts';
import { useState } from 'react';
import { DateField, Select, Toggle } from '../../ui/forms';
import { Field, Txt } from '../../ui/kit';
import { percentOf, type MandateText } from './mandate';
import { ScenarioField } from './ScenarioField';

type Texts = 'amicableRate' | 'litigationRate' | 'openingFee' | 'discountMax' | 'contractRate' | 'reportingDay';
/** `former`: the mandate that an amendment changes. */
export function MandateFields(props: {
  value: MandateText;
  onChange: (value: MandateText) => void;
  errors: Record<string, string | undefined>;
  former?: MandateVersion;
}) {
  const { value, onChange, errors, former } = props;
  // A scenario of the firm hidden since stays offered to the mandate that followed it.
  const [kept] = useState(value.scenarioId);
  const set = (some: Partial<MandateText>) => onChange({ ...value, ...some });
  const error = (key: string) => errors[`mandate.${key}`];
  const number = (key: Texts, label: string, field: string, help?: string) => (
    <Field label={label} help={help} keyboardType="decimal-pad" value={value[key]} error={error(field)} onChangeText={(text) => set({ [key]: text })} />
  );
  return (
    <>
      <DateField label="Date d’effet" value={value.startsOn} error={error('startsOn')} onChange={(startsOn) => set({ startsOn })} />
      <Toggle label="Durée indéterminée" value={!value.endsOn} onChange={(open) => set({ endsOn: open ? '' : value.startsOn })} />
      {!!value.endsOn && <DateField label="Fin" value={value.endsOn} error={error('endsOn')} onChange={(endsOn) => set({ endsOn })} />}
      <Txt kind="heading">Rémunération</Txt>
      {number(
        'amicableRate',
        'Honoraires amiable (% HT)',
        'amicableRateBp',
        former ? `Aujourd’hui : ${percentOf(former.amicableRateBp)} %` : 'Des sommes encaissées',
      )}
      {number('litigationRate', 'Honoraires judiciaire (% HT)', 'litigationRateBp', former && `Aujourd’hui : ${percentOf(former.litigationRateBp)} %`)}
      {number('openingFee', 'Frais d’ouverture (€ HT, facultatif)', 'openingFeeCents', 'Par dossier')}
      <Txt kind="heading">Accords du créancier</Txt>
      <Select
        label="Échéancier sans accord"
        help="Au-delà : Responsable, puis créancier"
        value={value.planMonths}
        error={error('planMonthsWithoutConsent')}
        options={PLAN_MONTHS.map((months) => ({ value: String(months), label: `${months} mois` }))}
        onChange={(planMonths) => set({ planMonths })}
      />
      {number('discountMax', 'Remise autorisée (%)', 'discountMaxBp', 'Toujours soumise à validation')}
      <Toggle
        label="Contentieux sur accord écrit"
        description="Le créancier valide avant tout engagement de frais."
        value={value.litigationNeedsConsent}
        onChange={(litigationNeedsConsent) => set({ litigationNeedsConsent })}
      />
      <Toggle
        label="Report des reversements sous 100 €"
        description="Seulement si la convention le prévoit ; sinon, reversé chaque mois."
        value={value.deferSmallRemittances}
        onChange={(deferSmallRemittances) => set({ deferSmallRemittances })}
      />
      <Txt kind="heading">Sommes réclamées au débiteur</Txt>
      <Select
        label="Intérêts de retard"
        value={value.interestMode}
        options={(Object.keys(MANDATE_INTEREST_LABELS) as MandateText['interestMode'][]).map((mode) => ({ value: mode, label: MANDATE_INTEREST_LABELS[mode] }))}
        onChange={(interestMode) => set({ interestMode })}
      />
      {value.interestMode === 'CONTRACT' && number('contractRate', 'Taux du contrat (%)', 'contractRateBp', 'Si le contrat prévoit un taux')}
      <Toggle
        label="Indemnité forfaitaire de 40 € par facture"
        description="Débiteurs professionnels seulement, jamais un particulier."
        value={value.fixedIndemnity}
        onChange={(fixedIndemnity) => set({ fixedIndemnity })}
      />
      <Txt kind="heading">Suivi</Txt>
      <ScenarioField value={value} kept={kept} onChange={set} />
      {number('reportingDay', 'Jour du rapport mensuel (1 à 28)', 'reportingDay')}
    </>
  );
}
