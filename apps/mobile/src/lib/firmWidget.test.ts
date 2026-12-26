import { dashboard } from '@legarec/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const kept = vi.hoisted(() => new Map<string, string>());
vi.mock('expo-secure-store', () => ({
  getItemAsync: (key: string) => Promise.resolve(kept.get(key) ?? null),
  setItemAsync: (key: string, value: string) => Promise.resolve(void kept.set(key, value)),
  deleteItemAsync: (key: string) => Promise.resolve(void kept.delete(key)),
}));
const { chooseAmounts, firmWords, shortEuros, showsAmounts } = await import('./firmWidget');

const plain = (text = '') => text.replace(/[\u00a0\u202f]/gu, ' ');
const month = (targetRatio: number | null) => ({ note: '', recovered: 4825000, recoveredSub: '12 paiements', targetRatio });
const firm = (targetRatio: number | null) =>
  dashboard.parse({
    scope: 'GLOBAL',
    date: '2026-12-26',
    outstanding: 31240000,
    debtors: 1148,
    invoices: 300,
    depositsWaiting: 2,
    overdue30: 842000,
    overdue30Sub: '23 dossiers',
    periods: { week: month(null), month: month(targetRatio), year: month(null) },
    invoicesRecovered: 0,
    invoicesEntrusted: 0,
    dsoDays: 41,
    dsoSub: '',
    priorities: [],
    feed: [],
    monthlyTarget: 0,
    months: [],
    aging: [],
    creditors: [],
    topDebtors: [],
    team: [],
  });
const said = (targetRatio: number | null, amounts: boolean) =>
  Object.fromEntries(Object.entries(firmWords(firm(targetRatio), amounts).words).map(([key, value]) => [key, plain(value)]));

describe('the widget of the Director', () => {
  beforeEach(() => kept.clear());
  it('holds no amount until it is asked for', () => {
    const words = said(62.4, false);
    expect(words).toMatchObject({
      month: '62 %',
      monthLabel: 'de l’objectif du mois',
      monthMore: '12 paiements ce mois',
      outstanding: '1 148',
      late: '23',
      delay: '41 j',
    });
    expect(words['lateSaid']).toBe('23 dossiers en retard de plus de 30 jours');
    expect(Object.values({ ...words, ...said(null, false) }).join(' ')).not.toContain('€');
  });
  it('says the amounts, short, once asked for', () => {
    expect(said(62.4, true)).toMatchObject({ month: '48 250 €', monthMore: '62 % de l’objectif · 12 paiements', outstanding: '312 k€', late: '8 420 €' });
    expect([999_499_99, 1_000_000_00, 1_260_000_00].map((cents) => plain(shortEuros(cents)))).toEqual(['999 k€', '1 M€', '1,3 M€']);
  });
  it('has no bar without a goal', () => {
    expect(firmWords(firm(null), false).percent).toBeNull();
    expect(said(null, false)).toMatchObject({ month: '12 paiements', monthLabel: 'ce mois', monthMore: 'Aucun objectif fixé' });
    expect(said(null, true)['monthMore']).toBe('12 paiements');
    expect(firmWords(firm(62.4), false).percent).toBe(62);
  });
  it('shows the amounts to the person who asked, not to the next one on this phone', async () => {
    expect(await showsAmounts('a')).toBe(false);
    await chooseAmounts('a', true);
    expect([await showsAmounts('a'), await showsAmounts('b')]).toEqual([true, false]);
    await chooseAmounts('a', false);
    expect(await showsAmounts('a')).toBe(false);
  });
});
