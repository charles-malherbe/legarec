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

/** « Commentaire de la période » (06/12/2026): proposed by the AI, applied or ignored by a person before it enters the PDF. */
describe('the comment of the period', () => {
  it('is proposed on asking, applied, undone and ignored, never applied by itself', async () => {
    openAs('hb', '/rapports');
    const card = await screen.findByRole('heading', { name: 'Commentaire de la période' });
    expect(card).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Appliquer au PDF' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Proposer un commentaire/u }));
    await screen.findByText(/porté par les règlements de fin de mois/u);
    expect(screen.getByText(/Proposé par l’IA à partir des seuls chiffres/u)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Appliquer au PDF' }));
    await screen.findByText('Commentaire appliqué : il figurera dans le PDF de cette période.');
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Ignorer' }));
    await screen.findByText('Commentaire ignoré : le PDF sortira sans commentaire.');
    expect(screen.getByRole('button', { name: /^Proposer un autre commentaire/u })).toBeTruthy();
  });

  it('is refused to the Developer', async () => {
    expect((await call('dev', '/reports/ai-comment', { creditor: 'all', period: 'month' })).status).toBe(403);
  });
});
