import { formatCents, type BillingType } from '@legarec/contracts';
import { ApiError } from '../../app/api';
import { FIRM_LABELS } from './SheetParts';
import { TYPES } from './templates';

const problemOf = (problem: unknown) => (problem instanceof ApiError ? (problem.body as { code?: string; missing?: string[] } | null) : null);
/** How each type is named in a sentence: « la facture … émise », « le devis … émis ». */
const NAMED: Record<BillingType, { the: string; none: string }> = {
  INVOICE: { the: 'La facture a changé', none: 'Aucune facture n’a été émise' },
  QUOTE: { the: 'Le devis a changé', none: 'Aucun devis n’a été émis' },
  CONTRACT: { the: 'Le contrat a changé', none: 'Aucun contrat n’a été émis' },
};
/** What a refusal of the API says, once nothing was numbered; null when it is not one of these. */
export function refusalOf(problem: unknown, type: BillingType = 'INVOICE'): string | null {
  const body = problemOf(problem);
  switch (body?.code) {
    case 'COMMISSION_BY_REMITTANCE':
      return 'La facture de commission est émise par le reversement : aucune facture n’a été créée.';
    case 'FIRM_INCOMPLETE':
      return `Identité du cabinet incomplète (${(body.missing ?? []).map((item) => FIRM_LABELS[item] ?? item).join(', ')}) : à saisir dans Paramètres › Cabinet. ${NAMED[type].none}.`;
    case 'CHANGED':
      return type === 'INVOICE'
        ? 'La facture a changé depuis l’affichage : rien n’a été fait. Vérifiez-la, puis recommencez.'
        : `${NAMED[type].the} depuis l’affichage, ou sa réponse est déjà notée : rien n’a été fait. Vérifiez-le, puis recommencez.`;
    case 'NOT_FOUND':
      return 'Ce brouillon ou ce client n’existe plus : rien n’a été fait.';
    case 'INVALID':
      return type === 'CONTRACT'
        ? 'Une condition du contrat est incomplète ou mal saisie (date d’effet, durée, préavis, taux, frais) : rien n’a été fait.'
        : 'Une valeur est incomplète ou mal saisie : rien n’a été fait.';
    default:
      return null;
  }
}
export const money = (value: number) => formatCents(value, { decimals: 'always' });
/** Day `days` after an ISO day, as an ISO day. */
export const daysAfter = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/** « brouillon de facture », « de devis », « de contrat ». */
export const draftOf = (type: BillingType) => `de ${TYPES[type].label.toLowerCase()}`;
