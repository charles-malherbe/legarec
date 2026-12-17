import { z } from 'zod';
import { formatDate } from './format';
import { ID_MAX } from './limits';

/**
 * Watch of the BODACC (improvement 1, 07/12/2026): the notices of collective procedures published at the BODACC that name
 * a debtor of an open case. While one is not lifted for a case, nothing asks the debtor for a payment on it.
 */

/** The kind of a notice (« typeavis »): a notice, its correction, its cancellation. */
export const insolvencyKind = z.enum(['ANNOUNCEMENT', 'CORRECTION', 'CANCELLATION']);
export type InsolvencyKind = z.infer<typeof insolvencyKind>;
/** The family of the judgment (« jugement.famille »). */
export const insolvencyFamily = z.enum(['OPENING', 'RULING', 'CLOSURE', 'EXTRACT', 'FILING', 'APPEAL', 'OTHER']);
export type InsolvencyFamily = z.infer<typeof insolvencyFamily>;
/** The nature of the judgment (« jugement.nature »), read from its words; any other one is OTHER. */
export const insolvencyNature = z.enum([
  'OPENING_SAFEGUARD',
  'OPENING_RECOVERY',
  'OPENING_LIQUIDATION',
  'EXTENSION',
  'CONVERSION_RECOVERY',
  'CONVERSION_LIQUIDATION',
  'RESOLUTION_RECOVERY',
  'RESOLUTION_LIQUIDATION',
  'PLAN_SAFEGUARD',
  'PLAN_RECOVERY',
  'PLAN_TRANSFER',
  'PLAN_CHANGE',
  'END_OF_PROCEDURE',
  'CLOSURE_NO_ASSETS',
  'CLOSURE_PAID',
  'CLAIMS_FILED',
  'DISTRIBUTION_FILED',
  'PERSONAL_BANKRUPTCY',
  'MANAGEMENT_BAN',
  'APPEAL_REVERSAL',
  'OTHER',
]);
export type InsolvencyNature = z.infer<typeof insolvencyNature>;

/** What each nature says on the case, then « le » and the day of the judgment: « Redressement judiciaire ouvert le 02/12/2026 ». */
export const INSOLVENCY_NATURES: Record<InsolvencyNature, string> = {
  OPENING_SAFEGUARD: 'Procédure de sauvegarde ouverte',
  OPENING_RECOVERY: 'Redressement judiciaire ouvert',
  OPENING_LIQUIDATION: 'Liquidation judiciaire ouverte',
  EXTENSION: 'Procédure collective étendue',
  CONVERSION_RECOVERY: 'Sauvegarde convertie en redressement judiciaire',
  CONVERSION_LIQUIDATION: 'Procédure convertie en liquidation judiciaire',
  RESOLUTION_RECOVERY: 'Plan résolu et redressement judiciaire ouvert',
  RESOLUTION_LIQUIDATION: 'Plan résolu et liquidation judiciaire ouverte',
  PLAN_SAFEGUARD: 'Plan de sauvegarde arrêté',
  PLAN_RECOVERY: 'Plan de redressement arrêté',
  PLAN_TRANSFER: 'Plan de cession arrêté',
  PLAN_CHANGE: 'Plan modifié',
  END_OF_PROCEDURE: 'Fin de la procédure prononcée',
  CLOSURE_NO_ASSETS: 'Clôture pour insuffisance d’actif prononcée',
  CLOSURE_PAID: 'Clôture pour extinction du passif prononcée',
  CLAIMS_FILED: 'État des créances déposé',
  DISTRIBUTION_FILED: 'Projet de répartition déposé',
  PERSONAL_BANKRUPTCY: 'Faillite personnelle prononcée',
  MANAGEMENT_BAN: 'Interdiction de gérer prononcée',
  APPEAL_REVERSAL: 'Décision infirmée en appel',
  OTHER: 'Jugement publié',
};

/**
 * The judgments that open a procedure for the debtor: the creditor then declares their claim within two months of the
 * publication at the BODACC (art. R. 622-24 du Code de commerce, also for the receivership and the liquidation).
 */
