import { formatCents, type CaseDetail } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';

/** « Élevé » beyond this many days late, with more than `AMOUNT_HIGH` left (question 102). */
const LATE_HIGH = 90;
/** 10 000 €, in cents. */
const AMOUNT_HIGH = 1_000_000;
/** « Moyen » beyond this many days late. */
const LATE_MEDIUM = 60;

/** What the score of a case is made of, read with the case. */
export interface RiskFacts {
  /** A company whose legal form is known, never a sole trader nor an individual (questions 62 and 80). */
  scored: boolean;
  /** The promises of payment of the case whose day has passed without the promised amount (`brokenPromises`). */
  broken: number;
  daysLate: number;
  /** What is left of the principal, in cents. */
  amount: number;
  /** A collective procedure of the debtor published at the BODACC and not lifted for the case (question 350). */
  insolvent: boolean;
}

const sentence = (parts: string[]) => {
  const text = parts.join(', ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

/**
 * The score of risk of a case (questions 11, 102 and 350, proposition 6 of 07/12/2026): plain rules, read in the order of
 * their weight, each level with the facts that gave it, never a decision. « Élevé »: a collective procedure published at
 * the BODACC, two promises not kept, or more than 90 days late with more than 10 000 € left. « Moyen »: one promise not
 * kept, or more than 60 days late. Otherwise « Faible ». Null for whoever is not scored.
 */
export function riskOf(facts: RiskFacts): CaseDetail['risk'] {
  if (!facts.scored) return null;
  const promises = facts.broken === 1 ? 'une promesse non tenue' : `${facts.broken} promesses non tenues`;
  const late = `retard de ${facts.daysLate} jours`;
  const high = [
    facts.insolvent ? 'procédure collective publiée au BODACC' : null,
    facts.broken >= 2 ? promises : null,
    facts.daysLate > LATE_HIGH && facts.amount > AMOUNT_HIGH ? `${late} et ${formatCents(facts.amount, { decimals: 'never' })} dus` : null,
  ].filter((part) => part !== null);
  if (high.length > 0) return { level: 'HIGH', label: 'Élevé', reason: sentence(high) };
  const medium = [facts.broken === 1 ? promises : null, facts.daysLate > LATE_MEDIUM ? late : null].filter((part) => part !== null);
  if (medium.length > 0) return { level: 'MEDIUM', label: 'Moyen', reason: sentence(medium) };
  return { level: 'LOW', label: 'Faible', reason: sentence([facts.daysLate > 0 ? late : 'aucun retard', 'aucune promesse non tenue']) };
}

/**
 * The promises of payment of a case that were not kept, as Équipe counts them: the day promised has passed in Paris
 * (`today`), and the case received less than the promised amount from the day of the call to that day, cheques returned
 * unpaid apart. A sheet emptied by « Annuler » is no promise any more. Read with the rights of whoever reads the case.
 */
export async function brokenPromises(tx: Transaction, caseId: string, today: string): Promise<number> {
  const [row] = await tx.$queryRaw<{ broken: number }[]>`
    SELECT count(*)::int AS broken FROM calls l
    WHERE l.case_id = ${caseId}::uuid AND l.outcome = 'PROMISE_TO_PAY' AND l.promise_cents IS NOT NULL AND l.promise_on IS NOT NULL
      AND l.promise_on < ${today}::date
      AND (SELECT coalesce(sum(p.amount_cents), 0) FROM payments p WHERE p.case_id = l.case_id AND p.status <> 'BOUNCED'
        AND p.received_on >= (l.qualified_at AT TIME ZONE 'Europe/Paris')::date AND p.received_on <= l.promise_on) < l.promise_cents`;
  return row?.broken ?? 0;
}
