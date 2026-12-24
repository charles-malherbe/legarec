import { centsMark, parseCents, type MandateForm } from '@legarec/contracts';

/** The terms of a mandate as they are typed (MandateFields.tsx of the web portal). */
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
export const basisPoints = (value: string) => {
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
