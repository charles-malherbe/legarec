import { monthlyReports, todayInParis } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditEntries, resetAudit } from '../../mocks/audit';
import { resetCreditors } from '../../mocks/routes/creditors';
import { mockApi, openAs } from '../../testing';
import { linkedIdentifiers, wholeText } from '../../../../../packages/ui/src/testing';

vi.mock('@legarec/ui/VisionneuseMoteur.tsx', () => ({ default: ({ name }: { name: string }) => <div role="region" aria-label={name} /> }));

mockApi();
let saved: string[] = [];
beforeEach(() => {
  resetCreditors();
  resetAudit();
  saved = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:report');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
});
afterEach(() => vi.restoreAllMocks());

/** « Rapport créancier » of the page of a creditor (question 274): the monthly report of the last whole month, as its portal serves it. */
describe('the report of a creditor, from its page', () => {
  it('downloads the report of the last whole month for the Director, its download audited', async () => {
    const month = monthlyReports(todayInParis(), 1, null)[0]!;
    openAs('ad', '/creanciers/md');
    await userEvent.click(await screen.findByRole('button', { name: `Rapport créancier de ${month.name.replace('Rapport mensuel – ', '')} (PDF)` }));
    // Read first, in a window: nothing is saved before « Télécharger » (30/12/2026).
    const preview = within(await screen.findByRole('dialog'));
    expect(saved).toEqual([]);
    await userEvent.click(preview.getByRole('button', { name: 'Télécharger' }));
    await waitFor(() => expect(saved).toEqual([`rapport-mensuel-${month.from.slice(0, 7)}.pdf`]));
    expect(auditEntries().some((entry) => entry.what === 'Relevé PDF d’un créancier téléchargé')).toBe(true);
  });

  it('is not shown to those who do not read the billing', async () => {
    openAs('hb', '/creanciers/md');
    expect(await screen.findByRole('heading', { level: 1 })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Rapport créancier/u })).toBeNull();
  });
});

it('names each company of the portfolio by its SIRET in place of the number of its case (26/12/2026)', async () => {
  openAs('ad', '/creanciers/md');
  expect(await screen.findByText(wholeText('SIRET 512 334 871 00088'))).toBeVisible();
  expect(linkedIdentifiers(document.body)).toEqual([]);
  expect(screen.queryByText('LGR-2026-00142')).toBeNull();
});
