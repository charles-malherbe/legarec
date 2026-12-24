import { companyName, formatCents, LITIGATION_STAGES, type LitigationCase } from '@legarec/contracts';
import { debtorName } from '../../lib/cases';

export const OUTCOMES = { SETTLED: 'Recouvré', LOST: 'Irrécouvrable' } as const;
export const CONSENT: Record<LitigationCase['consent'], string> = { WAITING: 'Attendu', RECEIVED: 'Reçu', NOT_NEEDED: 'Non exigé par le mandat' };
export const stageLabel = (stage: number) => LITIGATION_STAGES[stage]?.label ?? '';
export const nameOf = (item: LitigationCase) => debtorName({ name: item.debtor, identifier: item.identifier });
/** The stage that may follow: none while the creditor has not agreed, and closing is an action of its own. */
export function nextStage(item: LitigationCase) {
  const next = LITIGATION_STAGES[item.stage + 1];
  return item.consent === 'WAITING' || !next || next.code === 'CLOSED' ? null : next;
}
/** Nothing left to pay: recovered. Anything left: lost. The API compares it again. */
export const outcomeOf = (item: LitigationCase) => (item.balance === 0 ? 'SETTLED' : 'LOST');
export const summaryOf = (item: LitigationCase) => [
  { k: 'Débiteur', v: `${nameOf(item)} · ${item.identifier}` },
  { k: 'Créancier', v: companyName(item.creditor) },
  { k: 'Montant', v: formatCents(item.amount) },
];
/** Why the procedure stays as it is, in the words of the screen. */
export const REFUSALS: Record<string, string> = {
  PAYMENT_PENDING: 'un paiement attend d’être encaissé ou rapproché, la procédure se clôt ensuite',
  CONSENT_AWAITED: 'l’accord écrit du créancier est attendu',
  LITIGATION_CLOSED: 'la procédure est déjà close',
  CHANGED: 'la fiche a changé entre-temps, vérifiez-la avant de recommencer',
};
