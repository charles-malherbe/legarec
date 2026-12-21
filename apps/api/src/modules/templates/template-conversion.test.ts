import { templateDetail } from '@legarec/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { Database } from '../../platform/database/database';
import { convertLegacyTemplates, TEMPLATE_CONVERSION_JOB } from './template-conversion';

let test: TestApp;
let jobs: Database;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const convert = () => convertLegacyTemplates((work) => jobs.run({ kind: 'worker', job: TEMPLATE_CONVERSION_JOB }, work));
/** A version written in Handlebars before 15/12/2026, as the import of then kept it. */
const legacy = (code: string, source: string, state: 'PUBLISHED' | 'ARCHIVED' | 'WAITING', number: number | null) =>
  rows<{ id: string }>(
    `INSERT INTO template_versions (template_code, number, source, file_name, accepted, checks, has_warnings, state, imported_by, published_at, format)
     VALUES ($1, $2, $3, 'avant.hbs', true, '[]', false, $4, $5, CASE WHEN $2::int IS NULL THEN NULL ELSE now() END, 'hbs') RETURNING id`,
    [code, number, source, state, test.s.manager],
  ).then(([row]) => row!.id);

beforeAll(async () => {
  test = await startApp();
  jobs = new Database(test.database.url('jobs'));
});
afterAll(async () => {
  await jobs.close();
  await test.stop();
});

