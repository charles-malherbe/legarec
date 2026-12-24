import type { BankTransaction, RemittanceRow } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../lib/client';
import {
  batchTotals,
  commissionRefusal,
  exportProblem,
  gapText,
  matchText,
  operationsOf,
  treasuryFigures,
  withRetained,
  type Bank,
  type Credit,
} from './treasury';

const row = (creditorId: string, state: RemittanceRow['state'], toPay: number): RemittanceRow => ({
  creditorId,
  creditor: creditorId,
  state,
  payments: 1,
  collected: toPay + 1200,
  feesNet: 1000,
  feesVat: 200,
  feesGross: 1200,
  credits: 0,
  clawbacks: 0,
  toPay,
  accountId: null,
  account: null,
  invoice: null,
  reason: null,
});
const operation = (id: string, amount: number, status: BankTransaction['status']): BankTransaction => ({
  id,
  bookedOn: '2026-12-01',
  amount,
  counterparty: '',
  text: '',
  source: 'FEED',
  status,
  version: 1,
  failure: null,
  match: null,
  proposals: [],
});
const text = (value: string) => value.replace(/\s/gu, ' ');

describe('batch of remittances', () => {
  const rows = [row('a', 'READY', 10_000), row('b', 'READY', 20_000), row('c', 'BELOW_MINIMUM', 500), row('d', 'NO_ACCOUNT', 900)];
  it('adds up the creditors paid, without the one kept out', () => {
    expect(batchTotals(rows)).toMatchObject({ toPay: 30_000, fees: 2400, deferred: { count: 1, amount: 1700 } });
    const kept = withRetained(rows, [{ creditorId: 'b', reason: 'Litige' }]);
    expect(kept[1]).toMatchObject({ state: 'RETAINED', reason: 'Litige' });
    const { toPay, ready, blocked } = batchTotals(kept);
    expect([toPay, ready.length, blocked.map((item) => item.creditorId)]).toEqual([10_000, 1, ['d']]);
  });
});

describe('figures of the treasury', () => {
  const bank: Bank = {
    connection: null,
    provider: 'SIMULATED',
    matching: 'OFF',
    demo: false,
    imports: 1,
    transactions: [operation('1', 5000, 'TO_MATCH'), operation('2', -900, 'TO_MATCH'), operation('3', 700, 'OUT_OF_SCOPE'), operation('4', 600, 'MATCHED')],
  };
  it('counts what recovery received: neither a debit nor what was put aside', () => {
    const [, credits, matched] = treasuryFigures({ bank });
    expect(text(credits!.value)).toBe('50 €');
    expect(credits).toMatchObject({ sub: '1 virement sur le compte dédié', tone: 'warning' });
    expect(text(matched!.value)).toBe('50 %');
  });
  it('gives no figure for the examples of the demonstration', () =>
    expect(treasuryFigures({ bank: { ...bank, demo: true } })[1]).toMatchObject({ value: '—', sub: 'Aucun virement reçu' }));
  it('never shows twice a credit that has a proposal', () =>
    expect(operationsOf(bank.transactions, 'TO_MATCH', [{ id: '1' } as Credit]).map((item) => item.id)).toEqual(['2']));
});

describe('texts of the bank', () => {
  it('says the gap with the invoices', () => {
    expect(gapText(0)).toBe('Égal au reste dû');
    expect(text(gapText(-250))).toBe('2.50 € de moins que le reste dû');
  });
  it('says who associated and when it is applied', () => {
    const match = { kind: 'MANUAL', decidedBy: 'Marie Dubreuil', applyAfter: '2026-12-01T09:05:00.000Z' } as NonNullable<BankTransaction['match']>;
    expect(matchText({ status: 'PENDING', match })).toBe('Associé par Marie Dubreuil, appliqué vers 10:05');
    expect(matchText({ status: 'MATCHED', match: { ...match, kind: 'AUTO' } })).toBe('Rapproché automatiquement');
  });
  it('exports 400 days at most', () => {
    expect(exportProblem('2026-12-02', '2026-12-01')).toBe('La fin précède le début.');
    expect(exportProblem('2025-01-01', '2026-12-01')).toBe('400 jours au plus.');
    expect(exportProblem('2026-12-01', '2026-12-01')).toBeUndefined();
  });
  it('explains why a commission is refused, and only that', () => {
    expect(commissionRefusal(new ApiError(409, { code: 'FIRM_INCOMPLETE' }))).toContain('Paramètres › Cabinet');
    expect(commissionRefusal(new ApiError(409, { code: 'CHANGED' }))).toContain('a changé');
    expect(commissionRefusal(new ApiError(500, null))).toBeNull();
  });
});
