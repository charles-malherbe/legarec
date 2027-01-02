import { todayInParis } from '@legarec/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditEntries, resetAudit } from '../../mocks/audit';
import { resetSteering } from '../../mocks/routes/steering';
import { call, mockApi, openAs } from '../../testing';

vi.mock('@legarec/ui/VisionneuseMoteur.tsx', () => ({ default: ({ name }: { name: string }) => <div role="region" aria-label={name} /> }));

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

/** « Générer » of Rapports (question 272): the figures of the screen, under a neutral name. */
describe('the PDF of the reports', () => {
  it('downloads the period of the screen for whoever reads the reports, its download audited', async () => {
    openAs('hb', '/rapports');
    await userEvent.click(await screen.findByRole('button', { name: /^Générer/u }));
    // Read first, in a window: nothing is saved before « Télécharger » (30/12/2026).
    const preview = within(await screen.findByRole('dialog'));
    expect(saved).toEqual([]);
    await userEvent.click(preview.getByRole('button', { name: 'Télécharger' }));
    await waitFor(() => expect(saved).toEqual([`rapport-${todayInParis().slice(0, 7)}.pdf`]));
    expect(auditEntries().some((entry) => entry.what === 'PDF des rapports téléchargé')).toBe(true);
  });

  it('is downloaded by the Developer as the Director (19/12/2026), refused for a creditor unknown', async () => {
    expect((await call('dev', '/reports/pdf', { creditor: 'all', period: 'year' })).status).toBe(200);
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

  it('is proposed to the Developer too, as the Director (19/12/2026)', async () => {
    expect((await call('dev', '/reports/ai-comment', { creditor: 'all', period: 'month' })).status).toBe(204);
  });
});

/** « Rapport rédigé au créancier » (question 313): the Director's alone, pre-written by the AI only on request, sent once confirmed. */
describe('the written report to a creditor', () => {
  const lastMonth = () => {
    const [year, month] = todayInParis().split('-').map(Number) as [number, number];
    return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
  };

  it('is proposed on asking, applied to the draft by a click, then sent after its confirmation', async () => {
    const { container } = openAs('ad', '/rapports');
    await screen.findByRole('heading', { name: 'Commentaire de la période' });
    // Shown for one creditor only.
    expect(screen.queryByRole('heading', { name: 'Rapport rédigé au créancier' })).toBeNull();
    await userEvent.click(container.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]')!);
    await userEvent.click(await screen.findByRole('option', { name: /Matériaux Delta/u }));
    await screen.findByRole('heading', { name: 'Rapport rédigé au créancier' });
    const synthesis = await screen.findByRole('textbox', { name: /^Synthèse/u });
    await userEvent.click(screen.getByRole('button', { name: /^Proposer une rédaction/u }));
    await screen.findByText(/marqué par des règlements réguliers/u);
    // Nothing is written into the draft by the AI.
    expect((synthesis as HTMLTextAreaElement).value).toBe('');
    await userEvent.click(screen.getByRole('button', { name: 'Appliquer à la rédaction' }));
    await waitFor(() => expect((screen.getByRole('textbox', { name: /^Synthèse/u }) as HTMLTextAreaElement).value).toMatch(/règlements réguliers/u));
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer au créancier' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Matériaux Delta');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Envoyer au créancier' }));
    await screen.findByText(/^Envoyé le /u);
    expect(auditEntries().some((entry) => entry.what === 'Rapport rédigé envoyé au créancier')).toBe(true);
  });

  it('is refused to anyone but who directs, and for a month not ended', async () => {
    expect((await call('hb', `/creditor-reports?creditor=md&month=${lastMonth()}`)).status).toBe(403);
    // The Developer has it as the Director (19/12/2026).
    expect((await call('dev', `/creditor-reports?creditor=md&month=${lastMonth()}`)).status).toBe(200);
    expect((await call('ad', `/creditor-reports?creditor=md&month=${todayInParis().slice(0, 7)}`)).status).toBe(404);
    expect((await call('ad', `/creditor-reports?creditor=md&month=${lastMonth()}`)).status).toBe(200);
    // Without a synthesis, nothing is sent.
    const parts = { synthesis: '', actions: 'Relances.', attention: '', recommendations: '' };
    expect((await call('ad', '/creditor-reports', { creditor: 'md', month: lastMonth(), ...parts }, 'PUT')).status).toBe(204);
    expect((await call('ad', '/creditor-reports/send', { creditor: 'md', month: lastMonth(), version: 1 })).status).toBe(422);
  });
});
