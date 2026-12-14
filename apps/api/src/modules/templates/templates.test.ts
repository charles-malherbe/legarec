import { templateCreated, templateDetail, templateDraft, templateRender, templatesData } from '@legarec/contracts';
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
/** The preview the espace shows (13/12/2026): rendered by the API with Handlebars. */
const render = async (as: string, id: string, query = '') => {
  const answer = await call(as, 'GET', `/${id}/render${query}`);
  return { status: answer.status, body: answer.status === 200 ? templateRender.parse(answer.body) : null };
};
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
    // A text message is a Handlebars file too (14/12/2026).
    expect(await detail('officerA', 'sms')).toMatchObject({ fileName: 'relance-sms-j-21-v1.hbs' });
  });

  it('a file is checked, submitted, then published by the Director: the version before is archived', async () => {
    expect((await call('officerA', 'POST', '/demeure/import', { source: SOURCE(), fileName: 'demeure.hbs' })).status).toBe(403);
    // A Handlebars file (14/12/2026), checked by its content and kept under the name it came with.
    expect((await detail('manager', 'demeure')).fileName).toBe('mise-en-demeure-v1.hbs');
    expect((await call('manager', 'POST', '/demeure/import', { source: SOURCE(), fileName: 'demeure.hbs' })).status).toBe(204);
    const imported = await detail('manager', 'demeure');
    // With its text (14/12/2026), corrected in the editor of the espace.
    expect(imported).toMatchObject({ status: 'IMPORTED', pending: { fileName: 'demeure.hbs', accepted: true, source: SOURCE() } });
    // The file waiting is previewed as it would leave, by whoever reads the template.
    const waiting = await render('officerA', 'demeure', '?version=pending');
    expect(waiting.body?.html).toContain('nous revenons vers vous');
    expect(waiting.body?.html).not.toContain('{{');
    expect((await render('officerA', 'demeure')).body?.html).not.toContain('nous revenons vers vous');
    // Not before it is submitted, and not by the manager without the delegation.
    expect((await call('director', 'POST', '/demeure/review', { approved: true })).status).toBe(409);
    expect((await call('manager', 'POST', '/demeure/submit', { acknowledged: true })).status).toBe(204);
    expect((await call('manager', 'POST', '/demeure/import', { source: SOURCE(), fileName: 'autre.html' })).status).toBe(409);
    expect((await call('managerAlone', 'POST', '/demeure/review', { approved: true })).status).toBe(403);
    expect((await call('director', 'POST', '/demeure/review', { approved: true })).status).toBe(204);
    const published = await detail('officerA', 'demeure');
    expect(published).toMatchObject({ version: 2, status: 'PUBLISHED', pending: null, author: 'Remi Test', fileName: 'mise-en-demeure-v2.hbs' });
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
    expect(await detail('manager', 'demeure')).toMatchObject({ status: 'RESTORED', pending: { fileName: 'mise-en-demeure-v1.hbs' } });
  });

  it('a file refused by the checks is never submitted; « Annuler », then « Annuler » again', async () => {
    expect((await call('director', 'POST', '/ferme/import', { source: '<p><script>alert(1)</script></p>', fileName: 'ferme.html' })).status).toBe(204);
    expect((await detail('director', 'ferme')).pending).toMatchObject({ accepted: false });
    // A file refused is never rendered.
    expect((await render('director', 'ferme', '?version=pending')).status).toBe(404);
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
    expect(seen.pending).toMatchObject({ accepted: false });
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
      expect(shown.body).toContain('Nous intervenons en qualité de mandataire de la société {{creancier.nom}}.');
      expect(checkTemplate({ ...TEMPLATE_CATALOGUE.find((item) => item.id === id)!, block: shown.block }, shown.source).accepted).toBe(true);
    }
  });

  it('refuses a file beyond 500 Ko', async () => {
    expect((await call('director', 'POST', '/amiable/import', { source: 'x'.repeat(500_001), fileName: 'gros.html' })).status).toBe(413);
  });

  it('keeps one version in force per template', async () => {
    expect(await rows("SELECT count(*)::int AS n FROM template_versions WHERE state = 'PUBLISHED'")).toEqual([{ n: 1 }]);
  });

  it('a template added by the firm starts in brackets, follows the same validation, and is removed with its versions kept (13/12/2026)', async () => {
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
    // Hidden first: kept, out of the choices; its removal takes it out of the hidden ones too.
    expect((await call('manager', 'POST', `/${id}/hide`)).status).toBe(204);
    expect(templatesData.parse((await call('officerA', 'GET', '')).body).items.find((item) => item.id === id)).toMatchObject({
      hidden: true,
      whileHidden: null,
    });
    // Removed by whoever validates templates; one of the catalogue never (question 290), it is hidden.
    expect((await call('director', 'DELETE', '/amiable')).status).toBe(409);
    expect((await call('director', 'DELETE', '/fac-forfait')).body).toEqual({ code: 'TEMPLATE_BUILT_IN' });
    expect((await call('director', 'DELETE', '/inconnu')).status).toBe(404);
    expect((await call('officerA', 'DELETE', `/${id}`)).status).toBe(403);
    expect((await call('managerAlone', 'DELETE', `/${id}`)).status).toBe(403);
    expect((await call('manager', 'DELETE', `/${id}`)).status).toBe(204);
    expect((await call('manager', 'DELETE', `/${id}`)).status).toBe(404);
    expect((await call('officerA', 'GET', `/${id}`)).status).toBe(404);
    expect((await call('director', 'POST', `/${id}/show`)).status).toBe(404);
    expect(templatesData.parse((await call('officerA', 'GET', '')).body).items.some((item) => item.id === id)).toBe(false);
    // Logically: its version stays, cancelled while it waited for validation; it is hidden no more.
    expect(await rows('SELECT state FROM template_versions WHERE template_code = $1', [id])).toEqual([{ state: 'CANCELLED' }]);
    expect(await rows('SELECT code FROM hidden_templates WHERE code = $1', [id])).toEqual([]);
    expect(await rows('SELECT removed_by = $2 AS by_manager FROM custom_templates WHERE code = $1', [id, test.s.manager])).toEqual([{ by_manager: true }]);
    // Said in the audit log without content: neither name nor text.
    expect(await rows("SELECT action, entity_type, params FROM audit_log WHERE action IN ('TEMPLATE_ADDED', 'TEMPLATE_REMOVED') ORDER BY occurred_at")).toEqual(
      [
        { action: 'TEMPLATE_ADDED', entity_type: 'custom_template', params: {} },
        { action: 'TEMPLATE_REMOVED', entity_type: 'custom_template', params: {} },
      ],
    );
    // Its name is free again.
    expect((await call('director', 'POST', '', { name: 'Relance après appel', kind: 'SMS' })).status).toBe(200);
  });
  it('hides any template, those a mandatory sending needs too, and shows it again (question 290)', async () => {
    const item = async (id: string) => templatesData.parse((await call('officerA', 'GET', '')).body).items.find((entry) => entry.id === id);
    expect(await item('fac-forfait')).toMatchObject({ category: 'BILLING', hidden: false, whileHidden: null });
    expect((await item('fac-com'))?.whileHidden).toContain('reversements');
    expect((await item('demeure'))?.whileHidden).toContain('Rédiger un courrier');
    expect((await item('amiable'))?.whileHidden).toContain('relances automatiques');
    // Whoever validates templates.
    expect((await call('officerA', 'POST', '/fac-forfait/hide')).status).toBe(403);
    expect((await call('director', 'POST', '/inconnu/hide')).status).toBe(404);
    expect((await call('manager', 'POST', '/fac-forfait/hide')).status).toBe(204);
    expect((await call('manager', 'POST', '/fac-forfait/hide')).status).toBe(409);
    expect((await call('director', 'POST', '/amiable/hide')).status).toBe(204);
    expect((await call('director', 'POST', '/fac-com/hide')).status).toBe(204);
    expect((await call('director', 'POST', '/demeure/hide')).status).toBe(204);
    expect(await item('fac-forfait')).toMatchObject({ hidden: true });
    expect(await item('fac-com')).toMatchObject({ hidden: true });
    expect((await detail('officerA', 'fac-forfait')).hidden).toBe(true);
    // Shown again: as it was, and said in the audit log.
    expect((await call('director', 'POST', '/fac-forfait/show')).status).toBe(204);
    expect((await call('director', 'POST', '/fac-forfait/show')).status).toBe(409);
    for (const code of ['amiable', 'fac-com', 'demeure']) expect((await call('director', 'POST', `/${code}/show`)).status).toBe(204);
    expect(await item('fac-forfait')).toMatchObject({ hidden: false });
    expect(await rows("SELECT action FROM audit_log WHERE action IN ('TEMPLATE_HIDDEN', 'TEMPLATE_SHOWN') ORDER BY occurred_at")).toEqual([
      // The template of the firm, hidden then removed in the test above.
      { action: 'TEMPLATE_HIDDEN' },
      ...Array.from({ length: 4 }, () => ({ action: 'TEMPLATE_HIDDEN' })),
      ...Array.from({ length: 4 }, () => ({ action: 'TEMPLATE_SHOWN' })),
    ]);
    // PostgreSQL holds the list too, whoever writes.
    await expect(rows("INSERT INTO hidden_templates (code, hidden_by) VALUES ('inconnu', $1)", [test.s.manager])).rejects.toThrow(/check/u);
  });

  describe('preview rendered with Handlebars (13/12/2026)', () => {
    it('renders a letter in the page of its PDF, with the example asked, as it would leave', async () => {
      const letter = await render('officerA', 'amiable');
      expect(letter.status).toBe(200);
      expect(letter.body?.html).toMatch(/^<!doctype html>/iu);
      expect(letter.body?.html).toContain('Bâtiplus SAS');
      expect(letter.body?.html).not.toContain('{{');
      expect(letter.body?.subject).not.toContain('{{');
      expect(letter.body?.segments).toEqual([]);
      const other = await render('officerA', 'amiable', '?sample=gh');
      expect(other.body?.html).toContain('Groupe Hélio');
      expect(other.body?.html).not.toContain('Bâtiplus SAS');
    });

    it('marks each value filled in with its field, never inside a tag', async () => {
      const marked = await render('officerA', 'amiable', '?highlight=1');
      expect(marked.body?.html).toContain('<mark class="champ" title="{{debiteur.raison_sociale}}">Bâtiplus SAS</mark>');
      expect(marked.body?.html).not.toMatch(/[-]/u);
      // A tag keeps its attributes whole: no mark between its brackets.
      expect(marked.body?.html).not.toMatch(/<[^>]*<mark/u);
      expect((await render('officerA', 'amiable')).body?.html).not.toContain('<mark');
    });

    it('renders an e-mail as it is sent, and a text message in segments, each value with its field', async () => {
      const email = await render('officerA', 'relance-email-1');
      expect(email.status).toBe(200);
      expect(email.body?.subject.length).toBeGreaterThan(0);
      expect(email.body?.subject).not.toContain('{{');
      expect(email.body?.html).toContain('Bâtiplus SAS');
      const sms = await render('officerA', 'sms', '?highlight=1');
      expect(sms.status).toBe(200);
      expect(sms.body?.html).toBe('');
      expect(sms.body?.segments.map((segment) => segment.text).join('')).toContain('STOP : répondez STOP');
      expect(sms.body?.segments).toContainEqual({ text: 'Matériaux Delta', field: 'creancier.nom' });
    });

    it('reads conditions and loops of an imported file, as Handlebars does when it leaves', async () => {
      const source = sourceOf(TEMPLATE_CATALOGUE.find((item) => item.id === 'rappel')!).replace(
        '</body>',
        '  <p>{{#if debiteur.siret}}SIRET {{debiteur.siret}}{{else}}Sans SIRET{{/if}} · {{#each creance.factures}}[{{facture.numero}}]{{/each}}</p>\n</body>',
      );
      expect(checkTemplate({ ...TEMPLATE_CATALOGUE.find((item) => item.id === 'rappel')!, block: 'mentions_recouvrement' }, source).accepted).toBe(true);
      expect((await call('director', 'POST', '/rappel/import', { source, fileName: 'rappel.html' })).status).toBe(204);
      const waiting = await render('officerA', 'rappel', '?version=pending');
      expect(waiting.body?.html).toContain('SIRET 512 384 920 00027');
      expect(waiting.body?.html).not.toContain('Sans SIRET');
      expect(waiting.body?.html).toContain('[F-2026-0712][F-2026-0745][F-2026-0790]');
      expect(waiting.body?.html).not.toContain('{{');
      expect((await call('director', 'DELETE', '/rappel/import')).status).toBe(204);
    });

    it('renders an invoice, a quote and a contract as their PDF prints them, the example as an issued document (13/12/2026)', async () => {
      const invoice = await render('officerA', 'fac-com', '?highlight=1');
      expect(invoice.status).toBe(200);
      expect(invoice.body?.html).toMatch(/^<!doctype html>/iu);
      expect(invoice.body?.html).toContain('<img class="logo" src="data:image/png;base64,');
      expect(invoice.body?.html).toContain('<mark class="champ" title="{{designation}}">Commission de recouvrement</mark>');
      expect(invoice.body?.html).toContain('<mark class="champ" title="{{client.nom}}">Matériaux Delta</mark>');
      expect(invoice.body?.html).toContain('Commission sur les sommes encaissées pour votre compte');
      expect(invoice.body?.html).not.toContain('{{#');
      const typed = await render('officerA', 'fac-frais', '?sample=gh');
      expect(typed.body?.html).toContain('Médiatel');
      expect(typed.body?.html).not.toContain('Commission sur les sommes encaissées');
      expect(typed.body?.html).toContain('Paiement à 30 jours, par virement ou par chèque.');
      const quote = await render('officerA', 'dev-amiable');
      expect(quote.body?.html).toContain('Bon pour accord, pour le client');
      expect(quote.body?.html).toContain('Valable jusqu’au');
      const contract = await render('officerA', 'con-convention');
      expect(contract.body?.html).toContain('Objet</b> : Convention de recouvrement amiable entre');
      expect(contract.body?.html).toContain('frais d’ouverture de 15 € HT par dossier');
    });

    it('checks the lines and the mentions of an invoice at its import, then previews the file waiting', async () => {
      const invoice = sourceOf(TEMPLATE_CATALOGUE.find((item) => item.id === 'fac-forfait')!);
      const outside = invoice.replace('<h2>Détail</h2>', '<h2>Détail : {{designation}}</h2>');
      expect((await call('director', 'POST', '/fac-forfait/import', { source: outside, fileName: 'forfait.html' })).status).toBe(204);
      expect((await detail('director', 'fac-forfait')).pending).toMatchObject({
        accepted: false,
        checks: expect.arrayContaining([expect.objectContaining({ label: expect.stringMatching(/^Champ de liste hors de sa boucle, ligne \d+$/u) })]),
      });
      const unmentioned = invoice.replace('{{> mentions_facture}}', '');
      expect((await call('director', 'POST', '/fac-forfait/import', { source: unmentioned, fileName: 'forfait.html' })).status).toBe(204);
      expect((await detail('director', 'fac-forfait')).pending?.checks).toContainEqual(
        expect.objectContaining({ label: 'Bloc imposé absent', detail: expect.stringContaining('{{> mentions_facture}}') }),
      );
      const changed = invoice.replace('<h2>Détail</h2>', '<h2>Détail de la prestation</h2>');
      expect((await call('director', 'POST', '/fac-forfait/import', { source: changed, fileName: 'forfait.html' })).status).toBe(204);
      expect((await render('officerA', 'fac-forfait', '?version=pending')).body?.html).toContain('<h2>Détail de la prestation</h2>');
      expect((await render('officerA', 'fac-forfait')).body?.html).not.toContain('<h2>Détail de la prestation</h2>');
      expect((await call('director', 'DELETE', '/fac-forfait/import')).status).toBe(204);
    });

    it('refuses what it cannot preview: an unknown example, version or template', async () => {
      expect((await call('officerA', 'GET', '/amiable/render?sample=inconnu')).status).toBe(422);
      expect((await call('officerA', 'GET', '/amiable/render?version=99')).status).toBe(404);
      expect((await call('officerA', 'GET', '/amiable/render?version=pending')).status).toBe(404);
      expect((await call('officerA', 'GET', '/inconnu/render')).status).toBe(404);
    });
  });

  it('checks and renders the text of the editor as an import, and keeps nothing (14/12/2026)', async () => {
    const draft = async (as: string, source: string, extra: object = {}, id = 'rappel') => {
      const answer = await call(as, 'POST', `/${id}/draft`, { source, sample: 'bp', highlight: false, ...extra });
      return { status: answer.status, body: answer.status === 200 ? templateDraft.parse(answer.body) : null };
    };
    const source = sourceOf(TEMPLATE_CATALOGUE.find((item) => item.id === 'rappel')!).replace('<p>', '<p>Texte écrit dans l’espace. ');
    const accepted = await draft('manager', source);
    expect(accepted.status).toBe(200);
    expect(accepted.body?.accepted).toBe(true);
    expect(accepted.body?.checks.filter((check) => check.level === 'ERROR')).toEqual([]);
    expect(accepted.body?.render?.html).toContain('Texte écrit dans l’espace');
    // Refused: the same report as an import, and no preview.
    const refused = await draft('manager', `${source}<p>{{dossier.inconnu}}</p>`);
    expect(refused.body).toMatchObject({ accepted: false, render: null });
    expect(refused.body?.checks[0]).toMatchObject({ level: 'ERROR', label: expect.stringMatching(/^Champ inconnu, ligne \d+$/u) });
    // A field of the invoice read from inside the loop over its lines, with @root.
    const invoice = sourceOf(TEMPLATE_CATALOGUE.find((item) => item.id === 'fac-forfait')!);
    expect(invoice).toContain('{{designation}}');
    const billed = await draft('manager', invoice.replace('{{designation}}', '{{designation}} pour {{@root.client.nom}}'), {}, 'fac-forfait');
    expect(billed.body?.accepted).toBe(true);
    expect(billed.body?.render?.html).toMatch(/ pour [^<\s]/u);
    // Nothing kept: the template has no file waiting.
    expect((await detail('manager', 'rappel')).pending).toBeNull();
    // By whoever imports templates; too large, or an unknown example, refused.
    expect((await draft('officerA', source)).status).toBe(403);
    expect((await draft('manager', 'x'.repeat(500_001))).status).toBe(413);
    expect((await draft('manager', source, { sample: 'zz' })).status).toBe(422);
    expect((await call('manager', 'POST', '/inconnu/draft', { source, sample: 'bp', highlight: false })).status).toBe(404);
  });
});
