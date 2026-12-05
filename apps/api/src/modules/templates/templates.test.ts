import { templateCreated, templateDetail, templatesData } from '@legarec/contracts';
import { sourceOf, TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
import { checkTemplate } from '@legarec/contracts/templateCheck';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff/templates${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const detail = async (as: string, id: string) => templateDetail.parse((await call(as, 'GET', `/${id}`)).body);
/** The source of the catalogue, its first words changed: what the checks accept. */
const SOURCE = () =>
  sourceOf(TEMPLATE_CATALOGUE.find((item) => item.id === 'demeure')!).replace('Madame, Monsieur,', 'Madame, Monsieur, nous revenons vers vous.');

beforeAll(async () => {
  test = await startApp();
});
afterAll(() => test.stop());

describe('templates', () => {
  it('are those of the catalogue until a version is published here', async () => {
    const list = templatesData.parse((await call('officerA', 'GET', '')).body);
    expect(list.items.map((item) => item.id)).toContain('amiable');
    expect(await detail('officerA', 'amiable')).toMatchObject({
      version: 1,
      status: 'PUBLISHED',
      pending: null,
      canImport: false,
      canValidate: false,
      author: 'Legarec',
    });
    expect((await call('officerA', 'GET', '/inconnu')).status).toBe(404);
  });

  it('a file is checked, submitted, then published by the Director: the version before is archived', async () => {
    expect((await call('officerA', 'POST', '/demeure/import', { source: SOURCE(), fileName: 'demeure.html' })).status).toBe(403);
    expect((await call('manager', 'POST', '/demeure/import', { source: SOURCE(), fileName: 'demeure.html' })).status).toBe(204);
    const imported = await detail('manager', 'demeure');
    expect(imported).toMatchObject({ status: 'IMPORTED', pending: { fileName: 'demeure.html', accepted: true } });
    expect(imported.pending?.previewHtml).not.toContain('{{');
    // Not before it is submitted, and not by the manager without the delegation.
    expect((await call('director', 'POST', '/demeure/review', { approved: true })).status).toBe(409);
    expect((await call('manager', 'POST', '/demeure/submit', { acknowledged: true })).status).toBe(204);
    expect((await call('manager', 'POST', '/demeure/import', { source: SOURCE(), fileName: 'autre.html' })).status).toBe(409);
    expect((await call('managerAlone', 'POST', '/demeure/review', { approved: true })).status).toBe(403);
    expect((await call('director', 'POST', '/demeure/review', { approved: true })).status).toBe(204);
    const published = await detail('officerA', 'demeure');
    expect(published).toMatchObject({ version: 2, status: 'PUBLISHED', pending: null, author: 'Remi Test' });
    expect(published.body).toContain('nous revenons vers vous');
    expect(published.versions.map((version) => [version.number, version.state])).toEqual([
      [2, 'PUBLISHED'],
      [1, 'ARCHIVED'],
    ]);
    expect(await rows("SELECT action FROM audit_log WHERE action IN ('TEMPLATE_IMPORTED', 'TEMPLATE_PUBLISHED') ORDER BY occurred_at")).toEqual([
      { action: 'TEMPLATE_IMPORTED' },
      { action: 'TEMPLATE_PUBLISHED' },
    ]);
    // The version of before comes back as a new one, validated as any other.
    expect((await call('manager', 'POST', '/demeure/restore', { version: 1 })).status).toBe(204);
    expect((await detail('manager', 'demeure')).status).toBe('RESTORED');
  });

  it('a file refused by the checks is never submitted; « Annuler », then « Annuler » again', async () => {
    expect((await call('director', 'POST', '/ferme/import', { source: '<p><script>alert(1)</script></p>', fileName: 'ferme.html' })).status).toBe(204);
    expect((await detail('director', 'ferme')).pending).toMatchObject({ accepted: false, previewHtml: '' });
    expect((await call('director', 'POST', '/ferme/submit', { acknowledged: true })).status).toBe(409);
    expect((await call('director', 'DELETE', '/ferme/import')).status).toBe(204);
    expect((await detail('director', 'ferme')).status).toBe('PUBLISHED');
    expect((await call('director', 'POST', '/ferme/import/undo')).status).toBe(204);
    expect((await detail('director', 'ferme')).status).toBe('IMPORTED');
    expect((await call('director', 'POST', '/ferme/import/undo')).status).toBe(404);
  });

  it('hides no markup in a comment, and keeps a long report short', async () => {
    const hidden = SOURCE().replace('</body>', '{{!-- <script>alert(1)</script><meta http-equiv="refresh" content="0"> --}}\n</body>');
    expect((await call('director', 'POST', '/attestation/import', { source: hidden, fileName: 'a.html' })).status).toBe(204);
    const seen = await detail('director', 'attestation');
    expect(seen.pending).toMatchObject({ accepted: false, previewHtml: '' });
    expect(seen.pending?.checks.some((check) => check.label.startsWith('Commentaire refusé'))).toBe(true);
    const many = SOURCE().replace('</body>', `${Array.from({ length: 300 }, (_, index) => `{{inconnu.champ${index}}}`).join(' ')}\n</body>`);
    expect((await call('director', 'POST', '/attestation/import', { source: many, fileName: 'b.html' })).status).toBe(204);
    const report = (await detail('director', 'attestation')).pending!;
    expect(report.accepted).toBe(false);
    expect(report.checks.length).toBeLessThanOrEqual(31);
    expect(report.checks.at(-1)?.label).toMatch(/^Et \d+ autres points$/u);
    expect(await rows("SELECT entity_type FROM audit_log WHERE action = 'TEMPLATE_IMPORTED' LIMIT 1")).toEqual([{ entity_type: 'template_version' }]);
  });

  it('shows the three reminders by e-mail, their own text accepted by the checks of an import', async () => {
    const list = templatesData.parse((await call('officerA', 'GET', '')).body);
    for (const level of [1, 2, 3]) {
      const id = `relance-email-${level}`;
      expect(list.items.find((item) => item.id === id)).toMatchObject({ name: `Relance e-mail niveau ${level}`, channel: 'E-mail', custom: false });
      const shown = await detail('officerA', id);
      expect(shown).toMatchObject({ kind: 'EMAIL', status: 'PUBLISHED', block: 'mentions_recouvrement' });
      expect(shown.body).toContain('Nous intervenons en qualité de mandataire de la société {creancier.nom}.');
      expect(checkTemplate({ ...TEMPLATE_CATALOGUE.find((item) => item.id === id)!, block: shown.block }, shown.source).accepted).toBe(true);
    }
  });

  it('refuses a file beyond 500 Ko', async () => {
    expect((await call('director', 'POST', '/amiable/import', { source: 'x'.repeat(500_001), fileName: 'gros.html' })).status).toBe(413);
  });

  it('keeps one version in force per template', async () => {
    expect(await rows("SELECT count(*)::int AS n FROM template_versions WHERE state = 'PUBLISHED'")).toEqual([{ n: 1 }]);
  });

  it('a template added by the firm starts in brackets, follows the same validation, and is removed with its versions kept', async () => {
    expect((await call('officerA', 'POST', '', { name: 'Relance après appel', kind: 'LETTER' })).status).toBe(403);
    const created = await call('manager', 'POST', '', { name: 'Relance après appel', kind: 'LETTER' });
    expect(created.status).toBe(200);
    const { id } = templateCreated.parse(created.body);
    expect(id).toMatch(/^perso-[0-9a-f]{12}$/u);
    // Two templates in service never share a name, nor one of the catalogue.
    expect((await call('director', 'POST', '', { name: 'relance après appel', kind: 'EMAIL' })).status).toBe(409);
    expect((await call('director', 'POST', '', { name: 'Mise en demeure', kind: 'LETTER' })).status).toBe(409);
    const list = templatesData.parse((await call('officerA', 'GET', '')).body);
    expect(list.items.find((item) => item.id === id)).toMatchObject({ name: 'Relance après appel', channel: 'Courrier', category: 'COLLECTION', custom: true });
    expect(list.items.find((item) => item.id === 'amiable')).toMatchObject({ custom: false });
    const fresh = await detail('officerA', id);
    expect(fresh).toMatchObject({ kind: 'LETTER', version: 1, status: 'PUBLISHED', usedBy: 'Modèle ajouté par le cabinet' });
    expect(fresh.body).toContain('[TEXTE DU MODÈLE À IMPORTER]');
    const source = fresh.source.replace('[TEXTE DU MODÈLE À IMPORTER]', 'Nous faisons suite à notre appel.');
    expect((await call('manager', 'POST', `/${id}/import`, { source, fileName: 'appel.html' })).status).toBe(204);
    expect((await detail('manager', id)).pending).toMatchObject({ accepted: true });
    expect((await call('manager', 'POST', `/${id}/submit`, { acknowledged: true })).status).toBe(204);
    // Removed: by whoever validates templates; a template of the reminders or a mandatory one never.
    expect((await call('director', 'DELETE', '/amiable')).status).toBe(409);
    expect((await call('director', 'DELETE', '/amiable')).body).toEqual({ code: 'TEMPLATE_AUTOMATED' });
    expect((await call('director', 'DELETE', '/fac-com')).body).toEqual({ code: 'TEMPLATE_REQUIRED' });
    expect((await call('officerA', 'DELETE', `/${id}`)).status).toBe(403);
    expect((await call('manager', 'DELETE', `/${id}`)).status).toBe(204);
    expect((await call('manager', 'DELETE', `/${id}`)).status).toBe(404);
    expect((await call('officerA', 'GET', `/${id}`)).status).toBe(404);
    expect(templatesData.parse((await call('officerA', 'GET', '')).body).items.some((item) => item.id === id)).toBe(false);
    expect(await rows('SELECT state FROM template_versions WHERE template_code = $1', [id])).toEqual([{ state: 'CANCELLED' }]);
    expect(await rows("SELECT action FROM audit_log WHERE action IN ('TEMPLATE_ADDED', 'TEMPLATE_REMOVED') ORDER BY occurred_at")).toEqual([
      { action: 'TEMPLATE_ADDED' },
      { action: 'TEMPLATE_REMOVED' },
    ]);
    // Its name is free again.
    expect((await call('director', 'POST', '', { name: 'Relance après appel', kind: 'SMS' })).status).toBe(200);
  });
  it('hides any template but those a mandatory sending needs, and shows it again (05/12/2026)', async () => {
    const item = async (id: string) => templatesData.parse((await call('officerA', 'GET', '')).body).items.find((entry) => entry.id === id);
    expect(await item('fac-forfait')).toMatchObject({ category: 'BILLING', hideable: true, hidden: false, removable: true, kept: null });
    expect(await item('fac-com')).toMatchObject({ hideable: false, hidden: false, removable: false });
    expect((await item('demeure'))?.kept).toContain('Indispensable');
    expect(await item('amiable')).toMatchObject({ hideable: true, removable: false });
    expect((await item('amiable'))?.kept).toContain('relances automatiques');
    // Whoever validates templates; the monthly commission and the formal notice never.
    expect((await call('officerA', 'POST', '/fac-forfait/hide')).status).toBe(403);
    expect((await call('director', 'POST', '/fac-com/hide')).body).toEqual({ code: 'TEMPLATE_REQUIRED' });
    expect((await call('director', 'POST', '/demeure/hide')).status).toBe(409);
    expect((await call('director', 'POST', '/inconnu/hide')).status).toBe(404);
    expect((await call('manager', 'POST', '/fac-forfait/hide')).status).toBe(204);
    expect((await call('manager', 'POST', '/fac-forfait/hide')).status).toBe(409);
    expect((await call('director', 'POST', '/amiable/hide')).status).toBe(204);
    expect(await item('fac-forfait')).toMatchObject({ hidden: true });
    expect((await detail('officerA', 'fac-forfait')).hidden).toBe(true);
    // Shown again: as it was, and said in the audit log.
    expect((await call('director', 'POST', '/fac-forfait/show')).status).toBe(204);
    expect((await call('director', 'POST', '/fac-forfait/show')).status).toBe(409);
    expect((await call('director', 'POST', '/amiable/show')).status).toBe(204);
    expect(await item('fac-forfait')).toMatchObject({ hidden: false });
    expect(await rows("SELECT action FROM audit_log WHERE action IN ('TEMPLATE_HIDDEN', 'TEMPLATE_SHOWN') ORDER BY occurred_at")).toEqual([
      { action: 'TEMPLATE_HIDDEN' },
      { action: 'TEMPLATE_HIDDEN' },
      { action: 'TEMPLATE_SHOWN' },
      { action: 'TEMPLATE_SHOWN' },
    ]);
    // PostgreSQL holds the list too, whoever writes.
    await expect(rows("INSERT INTO hidden_templates (code, hidden_by) VALUES ('fac-com', $1)", [test.s.manager])).rejects.toThrow(/check/u);
  });

  it('removes a template of the catalogue used by hand only, logically, with its versions kept (05/12/2026)', async () => {
    const ids = async () => templatesData.parse((await call('officerA', 'GET', '')).body).items.map((entry) => entry.id);
    expect((await call('officerA', 'DELETE', '/dev-amiable')).status).toBe(403);
    expect((await call('director', 'DELETE', '/dev-amiable')).status).toBe(204);
    expect(await ids()).not.toContain('dev-amiable');
    expect((await call('officerA', 'GET', '/dev-amiable')).status).toBe(404);
    expect((await call('director', 'DELETE', '/dev-amiable')).status).toBe(404);
    expect((await call('director', 'POST', '/dev-amiable/hide')).status).toBe(404);
    // Said in the audit log without content: neither name nor text.
    expect(await rows("SELECT DISTINCT params FROM audit_log WHERE action = 'TEMPLATE_REMOVED'")).toEqual([{ params: {} }]);
    await expect(rows("INSERT INTO removed_templates (code, removed_by) VALUES ('amiable', $1)", [test.s.manager])).rejects.toThrow(/check/u);
  });
});
