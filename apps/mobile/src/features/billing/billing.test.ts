import type { BillingStatistics, CorrectableInvoice } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { CONTRACT_TERMS as WEB_TERMS, TYPES as WEB } from '../../../../espace/src/features/billing/templates';
import { ApiError } from '../../lib/client';
import {
  answerDayProblem,
  answersTo,
  billingRefusal,
  commissionLine,
  creditedLines,
  creditNoteStatus,
  documentRows,
  inFocus,
  invoiceFigures,
  readLines,
  settlementProblem,
} from './billing';
import { handOver, takeOver } from './handOver';
import { CONTRACT_TERMS, decimal, frenchOf, isoOf, numberIn, TYPES } from './templates';

const YEAR = { from: '2026-01-01', to: '2026-12-31' };
const today = '2026-12-24';

describe('billing', () => {
  it('holds the one template of each type of the web portal', () => {
    expect(CONTRACT_TERMS).toEqual(WEB_TERMS);
    for (const type of ['INVOICE', 'QUOTE', 'CONTRACT'] as const) {
      const { legal: _legal, ...web } = WEB[type];
      expect(TYPES[type]).toEqual(web);
      expect(TYPES[type].templates).toHaveLength(1);
    }
  });
  it('shows under a figure the invoices it counts', () => {
    const paid = { date: '2025-12-20', settledOn: '2026-01-15', left: 0 };
    expect([inFocus(paid, 'issued', YEAR, today), inFocus(paid, 'settled', YEAR, today), inFocus(paid, 'due', YEAR, today)]).toEqual([false, true, false]);
    const late = { date: '2026-10-28', dueOn: '2026-11-27', left: 100 };
    expect([inFocus(late, 'due', YEAR, today), inFocus(late, 'late', YEAR, today)]).toEqual([true, true]);
    expect(inFocus({ ...late, dueOn: today }, 'late', YEAR, today)).toBe(false);
  });
  it('compares a period with the one before, when there was one', () => {
    const none = { amount: 0, count: 0 };
    const data = {
      inLabel: 'en 2026',
      previousLabel: '2025 à la même date',
      invoiced: { net: 1_100_00, gross: 0, count: 2, previous: 1_000_00 },
      collected: { ...none, previous: 0 },
      due: none,
      late: { amount: 500_00, count: 1 },
    } as BillingStatistics;
    const [invoiced, collected, , late] = invoiceFigures(data);
    expect(invoiced!.trend).toMatchObject({ tone: 'success', text: expect.stringMatching(/^\+10 % par rapport à/u) as string });
    expect(collected!.trend).toBeUndefined();
    expect(late).toMatchObject({ tone: 'danger', sub: '1 facture, échéance dépassée' });
  });
  it('lists the drafts first, without a number', () => {
    const draft = { id: 'd', templateId: 'forfait', clientId: 'c', client: 'Delta', lines: [], amount: 54_000, updatedAt: '2026-12-24T09:00:00Z' };
    expect(documentRows({ documents: [], drafts: [draft] })[0]).toMatchObject({ number: 'Brouillon', kind: 'INVOICE', subject: 'Facture' });
    // A draft of a former model keeps its name (24/12/2026).
    expect(documentRows({ documents: [], drafts: [{ ...draft, templateId: 'frais' }] })[0]).toMatchObject({ subject: 'Refacturation de frais de procédure' });
  });
  it('offers the answers a document may still receive, on a day that stands', () => {
    expect(answersTo({ decidable: true, type: 'QUOTE', status: 'Expiré' })).toEqual(['REFUSED']);
    expect(answersTo({ decidable: true, type: 'CONTRACT', status: 'En attente de signature' })).toEqual(['SIGNED']);
    expect(answersTo({ decidable: false, type: 'QUOTE', status: 'Accepté' })).toEqual([]);
    const quote = { type: 'QUOTE' as const, date: '2026-11-05', validUntil: '2026-12-05' };
    expect(answerDayProblem(quote, 'ACCEPTED', today, today)).toContain('n’était plus valable');
    expect(answerDayProblem(quote, 'REFUSED', today, today)).toBeUndefined();
    expect(settlementProblem('2026-12-01', '2026-11-30', today)).toContain('précéder');
  });
  it('says why nothing was issued', () => {
    const refused = (body: object) => billingRefusal(new ApiError(409, body), 'QUOTE');
    expect(refused({ code: 'FIRM_INCOMPLETE', missing: ['siren', '[CAPITAL ET RCS]'] })).toContain('SIREN, [CAPITAL ET RCS]');
    expect(refused({ code: 'CHANGED' })).toContain('Le devis a changé');
    expect(refused({})).toBeNull();
  });
  it('adds up what is typed, with the comma or the point', () => {
    expect(readLines([{ label: 'a', quantity: '1,5', unitPrice: '1 200,50' }]).totals).toEqual({ net: 180_075, vat: 36_015, gross: 216_090 });
  });
  it('reads and writes the terms of a contract', () => {
    expect(numberIn('8,5 % HT', ',')).toBe('8,5');
    expect(decimal('15 €.5', ',')).toBe('15,5');
    expect(isoOf('01/02/2027')).toBe('2027-02-01');
    expect(frenchOf('2027-02-01')).toBe('01/02/2027');
  });
  it('never credits more than what a line still bills', () => {
    const line = { id: 'l', label: 'Commission', net: 10_000, vat: 2_000, leftNet: 8_000, leftVat: 1_600 };
    const invoice = { lines: [{ ...line, id: 'f', label: 'Frais' }, line] } as Pick<CorrectableInvoice, 'lines'>;
    expect(creditedLines(invoice, 'PARTIAL', { l: '50' })).toMatchObject({ net: 5_000, vat: 1_000, gross: 6_000, wrong: false });
    expect(creditedLines(invoice, 'PARTIAL', { l: '80,01' })).toMatchObject({ net: 0, wrong: true });
    expect(creditedLines(invoice, 'TOTAL', {})).toMatchObject({ net: 16_000, vat: 3_200 });
    expect(commissionLine(invoice.lines)?.id).toBe('l');
    expect(creditNoteStatus({ followUp: 'NEXT_REMITTANCE', remittedOn: null })).toMatchObject({ tone: 'warning' });
  });
  it('hands a credit note over once', () => {
    handOver({ invoice: 'FA-2026-0001', reason: 'Reprise' });
    expect(takeOver()?.invoice).toBe('FA-2026-0001');
    expect(takeOver()).toBeNull();
  });
});
