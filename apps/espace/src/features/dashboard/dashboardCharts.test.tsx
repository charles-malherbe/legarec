import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { axeViolations } from '../../../../../packages/ui/src/testing';
import { mockApi, openAs } from '../../testing';

mockApi();

describe('the charts of the dashboard (13/12/2026)', () => {
  it('draws the goal of the month as a gauge and the aged balance as bars, each figure written beside them', async () => {
    openAs('cl', '/');
    const months = within(await screen.findByRole('region', { name: 'Montants recouvrés' }));
    // Beyond the goal: the arc goes on, and the figure stays written.
    expect(await months.findByRole('img', { name: 'Objectif mensuel atteint à 107 %' })).toBeInTheDocument();
    expect(months.getByText(/^Nov\. : 107 % de l.objectif$/u)).toBeVisible();
    const balance = within(screen.getByRole('region', { name: 'Balance âgée' }));
    expect(balance.getByRole('img', { name: /^Encours par ancienneté : Non échu 488.130.€ \(38.%\), 0 – 30 jours 384.130.€ \(30.%\)/u })).toBeVisible();
    expect(balance.getByText('+ 90 jours')).toBeVisible();
    expect(balance.getByText(/^91.160.€ \(7.%\)$/u)).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