const OPENINGS: ReadonlySet<InsolvencyNature> = new Set([
  'OPENING_SAFEGUARD',
  'OPENING_RECOVERY',
  'OPENING_LIQUIDATION',
  'EXTENSION',
  'RESOLUTION_RECOVERY',
  'RESOLUTION_LIQUIDATION',
]);

/** `2027-02-28`: the same day `months` later, or the last day of that month when it has none (art. 641 du CPC). */
export function addMonths(day: string, months: number): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const total = year * 12 + month - 1 + months;
  const [toYear, toMonth] = [Math.floor(total / 12), total % 12];
  const last = new Date(Date.UTC(toYear, toMonth + 1, 0)).getUTCDate();
  return `${String(toYear).padStart(4, '0')}-${String(toMonth + 1).padStart(2, '0')}-${String(Math.min(date, last)).padStart(2, '0')}`;
}

/** The day the claim is declared before: two months after the publication of an opening; null for any other notice. */
export function claimDeadline(notice: { kind: InsolvencyKind; nature: InsolvencyNature; publishedOn: string }): string | null {
  return notice.kind === 'ANNOUNCEMENT' && OPENINGS.has(notice.nature) ? addMonths(notice.publishedOn, 2) : null;
}

/**
 * What the case says of the day the claim is declared before (`claimDeadline`), as it is `today` in Paris: still to do
 * until that day included, then over. Null without an opening.
 */
export function claimDeadlineText(deadline: string | null, today: string): string | null {
  if (!deadline) return null;
  return deadline < today
    ? `le délai de déclaration de la créance a expiré le ${formatDate(deadline)}`
    : `déclarer la créance avant le ${formatDate(deadline)}`;
}

/** « Redressement judiciaire ouvert le 02/12/2026 », and whether the notice corrects or cancels another one. */
export function insolvencyHeadline(notice: { kind: InsolvencyKind; nature: InsolvencyNature; judgedOn: string | null }): string {
  const said = `${INSOLVENCY_NATURES[notice.nature]}${notice.judgedOn ? ` le ${formatDate(notice.judgedOn)}` : ''}`;
  if (notice.kind === 'CORRECTION') return `Rectificatif : ${said}`;
  return notice.kind === 'CANCELLATION' ? `Annulation de l’avis « ${said} »` : said;
}

/** The line of the history of a case told of a notice: « … le 02/12/2026 (BODACC du 04/12/2026) ». */
export const insolvencyDetail = (notice: { kind: InsolvencyKind; nature: InsolvencyNature; judgedOn: string | null; publishedOn: string }) =>
  `${insolvencyHeadline(notice)} (BODACC du ${formatDate(notice.publishedOn)})`;

/** The procedure of the debtor on the case: the latest notice not lifted for it, and how many there are. */
export const caseInsolvency = z.object({
  /** What « Lever la suspension » confirms: the latest notice and how many are not lifted. */
  notice: z.string(),
  count: z.number().int(),
  kind: insolvencyKind,
  family: insolvencyFamily,
  nature: insolvencyNature,
  judgedOn: z.iso.date().nullable(),
  publishedOn: z.iso.date(),
  court: z.string().nullable(),
  /** The mandataire judiciaire or the liquidator the latest opening names, when it names one (17/12/2026). */
  administrator: z.string().nullable(),
  /** The page of the notice at the BODACC. */
  url: z.string(),
  /** Two months after the publication of an opening not lifted (`claimDeadline`), the latest one; null without one. */
  claimDeadline: z.iso.date().nullable(),
  /** The manager, or the Director on a case of their own: « Lever la suspension ». */
  canLift: z.boolean(),
});
export type CaseInsolvency = z.infer<typeof caseInsolvency>;

/** « Lever la suspension »: the latest notice and how many, as the case showed them, and why (kept on the case). */
export const insolvencyLiftBody = z.object({
  notice: z.string().min(1).max(ID_MAX),
  count: z.number().int().min(1).max(1000),
  reason: z
    .string()
    .trim()
    .min(10)
    .max(500)
    .regex(/^[^\p{Cc}]*$/u),
});
