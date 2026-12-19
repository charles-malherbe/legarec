import { describe, expect, it } from 'vitest';
import { decide, groupInputs, namedIn, normalized, type RuleCredit, type RuleInvoice } from './rules';

let next = 0;
const invoice = (patch: Partial<RuleInvoice> = {}): RuleInvoice => {
  next += 1;
  return {
    invoiceId: `inv-${next}`,
    caseId: 'case-a',
    creditorId: 'cr-1',
    debtorId: 'deb-a',
    caseReference: 'LGR-2026-00012',
    number: `FA-2026-${String(100 + next)}`,
    reference: `LGR-ABCD${String(next).padStart(4, '2')}`,
    dueOn: `2026-10-${String(10 + (next % 18)).padStart(2, '0')}`,
    left: 120_000,
    debtor: 'Boulangerie Martin',
    creditor: 'Fournil SA',
    byCaseReference: false,
    byIban: false,
    nameSimilarity: null,
    announced: false,
    rejected: false,
    canAct: true,
    ...patch,
  };
};
const credit = (patch: Partial<RuleCredit> = {}): RuleCredit => ({ id: 'tx-1', amount: 120_000, text: '', counterparty: '', ...patch });
const TOLERANCE = 500;

describe('normalized and namedIn', () => {
  it('ignore case, spaces, dashes and dots', () => {
    expect(normalized('fa-2026 / 001.')).toBe('FA2026001');
    expect(namedIn('Règlement facture fa 2026 001 merci', 'FA-2026-001')).toBe(true);
    expect(namedIn('REGLT FA2026-001', 'FA-2026-001')).toBe(true);
    expect(namedIn('vir. f.a.2026.001', 'FA-2026-001')).toBe(true);
  });

  it('never find a number inside a longer one, nor a name too short', () => {
    expect(namedIn('Facture FA-2026-0012', 'FA-2026-001')).toBe(false);
    expect(namedIn('Facture 12345', '1234')).toBe(false);
    expect(namedIn('Facture 1234 et 5678', '1234')).toBe(true);
    expect(namedIn('Facture 12', '12')).toBe(false);
  });

  it('read the Legarec reference of an invoice, never mistaken for a case reference', () => {
    expect(namedIn('Paiement lgr 7kq2 mz9p', 'LGR-7KQ2MZ9P')).toBe(true);
    expect(namedIn('Paiement LGR-2026-00012', 'LGR-7KQ2MZ9P')).toBe(false);
  });
});

describe('rule 1: the number of the invoice in the text', () => {
  it('points automatically one invoice named, for exactly what is left of it', () => {
    const one = invoice({ number: 'FA-2026-118', left: 124_050 });
    const decision = decide(credit({ amount: 124_050, text: 'VIR SEPA FACT FA 2026 118' }), [one, invoice({ left: 124_050 })], TOLERANCE);
    expect(decision).toMatchObject({ kind: 'AUTO', rule: 'INVOICE_NUMBER', caseId: 'case-a', invoiceIds: [one.invoiceId] });
  });

  it('only proposes when the amount is not what is left: partial, or a small gap', () => {
    const one = invoice({ number: 'FA-2026-119', left: 100_000 });
    const partial = decide(credit({ amount: 40_000, text: 'FA-2026-119 acompte' }), [one], TOLERANCE);
    expect(partial).toMatchObject({ kind: 'PROPOSED', proposals: [{ reason: 'PARTIAL', rule: 'INVOICE_NUMBER', gap: -60_000 }] });
    const fees = decide(credit({ amount: 99_650, text: 'FA-2026-119' }), [one], TOLERANCE);
    expect(fees).toMatchObject({ kind: 'PROPOSED', proposals: [{ reason: 'GAP', gap: -350, sure: false }] });
  });

  it('never points when one number names two invoices (two creditors)', () => {
    const first = invoice({ number: 'F-1001', left: 50_000, caseId: 'case-a' });
    const second = invoice({ number: 'F-1001', left: 50_000, caseId: 'case-b', caseReference: 'LGR-2026-00013', creditorId: 'cr-2' });
    const decision = decide(credit({ amount: 50_000, text: 'Facture F-1001' }), [first, second], TOLERANCE);
    expect(decision.kind).toBe('PROPOSED');
    if (decision.kind === 'PROPOSED') {
      expect(decision.proposals.map((item) => item.caseId).sort()).toEqual(['case-a', 'case-b']);
      expect(decision.proposals.every((item) => !item.sure)).toBe(true);
    }
  });

  it('never points when the text names two invoices and the amount is one of them', () => {
    const first = invoice({ number: 'FA-2026-201', left: 30_000 });
    const second = invoice({ number: 'FA-2026-202', left: 45_000 });
    const decision = decide(credit({ amount: 30_000, text: 'FA-2026-201 FA-2026-202' }), [first, second], TOLERANCE);
    expect(decision.kind).toBe('PROPOSED');
  });
});

