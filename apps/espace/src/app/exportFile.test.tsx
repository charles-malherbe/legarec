import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditEntries, resetAudit } from '../mocks/audit';
import { resetCases } from '../mocks/routes/cases';
import { resetSteering } from '../mocks/routes/steering';
import { call, mockApi, openAs } from '../testing';

const server = mockApi();
let saved: { name: string; text: Promise<string> }[] = [];
let asked: string[] = [];
beforeEach(() => {
  resetCases();
  resetSteering();
  resetAudit();
  saved = [];
  asked = [];
  server.events.on('request:start', ({ request }) => {
    if (new URL(request.url).pathname.endsWith('/export')) asked.push(`${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`);
  });
  // What `saveFile` hands to the browser: the blob and its name.
  let blob: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => ((blob = value as Blob), 'blob:export'));
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, text: blob!.text() });
  });
});
afterEach(() => {
  server.events.removeAllListeners();
  vi.restoreAllMocks();
});

describe('Exporter, on each list', () => {
  it.each([
    ['ad', '/', 'Exporter', 'GET /api/dashboard/export?creditor=all&period=month', 'tableau-de-bord', 'Indicateurs clés', 'Export CSV du tableau de bord'],
    [
      'hb',
      '/debiteurs',
      'Exporter',
      'POST /api/cases/export?creditor=all&status=all&age=all&officer=all',
      'debiteurs',
      'Référence;Débiteur',
      'Export CSV des débiteurs',
    ],
    [
      'cl',
      '/rapports',
      'Exporter Excel',
      'GET /api/reports/export?creditor=all&period=year',
      'rapports',
      'Indicateur;Valeur;Évolution',
      'Export CSV des rapports',
    ],
    ['cl', '/equipe', 'Exporter le rapport', 'GET /api/team/export?period=day', 'equipe', 'Collaborateur;Rôle', 'Export CSV de l’équipe'],
    [
      'ad',
      '/parametres/ia',
      'Exporter le journal',
      'GET /api/ai/journal/export',
      'journal-ia',
      'Date;Fonction;Dossier;Collaborateur',
      'Export CSV du journal de l’IA',
    ],
  ])('%s on %s: downloads the CSV the API builds, under a neutral name', async (account, path, label, request, name, start, journal) => {
    openAs(account, path);
    const button = await screen.findByRole('button', { name: label }, { timeout: 5000 });
    expect(button).not.toHaveAttribute('data-soon');
    await userEvent.click(button);
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(asked).toEqual([request]);
    expect(saved[0]!.name).toMatch(new RegExp(`^${name}-\\d{4}-\\d{2}-\\d{2}\\.csv$`, 'u'));
    expect(await saved[0]!.text).toContain(start);
    expect(auditEntries()[0]?.what).toMatch(journal);
  });

  it('« Exporter l’agenda » on Relances: a calendar of one’s own reminders to do, by reference, never a name (13/12/2026)', async () => {
    const { items } = (await (await call('hb', '/reminders')).json()) as { items: { debtor: string; title: string; done: boolean }[] };
    openAs('hb', '/relances');
    const button = await screen.findByRole('button', { name: 'Exporter l’agenda' }, { timeout: 5000 });
    expect(button).toBeEnabled();
    await userEvent.click(button);
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe('agenda-relances-2026-11-21.ics');
    const text = await saved[0]!.text;
    expect(text).toMatch(/^BEGIN:VCALENDAR\r\n/u);
    expect(text).toContain('BEGIN:VEVENT');
    for (const item of items) expect(text).not.toContain(item.debtor);
    expect(auditEntries()[0]?.what).toMatch(/^Export de l’agenda des relances : \d+ relances$/u);
  });

  it('keeps the search of Débiteurs in the body, never in the URL', async () => {
    openAs('ad', '/debiteurs');
    await userEvent.type(await screen.findByPlaceholderText('Débiteur, SIRET, n° de facture…'), 'Bâtiplus');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await userEvent.click(screen.getByRole('button', { name: 'Exporter' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(asked[0]).not.toMatch(/tiplus/iu);
    const text = await saved[0]!.text;
    expect(text).toContain('Bâtiplus');
    expect(text.split('\r\n').filter(Boolean)).toHaveLength(2);
  });
});
