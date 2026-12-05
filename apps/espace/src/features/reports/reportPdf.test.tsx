import { todayInParis } from '@legarec/contracts';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditEntries, resetAudit } from '../../mocks/audit';
import { resetSteering } from '../../mocks/routes/steering';
import { call, mockApi, openAs } from '../../testing';

mockApi();
let saved: string[] = [];
beforeEach(() => {
  resetSteering();
  resetAudit();
  saved = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:report');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push(this.download);
  });
});
afterEach(() => vi.restoreAllMocks());

/** « Générer le PDF » of Rapports (question 272): the figures of the screen, under a neutral name. */
describe('the PDF of the reports', () => {
  it('downloads the period of the screen for whoever reads the reports, its download audited', async () => {
    openAs('hb', '/rapports');
    await userEvent.click(await screen.findByRole('button', { name: /^Générer le PDF/u }));
    await waitFor(() => expect(saved).toEqual([`rapport-${todayInParis().slice(0, 7)}.pdf`]));
    expect(auditEntries().some((entry) => entry.what === 'PDF des rapports téléchargé')).toBe(true);
  });

  it('is refused to the Developer, and for a creditor unknown', async () => {
    expect((await call('dev', '/reports/pdf', { creditor: 'all', period: 'year' })).status).toBe(403);
    expect((await call('ad', '/reports/pdf', { creditor: 'inconnu', period: 'year' })).status).toBe(404);
    expect((await call('ad', '/reports/pdf', { creditor: 'all', period: 'week' })).status).toBe(422);
  });
});
