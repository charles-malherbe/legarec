import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, openAs, showStatistics } from '../../testing';

mockApi();

/** True when `first` comes before `second` in the page. */
const before = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('the bands of the dashboard (14/12/2026)', () => {
  it('shows what to do today first, then the charts and the lists, and its figures under the title once asked for', async () => {
    openAs('cl', '/');
    const priorities = await screen.findByRole('region', { name: 'Priorités du jour' });
    const live = screen.getByRole('region', { name: 'En direct' });
    // The figures and their period wait to be asked for (27/12/2026).
    expect(screen.queryByRole('region', { name: 'Indicateurs clés' })).toBeNull();
    await showStatistics();
    const period = screen.getByRole('toolbar', { name: 'Période' });
    const figures = screen.getByRole('region', { name: 'Indicateurs clés' });
    const months = screen.getByRole('region', { name: 'Montants recouvrés' });
    const balance = screen.getByRole('region', { name: 'Balance âgée' });
    const creditors = screen.getByRole('region', { name: 'Encours par créancier' });
    const debtors = screen.getByRole('region', { name: 'Principaux débiteurs' });
    const team = screen.getByRole('region', { name: "Équipe aujourd'hui" });
    const order = [screen.getByRole('heading', { level: 1 }), figures, period, priorities, live, months, balance, creditors, debtors, team];
    order.slice(1).forEach((element, index) => expect(before(order[index]!, element)).toBe(true));
    // One action stands out: the first one still to do (20/12/2026).
    const actions = within(priorities).getAllByRole('link');
    expect(actions.filter((link) => link.dataset.variant === 'primary')).toEqual([actions[0]]);
    // The four figures and their labels are kept.
    for (const label of ['Encours total', 'Échu à plus de 30 jours', 'Recouvré', 'Factures recouvrées']) expect(figures).toHaveTextContent(label);
  });
});
