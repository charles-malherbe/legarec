import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCases } from '../mocks/routes/cases';
import { mockApi, openAs } from '../testing';
import type * as Scope from './creditorScope';

const shown = vi.hoisted(() => ({ address: '' }));
vi.mock('./creditorScope', async (original) => {
  const real = await original<typeof Scope>();
  return {
    ...real,
    useCreditorScope: () => {
      const { pathname, search } = useLocation();
      shown.address = pathname + search;
      return real.useCreditorScope();
    },
  };
});
mockApi();
beforeEach(() => resetCases());

describe('the addresses people know (20/12/2026)', () => {
  it('replace the identifier of a creditor by its SIREN, its tab kept, and open by it', async () => {
    const first = openAs('ad', '/creanciers/md?onglet=convention');
    await screen.findByRole('tab', { name: /Convention/u, selected: true });
    await waitFor(() => expect(shown.address).toMatch(/^\/creanciers\/\d{9}\?onglet=convention$/u));
    const known = shown.address;
    first.unmount();
    openAs('ad', known);
    expect(await screen.findByRole('heading', { level: 1, name: /Matériaux Delta/iu })).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: 'Modifier' }));
    await waitFor(() => expect(shown.address).toMatch(/^\/creanciers\/\d{9}\/modifier$/u));
  });
  it('replace the identifier of a debtor by its SIRET, and open the same case by it', async () => {
    const first = openAs('ad', '/debiteurs/demo?onglet=factures');
    await screen.findByRole('tab', { name: /^Factures/u, selected: true });
    await waitFor(() => expect(shown.address).toMatch(/^\/debiteurs\/\d{14}(-LGR-\d{4}-\d+)?\?onglet=factures$/u));
    const known = shown.address;
    first.unmount();
    openAs('ad', known);
    expect(await screen.findByRole('heading', { level: 1, name: /Bâtiplus SAS/u })).toBeVisible();
  });
});
