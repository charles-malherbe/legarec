import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { XLSX_TYPE } from '@legarec/contracts';
import { strFromU8, unzipSync } from 'fflate';
import { auditEntries, resetAudit } from '../mocks/audit';
import { resetCases } from '../mocks/routes/cases';
import { resetSteering } from '../mocks/routes/steering';
import { call, mockApi, openAs } from '../testing';

const server = mockApi();
let saved: { name: string; text: Promise<string>; blob: Blob }[] = [];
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
    saved.push({ name: this.download, text: blob!.text(), blob: blob! });
  });
});
afterEach(() => {
  server.events.removeAllListeners();
  vi.restoreAllMocks();
});

describe('Exporter, on each list', () => {
  it.each([
    ['ad', '/', 'Exporter', 'GET /api/dashboard/export?creditor=all&period=month', 'tableau-de-bord', 'Indicateurs clés', 'Export du tableau de bord'],
    ['hb', '/debiteurs', 'Exporter', 'POST /api/cases/export?creditor=all&status=all&age=all&officer=all', 'debiteurs', 'Référence', 'Export des débiteurs'],
    ['cl', '/rapports', 'Exporter Excel', 'GET /api/reports/export?creditor=all&period=year', 'rapports', 'Évolution', 'Export des rapports'],
    [
      'cl',
      '/documents/courriers',
      'Exporter',
      'POST /api/cases/exchanges/export?creditor=all&channel=POSTAL&direction=OUT&state=all&period=90',
      'courriers',
      'N° de suivi La Poste',
      'Export des échanges des débiteurs',
    ],
    ['cl', '/equipe', 'Exporter le rapport', 'GET /api/team/export?period=day', 'equipe', 'Collaborateur', 'Export de l’équipe'],
    ['ad', '/parametres/ia', 'Exporter le journal', 'GET /api/ai/journal/export', 'journal-ia', 'Fonction', 'Export du journal de l’IA'],
  ])('%s on %s: downloads the Excel file the API builds, under a neutral name (13/12/2026)', async (account, path, label, request, name, start, journal) => {
    openAs(account, path);
    const button = await screen.findByRole('button', { name: label }, { timeout: 5000 });
    expect(button).not.toHaveAttribute('data-soon');
    await userEvent.click(button);
    // Débiteurs offers two files from its button (22/12/2026).
    if (path === '/debiteurs') await userEvent.click(await screen.findByRole('menuitem', { name: 'Fichier Excel' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(asked).toEqual([request]);
    expect(saved[0]!.name).toMatch(new RegExp(`^${name}-\\d{4}-\\d{2}-\\d{2}\\.xlsx$`, 'u'));
    expect(saved[0]!.blob.type).toBe(XLSX_TYPE);
    const sheet = strFromU8(unzipSync(new Uint8Array(await saved[0]!.blob.arrayBuffer()))['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain(`<t xml:space="preserve">${start}</t>`);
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

  it('« Exporter » › « Fichier CSV » on Débiteurs: the same list, as text (22/12/2026)', async () => {
    openAs('hb', '/debiteurs');
    // One button, two files (22/12/2026).
    expect(await screen.findAllByRole('button', { name: /^Exporter/u }, { timeout: 5000 })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Exporter' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Fichier CSV' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(asked).toEqual(['POST /api/cases/export?creditor=all&status=all&age=all&officer=all&format=csv']);
    expect(saved[0]!.name).toMatch(/^debiteurs-\d{4}-\d{2}-\d{2}\.csv$/u);
    expect(await saved[0]!.text).toMatch(/^\uFEFF?"?Référence/u);
    expect(auditEntries()[0]?.what).toMatch('Export des débiteurs');
  });

  it('keeps the search of Débiteurs in the body, never in the URL', async () => {
    openAs('ad', '/debiteurs');
    await userEvent.type(await screen.findByPlaceholderText('Débiteur, SIRET, n° de facture…'), 'Bâtiplus');
    await new Promise((resolve) => setTimeout(resolve, 300));
    await userEvent.click(screen.getByRole('button', { name: 'Exporter' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Fichier Excel' }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(asked[0]).not.toMatch(/tiplus/iu);
    const sheet = strFromU8(unzipSync(new Uint8Array(await saved[0]!.blob.arrayBuffer()))['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('Bâtiplus');
    expect(sheet.match(/<row /gu)).toHaveLength(2);
  });
});
