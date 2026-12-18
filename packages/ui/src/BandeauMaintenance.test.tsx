import '@testing-library/jest-dom/vitest';
import { MantineProvider } from '@mantine/core';
import { api } from '@legarec/platform';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { BandeauMaintenance, maintenanceNotice } from './BandeauMaintenance';
import { axeViolations } from './testing';

afterEach(() => vi.unstubAllGlobals());

/** An answer of a route, with or without the announce of the API. */
const answer = async (headers: Record<string, string>) => {
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({}, { headers: { 'X-Cents-Separator': 'point', ...headers } })));
  await act(() => api(z.object({}), '/shell'));
};

it('says when the scheduled maintenance starts and when Legarec comes back', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  expect(maintenanceNotice({ startsAt: '2026-12-17T21:00:00.000Z', endsAt: '2026-12-18T05:00:00.000Z' }, now)).toBe(
    'Legarec sera indisponible aujourd’hui à partir de 22 h 00, retour prévu le 18/12/2026 à 06 h 00. Enregistrez votre travail avant.',
  );
  expect(maintenanceNotice({ startsAt: '2026-12-18T21:00:00.000Z', endsAt: null }, now)).toBe(
    'Legarec sera indisponible le 18/12/2026 à partir de 22 h 00. Enregistrez votre travail avant.',
  );
});

it('appears while the API announces a maintenance, can be closed, and passes axe (17/12/2026)', async () => {
  render(
    <MantineProvider>
      <BandeauMaintenance />
    </MantineProvider>,
  );
  expect(screen.queryByText('Maintenance programmée')).toBeNull();
  // Far ahead, so that the end never reads « aujourd’hui » whatever the day the test runs.
  await answer({ 'X-Maintenance-Starts': '2099-12-18T21:00:00.000Z', 'X-Maintenance-Ends': '2099-12-19T05:00:00.000Z' });
  const banner = screen.getByRole('status');
  expect(banner).toHaveTextContent('Maintenance programmée');
  expect(banner).toHaveTextContent(/à partir de 22 h 00, retour prévu le 19\/12\/2099 à 06 h 00/u);
  expect(await axeViolations(document.body)).toEqual([]);
  await answer({});
  expect(screen.queryByText('Maintenance programmée')).toBeNull();
  await answer({ 'X-Maintenance-Starts': '2099-12-18T21:00:00.000Z' });
  await userEvent.click(screen.getByRole('button', { name: /Fermer/u }));
  expect(screen.queryByText('Maintenance programmée')).toBeNull();
});
