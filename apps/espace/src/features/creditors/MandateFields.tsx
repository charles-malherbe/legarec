import { centsMark, formatDate, MANDATE_INTEREST_LABELS, parseCents, PLAN_MONTHS, type MandateForm, type MandateVersion } from '@legarec/contracts';
import { Badge, Case, Champ, ChampNombre, Tableau } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { ScenarioField } from './ScenarioField';

/** Terms as they are typed. */
export interface MandateText {
  startsOn: string;
  endsOn: string;
  amicableRate: string;
  litigationRate: string;
  openingFee: string;
  planMonths: string;
  discountMax: string;
  litigationNeedsConsent: boolean;
  deferSmallRemittances: boolean;
  interestMode: MandateForm['interestMode'];
  contractRate: string;
  fixedIndemnity: boolean;
  reportingDay: string;
  scenario: MandateForm['scenario'];
  /** A scenario of the firm (13/12/2026); null for the one of the catalogue of `scenario`. */
  scenarioId: string | null;
}
export const EMPTY_MANDATE: MandateText = {
  startsOn: '',
  endsOn: '',
  amicableRate: '',
  litigationRate: '',
  openingFee: '',
  planMonths: '6',
  discountMax: '5',
  litigationNeedsConsent: true,
  deferSmallRemittances: false,
  interestMode: 'ECB_PLUS_TEN',
  contractRate: '',
  fixedIndemnity: true,
  reportingDay: '5',
  scenario: 'BUSINESS',
  scenarioId: null,
};
/** 750 → « 7,5 » */
export const percentOf = (bp: number) => (bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
/** Two decimals at most; anything else is refused by the schema. */
const basisPoints = (value: string) => {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/u.exec(value.trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : Number.NaN;
};
export const asMandate = (text: MandateText) => ({
  startsOn: text.startsOn,
  endsOn: text.endsOn || null,
  amicableRateBp: basisPoints(text.amicableRate),
  litigationRateBp: basisPoints(text.litigationRate),
  openingFeeCents: text.openingFee.trim() ? (parseCents(text.openingFee) ?? Number.NaN) : 0,
  planMonthsWithoutConsent: Number(text.planMonths),
  discountMaxBp: basisPoints(text.discountMax),
  litigationNeedsConsent: text.litigationNeedsConsent,
  deferSmallRemittances: text.deferSmallRemittances,
  interestMode: text.interestMode,
  contractRateBp: text.interestMode === 'CONTRACT' ? (text.contractRate.trim() ? basisPoints(text.contractRate) : null) : null,
  fixedIndemnity: text.fixedIndemnity,
  reportingDay: Number(text.reportingDay),
  scenario: text.scenario,
  scenarioId: text.scenarioId,
});
export const asText = (mandate: MandateForm): MandateText => ({
  startsOn: mandate.startsOn,
  endsOn: mandate.endsOn ?? '',
  amicableRate: percentOf(mandate.amicableRateBp),
  litigationRate: percentOf(mandate.litigationRateBp),
  // An amount, with the separator of the firm (14/12/2026): « 15.00 » or « 15,00 »; the rates keep their comma.
  openingFee: mandate.openingFeeCents ? (mandate.openingFeeCents / 100).toFixed(2).replace('.', centsMark()) : '',
  planMonths: String(mandate.planMonthsWithoutConsent),
  discountMax: percentOf(mandate.discountMaxBp),
  litigationNeedsConsent: mandate.litigationNeedsConsent,
  deferSmallRemittances: mandate.deferSmallRemittances,
  interestMode: mandate.interestMode,
  contractRate: mandate.contractRateBp === null ? '' : percentOf(mandate.contractRateBp),
  fixedIndemnity: mandate.fixedIndemnity,
  reportingDay: String(mandate.reportingDay),
  scenario: mandate.scenario,
  scenarioId: mandate.scenarioId ?? null,
});
const optionsOf = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

/** `former`: the mandate that an amendment changes. */
export function MandateFields({
  value,
  onChange,
  errors,
  former,
}: {
  value: MandateText;
  onChange: (value: MandateText) => void;
  errors: Record<string, string>;
  former?: MandateVersion;
}) {
  const set = (key: keyof MandateText) => (next: string | boolean) => onChange({ ...value, [key]: next });
  // A scenario of the firm hidden since stays offered to the mandate that followed it.
  const [kept] = useState(value.scenarioId);
  const was = (key: 'amicableRateBp' | 'litigationRateBp') => (former ? `Aujourd’hui : ${percentOf(former[key])} %` : undefined);
  const error = (key: string) => errors[`mandate.${key}`];
  return (
    <div className={layout.stack}>
      <div className={layout.form}>
        <Champ label="Date d’effet" type="date" required value={value.startsOn} error={error('startsOn')} onChange={set('startsOn')} />
        <Champ label="Fin" type="date" optional help="Vide : durée indéterminée" value={value.endsOn} error={error('endsOn')} onChange={set('endsOn')} />
      </div>
      <h3 className={layout.strong}>Rémunération</h3>
      <div className={layout.form}>
        <ChampNombre
          label="Honoraires amiable"
          required
          allowDecimal
          decimalScale={2}
          min={0}
          max={100}
          suffix="% HT"
          help={was('amicableRateBp') ?? 'Des sommes encaissées'}
          value={value.amicableRate}
          error={error('amicableRateBp')}
          onChange={set('amicableRate')}
        />
        <ChampNombre
          label="Honoraires judiciaire"
          required
          allowDecimal
          decimalScale={2}
          min={0}
          max={100}
          suffix="% HT"
          help={was('litigationRateBp')}
          value={value.litigationRate}
          error={error('litigationRateBp')}
          onChange={set('litigationRate')}
        />
        <ChampNombre
          label="Frais d’ouverture"
          optional
          kind="amount"
          min={0}
          suffix="€ HT"
          help="Par dossier"
          value={value.openingFee}
          error={error('openingFeeCents')}
          onChange={set('openingFee')}
        />
      </div>
      <h3 className={layout.strong}>Accords du créancier</h3>
      <div className={layout.form}>
        <Champ
          label="Échéancier sans accord"
          type="select"
          help="Au-delà : Responsable, puis créancier"
          value={value.planMonths}
          error={error('planMonthsWithoutConsent')}
          options={PLAN_MONTHS.map((months) => ({ value: String(months), label: `${months} mois` }))}
          onChange={set('planMonths')}
        />
        <ChampNombre
          label="Remise autorisée"
          allowDecimal
          decimalScale={2}
          min={0}
          max={100}
          suffix="%"
          help="Toujours soumise à validation"
          value={value.discountMax}
          error={error('discountMaxBp')}
          onChange={set('discountMax')}
        />
      </div>
      <Case
        label="Contentieux sur accord écrit"
        description="Le créancier valide avant tout engagement de frais."
        checked={value.litigationNeedsConsent}
        onToggle={set('litigationNeedsConsent')}
      />
      <Case
        label="Report des reversements sous 100 €"
        description="Seulement si la convention le prévoit ; sinon, reversé chaque mois."
        checked={value.deferSmallRemittances}
        onToggle={set('deferSmallRemittances')}
      />
      <h3 className={layout.strong}>Sommes réclamées au débiteur</h3>
      <div className={layout.form}>
        <Champ
          label="Intérêts de retard"
          type="select"
          value={value.interestMode}
          options={optionsOf(MANDATE_INTEREST_LABELS)}
          onChange={(next) => onChange({ ...value, interestMode: next as MandateText['interestMode'] })}
        />
        {value.interestMode === 'CONTRACT' && (
          <ChampNombre
            label="Taux du contrat"
            required
            allowDecimal
            decimalScale={2}
            min={0}
            max={100}
            suffix="%"
            help="Si le contrat prévoit un taux"
            value={value.contractRate}
            error={error('contractRateBp')}
            onChange={set('contractRate')}
          />
        )}
      </div>
      <Case
        label="Indemnité forfaitaire de 40 € par facture"
        description="Débiteurs professionnels seulement, jamais un particulier."
        checked={value.fixedIndemnity}
        onToggle={set('fixedIndemnity')}
      />
      <h3 className={layout.strong}>Suivi</h3>
      <div className={layout.form}>
        <ScenarioField value={{ scenario: value.scenario, scenarioId: value.scenarioId }} kept={kept} onChange={(next) => onChange({ ...value, ...next })} />
        <ChampNombre
          label="Rapport mensuel"
          min={1}
          max={28}
          prefix="Le"
          suffix="du mois"
          value={value.reportingDay}
          error={error('reportingDay')}
          onChange={set('reportingDay')}
        />
      </div>
    </div>
  );
}

const STATE = { CURRENT: ['En vigueur', 'success'], TO_COME: ['À venir', 'info'], ENDED: ['Clos', 'neutral'] } as const;

export function MandateVersions({ versions }: { versions: MandateVersion[] }) {
  return (
    <Tableau
      narrowCards
      caption="Versions du mandat"
      rows={versions}
      rowId={(row) => row.id}
      columns={[
        {
          key: 'period',
          label: 'Période',
          render: (row) => (row.endsOn ? `Du ${formatDate(row.startsOn)} au ${formatDate(row.endsOn)}` : `Depuis le ${formatDate(row.startsOn)}`),
        },
        { key: 'amicable', label: 'Amiable', render: (row) => `${percentOf(row.amicableRateBp)} %` },
        { key: 'litigation', label: 'Judiciaire', render: (row) => `${percentOf(row.litigationRateBp)} %` },
        { key: 'document', label: 'Document', render: (row) => (row.hasContract ? 'Convention signée (PDF)' : 'À déposer') },
        { key: 'state', label: 'État', render: (row) => <Badge label={STATE[row.state][0]} tone={STATE[row.state][1]} /> },
      ]}
    />
  );
}
