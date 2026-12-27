import { creditorFigures } from '@legarec/contracts';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetCreditors } from '../../mocks/routes/creditors';
import { call, mockApi, openAs, showStatistics } from '../../testing';

const server = mockApi();
beforeEach(() => resetCreditors());
const header = async () => {
  await showStatistics();
  return within(await screen.findByRole('region', { name: 'Portefeuille des créanciers' }));
};
const year = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric' }).format(new Date());

/** The figures of the header come from the API (04/12/2026), never from the mockup. */
describe('the header of the creditors', () => {
  it('shows the rate, the mean fee, the mandates in force and the year computed by the API', async () => {
    const figures = creditorFigures.parse(await (await call('ad', '/creditors/figures')).json());
    expect(figures).toEqual({ year: Number(year), activeMandates: 5, recoveryRate: 54, meanFeeBp: 920 });
    openAs('ad', '/creanciers');
    const stats = await header();
    expect(await stats.findByText('54 % du montant confié')).toBeVisible();
    // The unit is written apart, smaller than its figure.
    expect(stats.getByTitle('9,2 % HT')).toHaveTextContent('9,2 % HT');
    expect(stats.getByText('% HT')).toBeVisible();
    expect(stats.getByText(`Recouvré en ${year}`)).toBeVisible();
    expect(await screen.findByText(/^5 mandats actifs/)).toBeVisible();
    expect(screen.getAllByText(`Recouvré ${year}`).length).toBeGreaterThan(0);
  });

  it('follows what an officer may read', async () => {
    const director = creditorFigures.parse(await (await call('ad', '/creditors/figures')).json());
    const officer = creditorFigures.parse(await (await call('hb', '/creditors/figures')).json());
    expect(officer.activeMandates).toBeLessThan(director.activeMandates);
    // Read by the Developer with the administrative delegation (question 275).
    expect((await call('dev', '/creditors/figures')).status).toBe(200);
  });

  it('shows « — » rather than a figure when no mandate nor amount is known', async () => {
    server.use(http.get('/api/creditors/figures', () => HttpResponse.json({ year: 2026, activeMandates: 0, recoveryRate: null, meanFeeBp: null })));
    openAs('ad', '/creanciers');
    const stats = await header();
    expect(await stats.findByText('—')).toBeVisible();
    expect(stats.queryByText(/du montant confié/)).toBeNull();
    expect(stats.queryByText('% HT')).toBeNull();
  });
});