describe('rule 2: the exact amount and a payer recognised', () => {
  it('points automatically the one invoice of that amount of a payer whose IBAN was learned', () => {
    const one = invoice({ byIban: true, left: 75_000 });
    const other = invoice({ byIban: true, left: 20_000 });
    const decision = decide(credit({ amount: 75_000, text: 'VIREMENT' }), [one, other], TOLERANCE);
    expect(decision).toMatchObject({ kind: 'AUTO', rule: 'KNOWN_PAYER', invoiceIds: [one.invoiceId] });
  });

  it('points by a name very close, never by a name only alike', () => {
    const close = invoice({ nameSimilarity: 0.82, left: 75_000 });
    expect(decide(credit({ amount: 75_000, counterparty: 'BOULANGERIE MARTIN' }), [close], TOLERANCE).kind).toBe('AUTO');
    const alike = invoice({ nameSimilarity: 0.5, left: 75_000 });
    const decision = decide(credit({ amount: 75_000, counterparty: 'BOULANGER MARTEL' }), [alike], TOLERANCE);
    expect(decision).toMatchObject({ kind: 'PROPOSED', proposals: [{ reason: 'EXACT', rule: 'PROPOSAL', sure: false }] });
  });

  it('never points when two invoices of the payer have that amount', () => {
    const first = invoice({ byIban: true, left: 75_000, dueOn: '2026-09-01' });
    const second = invoice({ byIban: true, left: 75_000, dueOn: '2026-10-01' });
    const decision = decide(credit({ amount: 75_000 }), [first, second], TOLERANCE);
    expect(decision.kind).toBe('PROPOSED');
    if (decision.kind === 'PROPOSED') expect(decision.proposals).toHaveLength(2);
  });

  it('never points when the number names one invoice and the payer has another of the same amount', () => {
    const named = invoice({ number: 'FA-2026-301', left: 75_000, caseId: 'case-a' });
    const known = invoice({ byIban: true, left: 75_000, caseId: 'case-b', caseReference: 'LGR-2026-00020', debtorId: 'deb-b' });
    expect(decide(credit({ amount: 75_000, text: 'FA-2026-301' }), [named, known], TOLERANCE).kind).toBe('PROPOSED');
  });

  it('never needs a name: an amount alone is no payer', () => {
    const lone = invoice({ left: 75_000 });
    expect(decide(credit({ amount: 75_000 }), [lone], TOLERANCE)).toEqual({ kind: 'UNIDENTIFIED' });
  });
});

