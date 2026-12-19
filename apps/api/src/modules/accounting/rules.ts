import type { BankRule, InvoiceProposal, ProposalReason } from '@legarec/contracts';

/**
 * The pointing of a credit of the dedicated account on the invoices still owed (request of the user, 18/12/2026,
 * DECISIONS.md). A pure function: `app.bank_rule_inputs` gives the invoices a credit may concern, this decides. In order:
 *   1. INVOICE_NUMBER: the number or the reference of an invoice named in the text (case, spaces and dashes ignored), the
 *      amount equal to what is left of it → automatic;
 *   2. KNOWN_PAYER: the exact amount, the payer recognised (an IBAN learned, or a name very close) → automatic;
 *   3. several invoices of one debtor, a partial payment or a small gap (fees, rounding) → proposed;
 *   4. otherwise, not identified.
 * Never automatic while more than one invoice remains a candidate: an invoice settled wrongly costs more than a credit to
 * check. « Automatic » is still only a decision: the worker applies it where a transfer « À rapprocher » waits (`announced`).
 */
export interface RuleInvoice {
  invoiceId: string;
  caseId: string;
  creditorId: string;
  debtorId: string;
  caseReference: string;
  number: string;
  reference: string;
  dueOn: string;
  /** What is left of its principal, in cents: what « Facture réglée » looks at. */
  left: number;
  debtor: string;
  creditor: string;
  /** The reference of its case (LGR-AAAA-NNNNN) is in the text. */
  byCaseReference: boolean;
  /** The IBAN of the payer was learned for its debtor, or already paid one of its cases. */
  byIban: boolean;
  /** pg_trgm similarity of the payer's name and the debtor's; null without a name. */
  nameSimilarity: number | null;
  /** A transfer « À rapprocher » of the amount of the credit waits on its case. */
  announced: boolean;
  /** « Rejeter » was chosen for this credit and this case. */
  rejected: boolean;
  canAct: boolean;
}
export interface RuleCredit {
  id: string;
  /** Cents, positive. */
  amount: number;
  text: string;
  counterparty: string;
}
export type RuleDecision =
  | {
      kind: 'AUTO';
      rule: Extract<BankRule, 'INVOICE_NUMBER' | 'KNOWN_PAYER'>;
      caseId: string;
      invoiceIds: [string];
      announced: boolean;
      /** The same, as the page shows it: a sure proposal while the application cannot apply it. */
      proposal: InvoiceProposal;
    }
  | { kind: 'PROPOSED'; proposals: InvoiceProposal[] }
  | { kind: 'UNIDENTIFIED' };

/** A name « very close » to the debtor's: enough, with the exact amount, to recognise the payer. */
export const NAME_CLOSE = 0.75;
/** Below it, a name is only a coincidence (as `matching.ts`); above, it may bring a proposal, never an automatic pointing. */
export const NAME_FLOOR = 0.45;
/** Proposals kept for a credit: the most likely first. */
export const RULE_PROPOSALS_MAX = 5;
/** Invoices of one case tried together for a payment of several (2^10 sums at most). */
const SUBSET_MAX = 10;

/** Only letters and digits, in capitals: « fa-2026 001 » → « FA2026001 ». */
export const normalized = (value: string): string => value.normalize('NFKD').replace(/[^0-9A-Za-z]/gu, '').toUpperCase();

/**
 * Whether `name` (a number or a reference of invoice) is written in `text`, whatever the case, the spaces, dashes, dots,
 * slashes or underscores between its characters, and never inside a longer word or number: « FA-1234 » is in « Facture fa
 * 1234 », not in « FA12345 ». Names shorter than three characters are never looked for.
 */
