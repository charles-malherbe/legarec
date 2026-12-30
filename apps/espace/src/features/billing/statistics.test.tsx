import { billingPeriodDays } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCreditNotes } from '../../mocks/routes/creditNotes';
import { resetSteering } from '../../mocks/routes/steering';
import { call, mockApi, openAs, showStatistics } from '../../testing';

const server = mockApi();
beforeEach(() => {
  resetCreditNotes();
  resetSteering();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-11T10:00:00Z') });
});
afterEach(() => {
  vi.useRealTimers();
});
const figures = async () => {
  if (!screen.queryByRole('region', { name: 'Facturation du cabinet' })) await showStatistics();
  return screen.findByRole('region', { name: 'Facturation du cabinet' });
};
const figure = async (name: RegExp) => within(await figures()).findByRole('button', { name });
const numbers = async () =>
  within(await screen.findByRole('table', { name: 'Documents' }))
    .getAllByRole('row')
    .flatMap((row) => row.textContent?.match(/(?:FA|DE|CT)-2026-\d{4}/u)?.[0] ?? []);
const periods = () => screen.getByRole('toolbar', { name: 'Période des statistiques' });

describe('the statistics of the billing', () => {
  it('counts the year, then the month asked for, compared with the one before', async () => {
    openAs('ad', '/facturation');
    // 18 783.60 € of invoices before tax less a credit note of 600 €.
    expect(await figure(/^Facturé en 2026/u)).toHaveTextContent(/18.184.€ HT5 factures, avoirs déduits$/u);
    expect(await figure(/^Encaissé en 2026/u)).toHaveTextContent(/15.158.€ TTC2 factures réglées$/u);
    expect(await figure(/^À encaisser/u)).toHaveTextContent(/7.382.€ TTC3 factures non réglées à ce jour/u);
    expect(await figure(/^En retard/u)).toHaveTextContent(/3.480.€ TTC2 factures, échéance dépassée/u);
    await userEvent.click(within(periods()).getByRole('tab', { name: 'Mois' }));
    // Nothing yet in December: the figure stays, leading nowhere.
    expect(await within(await figures()).findByText('Facturé en décembre 2026')).toBeVisible();
    expect(within(await figures()).queryByRole('button', { name: /^Facturé/u })).toBeNull();
    await userEvent.click(within(periods()).getByRole('button', { name: 'Période précédente' }));
    expect(within(periods()).getByText('Novembre 2026')).toBeVisible();
    expect(await figure(/^Facturé en novembre 2026/u)).toHaveTextContent(/3 factures, avoirs déduits · \+\d+ % par rapport à 2.300.€ \(octobre 2026\)/u);
    await userEvent.click(within(periods()).getByRole('button', { name: "Aujourd'hui" }));
    expect(within(periods()).getByText('Décembre 2026')).toBeVisible();
  });

  it('shows in the list the invoices a figure counts, and all of them again', async () => {
    openAs('ad', '/facturation');
    const late = await figure(/^En retard/u);
    expect(late).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(late);
    expect(await figure(/^En retard/u)).toHaveAttribute('aria-pressed', 'true');
    expect(await numbers()).toEqual(['FA-2026-0114', 'FA-2026-0113']);
    await userEvent.click(await figure(/^Encaissé/u));
    expect(await numbers()).toEqual(['FA-2026-0117', 'FA-2026-0116']);
    await userEvent.click(screen.getByRole('button', { name: 'Afficher toutes les factures' }));
    expect(await numbers()).toHaveLength(5);
  });

  it('gives the months and the creditors as tables, each creditor leading to its invoices', async () => {
    openAs('ad', '/facturation');
    await showStatistics();
    await userEvent.click(await screen.findByText('Voir les données par mois'));
    const months = within(screen.getByRole('table', { name: 'Facturé et encaissé par mois' }));
    expect(months.getByRole('row', { name: /^Novembre 2026/u })).toHaveTextContent(/19.060.€.*15.158.€/u);
    await userEvent.click(screen.getByText('Voir tous les créanciers'));
    const creditors = within(screen.getByRole('table', { name: /^Facturation par créancier en 2026/u }));
    expect(creditors.getByRole('row', { name: /Énergies Rhône/iu })).toHaveTextContent(/9.845.€.*9.845.€.*0.€/u);
    await userEvent.click(screen.getByRole('button', { name: /^Énergies Rhône : afficher ses factures/iu }));
    expect(await numbers()).toEqual(['FA-2026-0117']);
  });

  it('counts an invoice marked settled as collected, with its delay', async () => {
    openAs('ad', '/facturation');
    // Put away when the page opens (27/12/2026): the sheet comes first.
    await screen.findByRole('region', { name: 'Facture à remplir' });
    expect(screen.queryByRole('toolbar', { name: 'Période des statistiques' })).toBeNull();
    await showStatistics();
    expect(await screen.findByText('aucune facture saisie à la main réglée')).toBeVisible();
    expect((await call('ad', '/billing/FA-2026-0114/settlement', { paidOn: '2026-12-08', method: 'CHEQUE', expectedLeft: 128_400 })).status).toBe(204);
    const read = (await (await call('ad', '/billing/statistics?period=month')).json()) as { collected: unknown; delay: unknown };
    expect(read).toMatchObject({ collected: { amount: 128_400, count: 1 }, delay: { days: 41, count: 1 } });
  });

  it('keeps the rest of the page when they cannot be read, and is refused to a claims officer', async () => {
    server.use(http.get('/api/billing/statistics', () => HttpResponse.json({ code: 'INTERNAL' }, { status: 500 })));
    openAs('ad', '/facturation');
    await showStatistics();
    expect(await screen.findByText('Statistiques indisponibles', {}, { timeout: 8_000 })).toBeVisible();
    expect(await numbers()).toHaveLength(5);
    server.resetHandlers();
    expect((await call('hb', '/billing/statistics')).status).toBe(403);
    await waitFor(async () => expect((await call('ad', '/billing/statistics?period=week')).status).toBe(422));
  }, 15_000);
});

describe('the days of a period', () => {
  it('compares a period under way with the same days of the one before, and a whole one with the whole', () => {
    expect(billingPeriodDays('month', 0, '2026-12-11')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      previousFrom: '2026-11-01',
      previousTo: '2026-11-11',
      label: 'décembre 2026',
      inLabel: 'en décembre 2026',
      previousLabel: 'novembre 2026 à la même date',
    });
    expect(billingPeriodDays('quarter', 1, '2027-02-28')).toMatchObject({
      from: '2026-10-01',
      to: '2026-12-31',
      previousFrom: '2026-07-01',
      previousTo: '2026-09-30',
      inLabel: 'au 4e trimestre 2026',
      previousLabel: '3e trimestre 2026',
    });
    expect(billingPeriodDays('year', 0, '2028-02-29')).toMatchObject({ from: '2028-01-01', to: '2028-12-31', previousTo: '2027-02-28', label: '2028' });
    expect(billingPeriodDays('quarter', 0, '2026-03-31').previousTo).toBe('2025-12-31');
  });
});