describe('rule 3: proposals', () => {
  it('proposes several invoices of one debtor whose sum is the credit, the oldest first', () => {
    const older = invoice({ byIban: true, left: 30_000, dueOn: '2026-08-01', number: 'F-1' });
    const newer = invoice({ byIban: true, left: 45_000, dueOn: '2026-09-01', number: 'F-2' });
    const third = invoice({ byIban: true, left: 99_000, dueOn: '2026-10-01', number: 'F-3' });
    const decision = decide(credit({ amount: 75_000 }), [third, newer, older], TOLERANCE);
    expect(decision.kind).toBe('PROPOSED');
    if (decision.kind !== 'PROPOSED') return;
    expect(decision.proposals[0]).toMatchObject({ reason: 'SEVERAL_INVOICES', rule: 'KNOWN_PAYER', gap: 0 });
    expect(decision.proposals[0]!.invoices.map((item) => item.number)).toEqual(['F-1', 'F-2']);
    // A partial payment only on the oldest invoice, that the allocation pays first.
    expect(decision.proposals.filter((item) => item.reason === 'PARTIAL').map((item) => item.invoices[0]!.number)).toEqual([]);
  });

  it('proposes a partial payment on the oldest invoice of the payer, never on a newer one', () => {
    const older = invoice({ byIban: true, left: 30_000, dueOn: '2026-08-01', number: 'F-1' });
    const newer = invoice({ byIban: true, left: 45_000, dueOn: '2026-09-01', number: 'F-2' });
    const decision = decide(credit({ amount: 10_000 }), [newer, older], TOLERANCE);
    expect(decision).toMatchObject({ kind: 'PROPOSED', proposals: [{ reason: 'PARTIAL', invoices: [{ number: 'F-1' }] }] });
    if (decision.kind === 'PROPOSED') expect(decision.proposals).toHaveLength(1);
  });

  it('finds the invoices paid together even when they are not the oldest', () => {
    const one = invoice({ number: 'F-1', left: 10_000, dueOn: '2026-07-01', byCaseReference: true });
    const two = invoice({ number: 'F-2', left: 20_000, dueOn: '2026-08-01', byCaseReference: true });
    const three = invoice({ number: 'F-3', left: 30_000, dueOn: '2026-09-01', byCaseReference: true });
    const decision = decide(credit({ amount: 50_000, text: 'LGR-2026-00012' }), [one, two, three], TOLERANCE);
    expect(decision).toMatchObject({ kind: 'PROPOSED', proposals: [{ reason: 'SEVERAL_INVOICES', rule: 'CASE_REFERENCE' }] });
    if (decision.kind === 'PROPOSED') expect(decision.proposals[0]!.invoices.map((item) => item.number)).toEqual(['F-2', 'F-3']);
  });

  it('says the mode: reconcile where a transfer « À rapprocher » waits, record otherwise', () => {
    const waiting = invoice({ number: 'FA-9', left: 10_000, announced: true });
    const decision = decide(credit({ amount: 10_000, text: 'FA-9 FA-10' }), [waiting, invoice({ number: 'FA-10', left: 10_000 })], TOLERANCE);
    expect(decision.kind).toBe('PROPOSED');
    if (decision.kind === 'PROPOSED') expect(decision.proposals.find((item) => item.invoices[0]!.number === 'FA-9')?.mode).toBe('RECONCILE');
  });

  it('never proposes again a case rejected for this credit', () => {
    const rejected = invoice({ number: 'FA-2026-401', left: 75_000, rejected: true });
    expect(decide(credit({ amount: 75_000, text: 'FA-2026-401' }), [rejected], TOLERANCE)).toEqual({ kind: 'UNIDENTIFIED' });
  });

  it('keeps five proposals at most', () => {
    const many = Array.from({ length: 9 }, () => invoice({ byIban: true, left: 75_000, caseId: `case-${Math.random()}` }));
    const decision = decide(credit({ amount: 75_000 }), many, TOLERANCE);
    expect(decision.kind === 'PROPOSED' && decision.proposals.length).toBe(5);
  });
});

describe('rule 4 and the limits', () => {
  it('leaves unidentified what nothing points to', () => {
    expect(decide(credit({ amount: 12_345, text: 'LOYER DECEMBRE' }), [], TOLERANCE)).toEqual({ kind: 'UNIDENTIFIED' });
  });

  it('never decides anything for a debit', () => {
    expect(decide(credit({ amount: -12_345, text: 'FA-2026-118' }), [invoice({ number: 'FA-2026-118', left: 12_345 })], TOLERANCE)).toEqual({
      kind: 'UNIDENTIFIED',
    });
  });

  it('gives the sure proposal with an automatic decision, for the page', () => {
    const one = invoice({ number: 'FA-2026-500', left: 8_000 });
    const decision = decide(credit({ amount: 8_000, text: 'FA-2026-500' }), [one], TOLERANCE);
    expect(decision.kind === 'AUTO' && decision.proposal).toMatchObject({ sure: true, reason: 'EXACT', rule: 'INVOICE_NUMBER', mode: 'RECORD' });
  });

  it('groups the rows of the database by credit, amounts in cents', () => {
    const grouped = groupInputs([
      {
        transaction_id: 'tx-9',
        amount_cents: 5000n,
        remittance_text: 'FA-1',
        counterparty: 'X',
        invoice_id: 'i-1',
        case_id: 'c-1',
        creditor_id: 'cr',
        debtor_id: 'd',
        case_reference: 'LGR-2026-00001',
        invoice_number: 'FA-1',
        invoice_reference: 'LGR-AAAAAAAA',
        due_on: new Date('2026-11-02T00:00:00Z'),
        left_cents: 5000n,
        debtor: 'D',
        creditor: 'C',
        by_case_reference: false,
        by_iban: false,
        name_similarity: null,
        announced: false,
        rejected: false,
        can_act: true,
      },
    ]);
    expect(grouped.get('tx-9')?.credit.amount).toBe(5000);
    expect(grouped.get('tx-9')?.invoices[0]).toMatchObject({ left: 5000, dueOn: '2026-11-02' });
  });
});