describe('the end of Handlebars for Paramètres › Modèles (15/12/2026)', () => {
  it('converts a version without condition nor loop into text, its state and its Handlebars kept', async () => {
    const source = `<!doctype html>
<html lang="fr"><head><style>p { margin: 0 }</style></head>
<body>
  {{> en_tete}}
  {{!-- Une note du cabinet --}}
  <p>Madame, Monsieur,</p>
  <p>Nous vous rappelons la somme de {{creance.total}}<br>due à {{creancier.nom}} &amp; associés.</p>
  {{> mentions_recouvrement}}
</body></html>`;
    const id = await legacy('amiable', source, 'PUBLISHED', 2);
    const sms = await legacy(
      'sms',
      '{{creancier.nom}} : suite à notre courrier {{dossier.premier_courrier_reference}} du {{dossier.premier_courrier_date}}, réglez {{creance.total}}. {{paiement.lien}}',
      'PUBLISHED',
      2,
    );
    expect(await convert()).toEqual({ converted: 2, archived: 0 });
    const [row] = await rows<{ source: string; format: string; legacy_source: string; conversion: string; state: string }>(
      'SELECT source, format, legacy_source, conversion, state FROM template_versions WHERE id = $1',
      [id],
    );
    expect(row).toMatchObject({ format: 'text', legacy_source: source, conversion: 'CONVERTED', state: 'PUBLISHED' });
    expect(JSON.parse(row!.source).zones.corps).toBe(
      'Madame, Monsieur,\n\nNous vous rappelons la somme de {{creance.total}}\ndue à {{creancier.nom}} & associés.',
    );
    expect(JSON.parse((await rows<{ source: string }>('SELECT source FROM template_versions WHERE id = $1', [sms]))[0]!.source)).toEqual({
      zones: {
        texte:
          '{{creancier.nom}} : suite à notre courrier {{dossier.premier_courrier_reference}} du {{dossier.premier_courrier_date}}, réglez {{creance.total}}. {{paiement.lien}}',
      },
    });
    // Shown in the espace as its zones, under the name of a text file.
    const shown = templateDetail.parse((await test.call('GET', '/staff/templates/amiable', { as: 'officerA' })).body);
    expect(shown).toMatchObject({ version: 2, fileName: 'relance-amiable-v2.txt' });
    expect(shown.zones.find((zone) => zone.name === 'corps')?.text).toContain('due à {{creancier.nom}} & associés.');
    expect(await rows("SELECT params FROM audit_log WHERE action = 'TEMPLATE_CONVERTED' AND entity_id = $1", [id])).toEqual([{ params: {} }]);
  });

  it('archives one with a condition or a loop, cancels one waiting, back to the catalogue, and tells each Director once', async () => {
    const shaped = '<p>{{#if debiteur.siret}}SIRET {{debiteur.siret}}{{else}}Sans SIRET{{/if}}</p>';
    const published = await legacy('ferme', shaped, 'PUBLISHED', 2);
    const waiting = await legacy('demeure', '<p>{{#each creance.factures}}{{facture.numero}}{{/each}}</p>', 'WAITING', null);
    const invoice = await legacy('fac-com', '{{> en_tete}}<p>Facture</p>', 'PUBLISHED', 2);
    expect(await convert()).toEqual({ converted: 0, archived: 3 });
    expect(
      await rows('SELECT id, state::text, format, conversion FROM template_versions WHERE id = ANY ($1::uuid[]) ORDER BY created_at', [
        [published, waiting, invoice],
      ]),
    ).toEqual([
      { id: published, state: 'ARCHIVED', format: 'hbs', conversion: 'ARCHIVED' },
      { id: waiting, state: 'CANCELLED', format: 'hbs', conversion: 'ARCHIVED' },
      { id: invoice, state: 'ARCHIVED', format: 'hbs', conversion: 'ARCHIVED' },
    ]);
    // The template is that of the catalogue again; the version archived cannot come back.
    const shown = templateDetail.parse((await test.call('GET', '/staff/templates/ferme', { as: 'officerA' })).body);
    expect(shown).toMatchObject({ version: 1, status: 'PUBLISHED' });
    const restored = await test.call('POST', '/staff/templates/ferme/restore', {
      as: 'manager',
      body: { version: 2 },
      headers: { 'idempotency-key': crypto.randomUUID() },
    });
    expect(restored).toMatchObject({ status: 409, body: { code: 'TEMPLATE_NOT_CONVERTIBLE' } });
    const told = await rows<{ user_id: string; kind: string }>("SELECT user_id, kind::text FROM notifications WHERE kind = 'TEMPLATES_ARCHIVED'");
    // Each Director in office, and each active Developer, copied (19/12/2026, « sans limite »).
    expect(told.map((row) => row.user_id).sort()).toEqual(
      (await rows<{ id: string }>("SELECT id FROM users WHERE role IN ('DIRECTOR', 'DEVELOPER') AND status = 'ACTIVE'")).map((row) => row.id).sort(),
    );
    expect(await rows("SELECT count(*)::int AS count FROM audit_log WHERE action = 'TEMPLATE_LEGACY_ARCHIVED'")).toEqual([{ count: 3 }]);
    // Once: run again, nothing is left, nobody is told again.
    expect(await convert()).toEqual({ converted: 0, archived: 0 });
    await legacy('relance-email-1', '{{#if x}}{{/if}}', 'ARCHIVED', 2);
    expect(await convert()).toEqual({ converted: 0, archived: 0 });
    expect(await rows("SELECT count(*)::int AS count FROM notifications WHERE kind = 'TEMPLATES_ARCHIVED'")).toEqual([{ count: told.length }]);
    // The transactional e-mails keep their Handlebars (lot 4b).
    expect(await rows("SELECT count(*)::int AS count FROM template_versions WHERE template_code LIKE 'email:%' AND format = 'text'")).toEqual([{ count: 0 }]);
  });

  it('is run by the worker of the conversion alone, and refuses any other text than zones', async () => {
    const director = { kind: 'staff', userId: test.s.director, role: 'DIRECTOR', delegations: [] } as const;
    await expect(jobs.run({ kind: 'worker', job: 'email-settings' }, (tx) => tx.$queryRaw`SELECT * FROM app.legacy_template_versions()`)).rejects.toThrow(
      /permission denied|42501/u,
    );
    const app = new Database(test.database.url('app'));
    try {
      await expect(app.run(director, (tx) => tx.$queryRaw`SELECT * FROM app.legacy_template_versions()`)).rejects.toThrow(/permission denied/u);
      await expect(app.run(director, (tx) => tx.$executeRaw`UPDATE template_versions SET format = 'text'`)).rejects.toThrow(/permission denied/u);
    } finally {
      await app.close();
    }
    await expect(
      rows(
        `INSERT INTO template_versions (template_code, source, file_name, accepted, checks, has_warnings, state, imported_by, format)
         VALUES ('rappel', '<p>{{x}}</p>', 'a.txt', true, '[]', false, 'IMPORTED', $1, 'text')`,
        [test.s.manager],
      ),
    ).rejects.toThrow(/template_versions_text/u);
  });
});
