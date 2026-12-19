import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { XLSX_TYPE } from '@legarec/contracts';
import { unzipSync } from 'fflate';
import { startApp, type TestApp } from '../../../test/app';

/** Exports of the lists (tableau de bord, Débiteurs, Rapports, Équipe): what the list shows to whoever asks, nothing more. */
let test: TestApp;
let references: Record<'ofA' | 'ofB' | 'unassigned' | 'ofDirector', string>;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;

beforeAll(async () => {
  test = await startApp();
  const { cases } = test.s;
  const found = await rows<{ id: string; reference: string }>('SELECT id, reference FROM cases WHERE id = ANY ($1::uuid[])', [Object.values(cases)]);
  const of = (id: string) => found.find((row) => row.id === id)!.reference;
  references = { ofA: of(cases.ofA), ofB: of(cases.ofB), unassigned: of(cases.unassigned), ofDirector: of(cases.ofDirector) };
});
afterAll(() => test.stop());

const decode = (body: unknown) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(body as Uint8Array);
const exportCases = (as: string, body: unknown = { query: '' }, filters = 'creditor=all&status=all&officer=all&format=csv') =>
  test.call('POST', `/staff/cases/export?${filters}`, { as, body });
const lastAudit = async (action: string) =>
  (
    await rows<{ actor_id: string; params: Record<string, unknown> }>(
      'SELECT actor_id, params FROM audit_log WHERE action = $1 ORDER BY occurred_at DESC LIMIT 1',
      [action],
    )
  )[0];

describe('Débiteurs', () => {
  it('is a CSV in UTF-8 with a BOM, cells split by ;, under a neutral name', async () => {
    const answer = await exportCases('director');
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-type')).toMatch(/^text\/csv; charset=utf-8/u);
    expect(answer.headers.get('content-disposition')).toMatch(/^attachment; filename="debiteurs-\d{4}-\d{2}-\d{2}\.csv"$/u);
    const bytes = answer.body as Uint8Array;
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const [header] = decode(bytes).slice(1).split('\r\n');
    expect(header).toBe('Référence;Débiteur;Identifiant;Créancier;Factures;Montant dû (€);Jours de retard;Statut;Prochaine action;Échéance;Gestionnaire');
  });

  it.each([
    ['director', ['ofA', 'ofB', 'unassigned', 'ofDirector']],
    ['manager', ['ofA', 'ofB', 'unassigned']],
    ['officerA', ['ofA']],
    ['officerB', ['ofB']],
  ] as const)('holds for %s the cases of their list, and those only', async (as, expected) => {
    const answer = await exportCases(as);
    expect(answer.status).toBe(200);
    const text = decode(answer.body);
    for (const [name, reference] of Object.entries(references)) expect(text.includes(reference), name).toBe((expected as readonly string[]).includes(name));
  });

  it('follows the search of the screen, sent in the body', async () => {
    const text = decode((await exportCases('director', { query: references.ofB })).body);
    expect(text).toContain(references.ofB);
    expect(text).not.toContain(references.ofA);
  });

  it('is written in the audit log, without any name', async () => {
    await exportCases('officerA');
    expect(await lastAudit('CASES_EXPORTED')).toEqual({ actor_id: test.s.officerA, params: { count: 1 } });
  });

  it.each(['partnerA', 'debtorA'])('is refused to %s', async (as) => {
    expect((await exportCases(as)).status).toBe(403);
  });

  it('is given to the Developer, without any delegation, every case included (19/12/2026)', async () => {
    const answer = await exportCases('developerAlone');
    expect(answer.status).toBe(200);
    expect(decode(answer.body)).toContain(references.ofDirector);
    expect((await lastAudit('CASES_EXPORTED'))?.actor_id).toBe(test.s.developer);
  });
});

describe('tableau de bord, Rapports, Équipe, journal de l’IA', () => {
  // The Developer has the rights of the Director on each (19/12/2026).
  it.each([
    ['/staff/dashboard/export?creditor=all&period=year', 'tableau-de-bord', 'DASHBOARD_EXPORTED', ['director', 'manager', 'officerA', 'developer']],
    ['/staff/reports/export?creditor=all&period=quarter', 'rapports', 'REPORTS_EXPORTED', ['director', 'manager', 'officerA', 'developer']],
    ['/staff/team/export?period=week', 'equipe', 'TEAM_EXPORTED', ['director', 'manager', 'developer']],
    ['/staff/ai/journal/export', 'journal-ia', 'AI_JOURNAL_EXPORTED', ['director', 'developer']],
  ] as const)('%s: an Excel file for whoever reads the list, written in the audit log', async (path, name, action, allowed) => {
    for (const as of ['director', 'manager', 'officerA', 'developer', 'partnerA']) {
      const answer = await test.call('GET', path, { as });
      if (!(allowed as readonly string[]).includes(as)) {
        expect(answer.status, as).toBe(403);
        continue;
      }
      expect(answer.status, as).toBe(200);
      expect(answer.headers.get('content-disposition')).toMatch(new RegExp(`^attachment; filename="${name}-\\d{4}-\\d{2}-\\d{2}\\.xlsx"$`, 'u'));
      expect(answer.headers.get('content-type')).toBe(XLSX_TYPE);
      expect(Object.keys(unzipSync(answer.body as Uint8Array))).toContain('xl/worksheets/sheet1.xml');
      expect((await lastAudit(action))?.actor_id).toBe(test.s[as as 'director']);
    }
  });

  it('gives the officer only the creditors of their own cases', async () => {
    const names = await rows<{ id: string; name: string }>('SELECT id, name FROM creditors WHERE id = ANY ($1::uuid[])', [
      [test.s.creditorA, test.s.creditorB],
    ]);
    const text = decode((await test.call('GET', '/staff/dashboard/export?creditor=all&period=month&format=csv', { as: 'officerA' })).body);
    const block = text.slice(text.indexOf('Créanciers'), text.indexOf('Débiteurs à suivre'));
    expect(block).toContain(names.find((row) => row.id === test.s.creditorA)!.name);
    expect(block).not.toContain(names.find((row) => row.id === test.s.creditorB)!.name);
  });

  it('gives the CSV with format=csv: UTF-8 with a BOM, under a neutral name', async () => {
    const answer = await test.call('GET', '/staff/team/export?period=week&format=csv', { as: 'director' });
    expect(answer.headers.get('content-disposition')).toMatch(/^attachment; filename="equipe-\d{4}-\d{2}-\d{2}\.csv"$/u);
    expect(decode(answer.body).startsWith('\ufeff')).toBe(true);
  });

  it('refuses a period the screen does not have', async () => {
    expect((await test.call('GET', '/staff/team/export?period=year', { as: 'director' })).status).toBe(422);
  });
});