export function namedIn(text: string, name: string): boolean {
  const plain = normalized(name);
  if (plain.length < 3) return false;
  const chars = [...plain].map((char) => char.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'));
  const pattern = new RegExp(`(?<![0-9A-Za-z])${chars.join('[\\s._/\\\\-]*')}(?![0-9A-Za-z])`, 'iu');
  return pattern.test(text.normalize('NFKD'));
}

const named = (credit: RuleCredit, invoice: RuleInvoice) => namedIn(credit.text, invoice.number) || namedIn(credit.text, invoice.reference);
const recognised = (invoice: RuleInvoice) => invoice.byIban || (invoice.nameSimilarity ?? 0) >= NAME_CLOSE;
const byAge = (left: RuleInvoice, right: RuleInvoice) => left.dueOn.localeCompare(right.dueOn) || left.number.localeCompare(right.number);

/** Invoices of one case whose left sums to `amount` exactly: the oldest first (as the allocation pays), else any of them. */
function coveringSubset(invoices: readonly RuleInvoice[], amount: number): RuleInvoice[] | null {
  const sorted = [...invoices].sort(byAge).slice(0, SUBSET_MAX);
  let sum = 0;
  for (let count = 0; count < sorted.length; count += 1) {
    sum += sorted[count]!.left;
    if (sum === amount && count >= 1) return sorted.slice(0, count + 1);
    if (sum > amount) break;
  }
  let best: RuleInvoice[] | null = null;
  for (let mask = 1; mask < 1 << sorted.length; mask += 1) {
    const picked = sorted.filter((_, index) => (mask >> index) & 1);
    if (picked.length < 2) continue;
    if (picked.reduce((total, item) => total + item.left, 0) !== amount) continue;
    // The fewest invoices, then the oldest.
    if (!best || picked.length < best.length) best = picked;
  }
  return best;
}

const REASON_ORDER: Record<ProposalReason, number> = { EXACT: 0, SEVERAL_INVOICES: 1, GAP: 2, PARTIAL: 3 };
const RULE_ORDER: Record<BankRule, number> = { INVOICE_NUMBER: 0, CASE_REFERENCE: 1, KNOWN_PAYER: 2, PROPOSAL: 3, MANUAL: 4 };

function proposalOf(
  credit: RuleCredit,
  invoices: readonly RuleInvoice[],
  rule: BankRule,
  reason: ProposalReason,
  sure: boolean,
): InvoiceProposal {
  const first = invoices[0]!;
  const left = invoices.reduce((total, item) => total + item.left, 0);
  return {
    caseId: first.caseId,
    caseReference: first.caseReference,
    debtor: first.debtor,
    creditor: first.creditor,
    invoices: [...invoices].sort(byAge).map((item) => ({ id: item.invoiceId, number: item.number, reference: item.reference, dueOn: item.dueOn, left: item.left })),
    rule,
    reason,
    gap: credit.amount - left,
    sure,
    mode: first.announced ? 'RECONCILE' : 'RECORD',
    canAct: first.canAct,
  };
}

/**
 * What the rules say of one credit, from the invoices it may concern. `tolerance`: the largest gap (cents) still proposed
 * as « petit écart » (Paramètres techniques › Banque).
 */
export function decide(credit: RuleCredit, candidates: readonly RuleInvoice[], tolerance: number): RuleDecision {
  if (credit.amount <= 0) return { kind: 'UNIDENTIFIED' };
  const open = candidates.filter((invoice) => !invoice.rejected && invoice.left > 0);
  const namedOnes = open.filter((invoice) => named(credit, invoice));
  const exact = (invoice: RuleInvoice) => invoice.left === credit.amount;

  // Every invoice that one of the two sure rules would point: automatic only when there is exactly one.
  const byNumber = namedOnes.filter(exact);
  const byPayer = open.filter((invoice) => recognised(invoice) && exact(invoice));
  const sure = new Map<string, { invoice: RuleInvoice; rule: 'INVOICE_NUMBER' | 'KNOWN_PAYER' }>();
  for (const invoice of byPayer) sure.set(invoice.invoiceId, { invoice, rule: 'KNOWN_PAYER' });
  for (const invoice of byNumber) sure.set(invoice.invoiceId, { invoice, rule: 'INVOICE_NUMBER' });
  // A number names several invoices (of two creditors, say): still several candidates.
  const namedElsewhere = namedOnes.length > byNumber.length && byNumber.length > 0;
  if (sure.size === 1 && !namedElsewhere) {
    const [{ invoice, rule }] = [...sure.values()] as [{ invoice: RuleInvoice; rule: 'INVOICE_NUMBER' | 'KNOWN_PAYER' }];
    return {
      kind: 'AUTO',
      rule,
      caseId: invoice.caseId,
      invoiceIds: [invoice.invoiceId],
      announced: invoice.announced,
      proposal: proposalOf(credit, [invoice], rule, 'EXACT', true),
    };
  }

  const proposals: InvoiceProposal[] = [];
  // Several sure candidates: each proposed, none pointed.
  for (const { invoice, rule } of sure.values()) proposals.push(proposalOf(credit, [invoice], rule, 'EXACT', false));

  // The invoices of a debtor the credit points to (named, by its case reference, or by the payer), case by case.
  const concerned = open.filter((invoice) => named(credit, invoice) || invoice.byCaseReference || recognised(invoice) || (invoice.nameSimilarity ?? 0) >= NAME_FLOOR);
  const byCase = new Map<string, RuleInvoice[]>();
  for (const invoice of concerned) byCase.set(invoice.caseId, [...(byCase.get(invoice.caseId) ?? []), invoice]);
  for (const invoices of byCase.values()) {
    const any = invoices[0]!;
    const caseRule: BankRule = invoices.some((item) => named(credit, item))
      ? 'INVOICE_NUMBER'
      : any.byCaseReference
        ? 'CASE_REFERENCE'
        : invoices.some(recognised)
          ? 'KNOWN_PAYER'
          : 'PROPOSAL';
    // The whole case: every invoice of the case open, not only those the text named.
    const all = open.filter((item) => item.caseId === any.caseId);
    const several = coveringSubset(all, credit.amount);
    if (several) proposals.push(proposalOf(credit, several, caseRule, 'SEVERAL_INVOICES', false));
    const focus = invoices.filter((item) => named(credit, item));
    // A partial payment goes to the oldest invoice (legal allocation): proposed on it, or on an invoice the text names.
    const oldest = [...all].sort(byAge)[0]!;
    for (const invoice of (focus.length ? focus : all).sort(byAge)) {
      if (sure.has(invoice.invoiceId)) continue;
      const gap = credit.amount - invoice.left;
      if (gap === 0) proposals.push(proposalOf(credit, [invoice], caseRule, 'EXACT', false));
      else if (Math.abs(gap) <= tolerance) proposals.push(proposalOf(credit, [invoice], caseRule, 'GAP', false));
      else if (gap < 0 && (focus.length > 0 || invoice === oldest)) proposals.push(proposalOf(credit, [invoice], caseRule, 'PARTIAL', false));
    }
  }

  const unique = new Map<string, InvoiceProposal>();
  for (const proposal of proposals) {
    const key = `${proposal.caseId}:${proposal.invoices.map((item) => item.id).join(',')}`;
    const kept = unique.get(key);
    if (!kept || RULE_ORDER[proposal.rule] < RULE_ORDER[kept.rule]) unique.set(key, proposal);
  }
  const sorted = [...unique.values()].sort(
    (left, right) =>
      REASON_ORDER[left.reason] - REASON_ORDER[right.reason] ||
      RULE_ORDER[left.rule] - RULE_ORDER[right.rule] ||
      Math.abs(left.gap) - Math.abs(right.gap) ||
      left.caseReference.localeCompare(right.caseReference),
  );
  if (!sorted.length) return { kind: 'UNIDENTIFIED' };
  return { kind: 'PROPOSED', proposals: sorted.slice(0, RULE_PROPOSALS_MAX) };
}

/** The rows of `app.bank_rule_inputs`, grouped by credit, as `decide` takes them. */
export interface RuleInputRow {
  transaction_id: string;
  amount_cents: bigint | number;
  remittance_text: string;
  counterparty: string;
  invoice_id: string;
  case_id: string;
  creditor_id: string;
  debtor_id: string;
  case_reference: string;
  invoice_number: string;
  invoice_reference: string;
  due_on: Date | string;
  left_cents: bigint | number;
  debtor: string;
  creditor: string;
  by_case_reference: boolean;
  by_iban: boolean;
  name_similarity: number | null;
  announced: boolean;
  rejected: boolean;
  can_act: boolean;
}
const dayOfRow = (value: Date | string) => (typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10));

export function groupInputs(rows: readonly RuleInputRow[]): Map<string, { credit: RuleCredit; invoices: RuleInvoice[] }> {
  const grouped = new Map<string, { credit: RuleCredit; invoices: RuleInvoice[] }>();
  for (const row of rows) {
    const entry = grouped.get(row.transaction_id) ?? {
      credit: { id: row.transaction_id, amount: Number(row.amount_cents), text: row.remittance_text, counterparty: row.counterparty },
      invoices: [],
    };
    entry.invoices.push({
      invoiceId: row.invoice_id,
      caseId: row.case_id,
      creditorId: row.creditor_id,
      debtorId: row.debtor_id,
      caseReference: row.case_reference,
      number: row.invoice_number,
      reference: row.invoice_reference,
      dueOn: dayOfRow(row.due_on),
      left: Number(row.left_cents),
      debtor: row.debtor,
      creditor: row.creditor,
      byCaseReference: row.by_case_reference,
      byIban: row.by_iban,
      nameSimilarity: row.name_similarity === null ? null : Number(row.name_similarity),
      announced: row.announced,
      rejected: row.rejected,
      canAct: row.can_act,
    });
    grouped.set(row.transaction_id, entry);
  }
  return grouped;
}
