import type { BankProposal, MatchReason } from '@legarec/contracts';

/** What `app.bank_candidates` says of a case for a credit. */
export interface Candidate {
  transaction_id: string;
  case_id: string;
  reference: string;
  debtor: string;
  creditor: string;
  by_reference: boolean;
  by_transfer: boolean;
  by_installment: boolean;
  name_similarity: number | null;
  by_iban: boolean;
  can_act: boolean;
}

/** Below it, the debtor's name is only a coincidence. */
const NAME_FLOOR = 0.45;
const WEIGHTS: Record<MatchReason, number> = { REFERENCE: 50, TRANSFER: 30, IBAN: 25, INSTALLMENT: 15, NAME: 20 };
/** Proposals shown for a credit: the most likely first. */
export const PROPOSALS_MAX = 3;

/**
 * A case proposed for a credit, with its reasons and a score out of 100 (Comptabilité › Banque, 17/12/2026). Only a
 * proposal: a colleague associates. The reference typed by the debtor weighs most, then a transfer « À rapprocher » of the
 * same amount, an IBAN already seen on the case, an installment of that amount, a name close to the debtor's.
 */
export function proposalOf(candidate: Candidate): BankProposal {
  const similarity = candidate.name_similarity ?? 0;
  const reasons: MatchReason[] = [];
  if (candidate.by_reference) reasons.push('REFERENCE');
  if (candidate.by_transfer) reasons.push('TRANSFER');
  if (candidate.by_installment) reasons.push('INSTALLMENT');
  if (candidate.by_iban) reasons.push('IBAN');
  if (similarity >= NAME_FLOOR) reasons.push('NAME');
  const score = reasons.reduce((sum, reason) => sum + (reason === 'NAME' ? Math.round(WEIGHTS.NAME * similarity) : WEIGHTS[reason]), 0);
  return {
    caseId: candidate.case_id,
    reference: candidate.reference,
    debtor: candidate.debtor,
    creditor: candidate.creditor,
    score: Math.min(100, score),
    reasons,
    mode: candidate.by_transfer ? 'RECONCILE' : 'RECORD',
    canAct: candidate.can_act,
  };
}

/** The proposals of each credit, the best first, ties by reference. */
export function proposalsByTransaction(candidates: readonly Candidate[]): Map<string, BankProposal[]> {
  const grouped = new Map<string, BankProposal[]>();
  for (const candidate of candidates) {
    const proposal = proposalOf(candidate);
    if (proposal.reasons.length === 0) continue;
    grouped.set(candidate.transaction_id, [...(grouped.get(candidate.transaction_id) ?? []), proposal]);
  }
  for (const [id, list] of grouped)
    grouped.set(id, list.sort((left, right) => right.score - left.score || left.reference.localeCompare(right.reference)).slice(0, PROPOSALS_MAX));
  return grouped;
}
