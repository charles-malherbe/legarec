import { CENTS_SEPARATOR_OPTIONS, FIRM_IDENTITY_FIELDS, firmGroups, SERVICE_SETTINGS, settingsHub, settingsSection, technicalGroups } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { databaseCode } from '../../platform/database/codes';
import type { Actor } from '../../platform/database/actor';
import { Database } from '../../platform/database/database';
import { Vault } from '../vault/vault';
import { aiSetup } from '../../ai/provider';
import { LiveServices, readServices, serviceSetup } from './services';
import { SettingValues } from './values';

/** Example IBAN of the international standard, not a real account. */
const IBAN = 'GB82 WEST 1234 5698 7654 32';
let test: TestApp;
let db: Database;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const get = (as: string, path: string) => test.call('GET', `/staff/settings/${path}`, { as });
/** With the version that is on the screen. */
const put = async (as: string, path: string, body: unknown) => {
  const shown = path.includes('?') ? undefined : ((await get(as, path)).body as { version?: number } | undefined)?.version;
  return test.call('PUT', `/staff/settings/${path}${path.includes('?') ? '' : `?version=${shown ?? 0}`}`, {
    as,
    body,
    headers: { 'idempotency-key': randomUUID() },
  });
};
const section = async (as: string, path: string) => settingsSection.parse((await get(as, path)).body);
const field = async (as: string, path: string, id: string) => (await section(as, path)).blocks.flatMap((block) => block.fields).find((item) => item.id === id)!;

beforeAll(async () => {
  test = await startApp();
  db = test.app.get(Database);
});
beforeEach(async () => {
  await rows('DELETE FROM settings');
  await rows(
    // The manager's alone: the Developer holds none any more (19/12/2026).
    "INSERT INTO delegations (kind, delegate_role, granted_by) SELECT k::delegation_kind, r::user_role, $1 FROM (VALUES ('ADMINISTRATIVE', 'COLLECTION_MANAGER')) AS d (k, r) WHERE NOT EXISTS (SELECT 1 FROM delegations WHERE kind = k::delegation_kind AND delegate_role = r::user_role AND withdrawn_at IS NULL)",
    [test.s.director],
  );
});
afterAll(() => test.stop());

describe('the catalogue', () => {
  it('names each field once in its section, with keys that PostgreSQL accepts', () => {
    for (const [scope, groups] of [
      ['firm', firmGroups()],
      ['technical', technicalGroups()],
    ] as const)
      for (const item of groups.flatMap((group) => group.items)) {
        const ids = item.blocks.flatMap((block) => block.fields).map((one) => one.id);
        expect(new Set(ids).size, item.id).toBe(ids.length);
        for (const id of ids) expect(`${scope}.${item.id}.${id}`).toMatch(/^(firm|technical)\.[a-z]{2,32}\.[A-Za-z0-9-]{1,32}$/u);
      }
  });

  it('holds nothing of the demonstration', () => {
    const all = JSON.stringify([firmGroups(), technicalGroups()]);
    for (const demo of ['Camille', 'Dubreuil', '18 420', '6,40', '7 comptes', 'Connecté', 'il y a', '91.168']) {
      if (demo === 'Connecté') expect(all.replaceAll('Non connecté', '')).not.toContain(demo);
      else expect(all).not.toContain(demo);
    }
  });
});

describe('settings', () => {
  it('are those of the catalogue until they are changed', async () => {
    expect(await field('officerA', 'firm/relances', 'calls')).toMatchObject({ value: '2' });
    expect((await put('director', 'firm/relances', { calls: '3' })).status).toBe(204);
    expect(await field('officerA', 'firm/relances', 'calls')).toMatchObject({ value: '3' });
    expect((await put('manager', 'firm/regles', { r3: false })).status).toBe(204);
    expect(await field('officerA', 'firm/regles', 'r3')).toMatchObject({ checked: false });
    expect(settingsHub.parse((await get('director', 'firm')).body).canEdit).toBe(true);
  });

  it('choose the separator of the cents (14/12/2026): the point by default, the comma for the Director or the administrative delegation', async () => {
    const separator = async (as: string) => (await get(as, 'firm/cabinet')).headers.get('x-cents-separator');
    expect(await field('officerA', 'firm/cabinet', 'cents')).toMatchObject({ kind: 'select', value: CENTS_SEPARATOR_OPTIONS[0], locked: false });
    expect(await separator('officerA')).toBe('point');
    expect((await put('officerA', 'firm/cabinet', { cents: CENTS_SEPARATOR_OPTIONS[1] })).status).toBe(403);
    expect((await put('manager', 'firm/cabinet', { cents: 'Virgule' })).status).toBe(422);
    expect((await put('manager', 'firm/cabinet', { cents: CENTS_SEPARATOR_OPTIONS[1] })).status).toBe(204);
    expect(await separator('officerA')).toBe('comma');
    expect(await rows("SELECT action, params FROM audit_log WHERE action = 'SETTING_CHANGED' ORDER BY occurred_at DESC LIMIT 1")).toEqual([
      { action: 'SETTING_CHANGED', params: { count: 1 } },
    ]);
    expect((await put('director', 'firm/cabinet', { cents: CENTS_SEPARATOR_OPTIONS[0] })).status).toBe(204);
    expect(await separator('officerA')).toBe('point');
  });

  it('keep the two e-mail addresses of the documents without the spaces around them (27/12/2026)', async () => {
    expect((await put('director', 'firm/cabinet', { email: ' dossiers@cabinet.example ', billingEmail: 'factures@cabinet.example' })).status).toBe(204);
    expect(await field('director', 'firm/cabinet', 'email')).toMatchObject({ value: 'dossiers@cabinet.example' });
    expect(await field('director', 'firm/cabinet', 'billingEmail')).toMatchObject({ value: 'factures@cabinet.example' });
  });

  it('come back to the catalogue when their value left the list', async () => {
    await rows("INSERT INTO settings (key, value, updated_by) VALUES ('firm.relances.calls', '\"99\"', $1), ('firm.regles.r2', 'false', $1)", [
      test.s.director,
    ]);
    expect(await field('director', 'firm/relances', 'calls')).toMatchObject({ value: '2' });
    // Locked by the rules of the firm, whatever is written.
    expect(await field('director', 'firm/regles', 'r2')).toMatchObject({ checked: true });
  });

  it.each([
    ['a value out of the list', 'firm/relances', { calls: '99' }],
    ['a text for a switch', 'firm/regles', { r3: 'non' }],
    ['a switch for a text', 'firm/cabinet', { name: true }],
    ['an empty name', 'firm/cabinet', { name: ' ' }],
    ['a wrong number', 'firm/cabinet', { phone: 'bientôt' }],
    ['a wrong e-mail', 'firm/cabinet', { email: 'recouvrement' }],
    ['an empty e-mail', 'firm/cabinet', { billingEmail: ' ' }],
    ['an e-mail too long', 'firm/cabinet', { email: `${'x'.repeat(250)}@cabinet.example` }],
    ['a wrong IBAN', 'firm/cabinet', { iban: 'GB82 WEST 1234 5698 7654 33' }],
    ['another placeholder', 'firm/cabinet', { holder: '[AUTRE]' }],
    ['a holder of one letter', 'firm/cabinet', { holder: 'X' }],
    ['a wrong SIREN', 'firm/cabinet', { siren: '123 456 789' }],
    ['a wrong VAT number', 'firm/cabinet', { vat: 'FR12' }],
    ['a wrong BIC', 'firm/cabinet', { bic: 'PSST' }],
    ['a goal in words', 'firm/regles', { 'call-goal': 'dix' }],
  ])('refuse %s, and nothing of the rest is kept', async (_what, path, body) => {
    const answer = await put('director', path, { ...(path.endsWith('cabinet') ? { address: '1 rue de l’Essai' } : {}), ...body });
    expect(answer).toMatchObject({ status: 422, body: { code: 'INVALID', fields: Object.keys(body) } });
    expect(JSON.stringify(answer.body)).not.toContain('7654');
    expect(await rows('SELECT 1 FROM settings')).toEqual([]);
  });

  it('ignore what is locked, read only or unknown, and note nothing when nothing changes', async () => {
    const before = (await rows("SELECT 1 FROM audit_log WHERE action = 'SETTING_CHANGED'")).length;
    expect((await put('director', 'firm/regles', { r1: false, indemnity: '0 €', inconnu: 'x', duration: '6 mois' })).status).toBe(204);
    expect(await rows('SELECT 1 FROM settings')).toEqual([]);
    expect((await rows("SELECT 1 FROM audit_log WHERE action = 'SETTING_CHANGED'")).length).toBe(before);
    expect((await put('director', 'firm/cabinet', { address: 'x'.repeat(501) })).status).toBe(422);
    expect((await put('director', 'firm/inconnu', {})).status).toBe(404);
    expect((await put('director', 'autre/cabinet', {})).status).toBe(404);
    expect((await get('director', '__proto__')).status).toBe(404);
  });
});

describe('who changes what', () => {
  it.each([
    ['manager', 'firm/relances', { calls: '1' }, 204],
    ['managerAlone', 'firm/relances', { calls: '1' }, 403],
    // The Developer has every right of the Director, the identity of the firm included (19/12/2026).
    ['developer', 'firm/relances', { calls: '1' }, 204],
    ['developerAlone', 'firm/relances', { calls: '1' }, 204],
    ['developer', 'firm/cabinet', { iban: IBAN }, 204],
    ['officerA', 'firm/relances', { calls: '1' }, 403],
    ['developer', 'techniques/securite', { x5: false }, 204],
    ['manager', 'techniques/securite', { x5: false }, 403],
    ['director', 'techniques/securite', { x5: false }, 204],
    // Identity and account: the Director (and the Developer) alone, with no delegate.
    ['manager', 'firm/cabinet', { iban: IBAN }, 403],
    ['manager', 'firm/cabinet', { chequePayee: 'LEGAREC' }, 403],
    ['manager', 'firm/cabinet', { name: 'LEGAREC SAS' }, 204],
    ['director', 'firm/cabinet', { iban: IBAN }, 204],
    // The mode of the letters too (05/12/2026).
    ['manager', 'firm/cabinet', { letters: 'Production' }, 403],
    ['developer', 'firm/cabinet', { letters: 'Production' }, 204],
  ])('%s, %s %j: %i', async (as, path, body, status) => {
    expect((await put(as, path, body)).status).toBe(status);
  });

  it('is checked again by PostgreSQL', async () => {
    const save = (actor: Actor, key: string) =>
      db.run(actor, (tx) => tx.$executeRaw`SELECT app.save_setting(${key}, '"x"'::jsonb, ${randomUUID()}::uuid, NULL)`);
    const manager: Actor = { kind: 'staff', userId: test.s.manager, role: 'COLLECTION_MANAGER', delegations: ['ADMINISTRATIVE'], actingFor: 'ADMINISTRATIVE' };
    for (const key of ['firm.cabinet.iban', 'firm.cabinet.chequePayee', 'firm.cabinet.letters', 'technical.securite.x5', 'autre.x.y'])
      await expect(save(manager, key), key).rejects.toThrow();
    // The Developer, without any delegation and in his own name (19/12/2026): the firm, its identity too, and never a key of no list.
    const developer: Actor = { kind: 'staff', userId: test.s.developer, role: 'DEVELOPER', delegations: [] };
    for (const key of ['firm.cabinet.iban', 'firm.cabinet.letters', 'firm.cabinet.name', 'technical.securite.x5']) await save(developer, key);
    await expect(save(developer, 'autre.x.y')).rejects.toThrow();
    expect(await rows("SELECT DISTINCT updated_by, on_behalf_of_id FROM settings WHERE key IN ('firm.cabinet.iban', 'firm.cabinet.letters')")).toEqual([
      { updated_by: test.s.developer, on_behalf_of_id: null },
    ]);
    await save(manager, 'firm.cabinet.name');
  });

  it('shows the identity locked to all but the Director and the Developer (19/12/2026)', async () => {
    for (const as of ['director', 'developerAlone']) expect((await field(as, 'firm/cabinet', 'iban')).locked, as).toBe(false);
    for (const id of ['siren', 'vat', 'iban', 'bic', 'holder', 'bankName', 'chequePayee', 'chequeAddress'])
      expect((await field('manager', 'firm/cabinet', id)).locked, id).toBe(true);
    expect((await field('manager', 'firm/cabinet', 'name')).locked).toBe(false);
  });

  it('lets the Director and the Developer (19/12/2026) alone choose the mode of the letters, written in the journal', async () => {
    const noted = async (action: string, by: string) =>
      (await rows('SELECT 1 FROM audit_log WHERE action = $1 AND actor_id = $2 AND on_behalf_of_id IS NULL', [action, by])).length;
    expect((await field('manager', 'firm/cabinet', 'letters')).locked).toBe(true);
    expect((await field('developerAlone', 'firm/cabinet', 'letters')).locked).toBe(false);
    for (const [as, by] of [
      ['director', test.s.director],
      ['developerAlone', test.s.developer],
    ] as const) {
      await rows('DELETE FROM settings');
      const [production, test_] = [await noted('LETTERS_SET_TO_PRODUCTION', by), await noted('LETTERS_SET_TO_TEST', by)];
      expect((await field(as, 'firm/cabinet', 'letters')).value).toBe('Test');
      expect((await put(as, 'firm/cabinet', { letters: 'Production' })).status).toBe(204);
      expect(await noted('LETTERS_SET_TO_PRODUCTION', by), as).toBe(production + 1);
      expect((await put(as, 'firm/cabinet', { letters: 'Test' })).status).toBe(204);
      expect(await noted('LETTERS_SET_TO_TEST', by), as).toBe(test_ + 1);
    }
  });

  it('keeps the technical settings from the others', async () => {
    for (const as of ['manager', 'officerA']) expect((await get(as, 'techniques')).status).toBe(403);
    expect((await get('manager', 'techniques/audit')).status).toBe(403);
    await put('director', 'techniques/securite', { x5: false });
    const seen = await db.run({ kind: 'staff', userId: test.s.manager, role: 'COLLECTION_MANAGER', delegations: [] }, (tx) => tx.setting.findMany());
    expect(seen).toEqual([]);
  });
});

describe('what is kept of a change', () => {
  it('is the former value, encrypted, with who did it, and no value in the journal', async () => {
    await put('director', 'firm/cabinet', { iban: IBAN, name: 'LEGAREC SAS' });
    await put('director', 'firm/cabinet', { iban: 'DE89 3704 0044 0532 0130 00' });
    const versions = await rows<{ id: string; previous_cipher: Buffer | null; changed_by: string }>(
      "SELECT id, previous_cipher, changed_by FROM setting_versions WHERE key = 'firm.cabinet.iban' ORDER BY changed_at",
    );
    const last = versions.slice(-2);
    expect(last[0]!.previous_cipher).toBeNull();
    expect(new Vault(test.config).openFor({ table: 'setting_versions', id: last[1]!.id, column: 'previous_cipher' }, last[1]!.previous_cipher!)).toBe(
      JSON.stringify(IBAN),
    );
    expect(last.map((row) => row.changed_by)).toEqual([test.s.director, test.s.director]);
    const journal = JSON.stringify(await rows('SELECT * FROM audit_log')) + test.logs.join('');
    for (const value of ['WEST', '370400440532', '3704 0044 0532', 'LEGAREC SAS']) expect(journal).not.toContain(value);
    expect((await section('director', 'techniques/audit')).tables[0]!.rows.map((row) => row[3])).toContain('Identifiants du cabinet modifiés : 1');
  });

  it('is never changed nor read by the others', async () => {
    const seen = (as: 'manager' | 'developer' | 'director') =>
      db.run(
        {
          kind: 'staff',
          userId: test.s[as],
          role: ({ manager: 'COLLECTION_MANAGER', developer: 'DEVELOPER', director: 'DIRECTOR' } as const)[as],
          delegations: [],
        },
        (tx) => tx.settingVersion.findMany({ select: { id: true }, orderBy: { id: 'asc' } }),
      );
    expect(await seen('manager')).toEqual([]);
    // The Developer reads them as the Director (19/12/2026).
    expect(await seen('developer')).toEqual(await seen('director'));
    await put('director', 'firm/cabinet', { name: 'LEGAREC SAS' });
    await expect(rows('DELETE FROM setting_versions')).rejects.toThrow();
    await expect(
      db.run({ kind: 'staff', userId: test.s.director, role: 'DIRECTOR', delegations: [] }, (tx) => tx.$queryRaw`SELECT previous_cipher FROM setting_versions`),
    ).rejects.toThrow();
  });

  it('names the Director on whose behalf it was done', async () => {
    await put('manager', 'firm/relances', { calls: '1' });
    expect(await rows("SELECT updated_by, on_behalf_of_id FROM settings WHERE key = 'firm.relances.calls'")).toEqual([
      { updated_by: test.s.manager, on_behalf_of_id: test.s.director },
    ]);
  });
});

it('is read whole by the worker', async () => {
  await put('director', 'firm/cabinet', { iban: IBAN });
  const jobs = new Database(test.database.url('jobs'));
  try {
    const values = await jobs.run({ kind: 'worker', job: 'x' }, (tx) => SettingValues.read(tx));
    expect(values.text('firm', 'cabinet', 'iban')).toBe(IBAN);
    expect(values.text('firm', 'cabinet', 'siren')).toBe('[SIREN]');
  } finally {
    await jobs.close();
  }
});

it('is refused when someone else has changed the section meanwhile', async () => {
  await put('director', 'firm/relances', { calls: '3' });
  const { version } = await section('director', 'firm/relances');
  expect((await put('director', `firm/relances?version=${version}`, { calls: '1' })).status).toBe(204);
  expect(await put('manager', `firm/relances?version=${version}`, { calls: '2' })).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
  expect((await field('director', 'firm/relances', 'calls')).value).toBe('1');
  expect((await section('director', 'firm/relances')).version).toBeGreaterThan(version);
  for (const query of ['?version=x', '?version=', '?']) expect((await put('director', `firm/relances${query}`, { calls: '3' })).status, query).toBe(422);
});

describe('PostgreSQL itself', () => {
  const ROLES = { director: 'DIRECTOR', manager: 'COLLECTION_MANAGER', developer: 'DEVELOPER' } as const;
  // The Developer acts under no delegation any more (19/12/2026).
  const DELEGATIONS = { director: undefined, manager: 'ADMINISTRATIVE', developer: undefined } as const;
  const answer = (as: keyof typeof ROLES, key: string) => {
    const actingFor = DELEGATIONS[as];
    return db
      .run(
        { kind: 'staff', userId: test.s[as], role: ROLES[as], delegations: [], ...(actingFor ? { actingFor } : {}) },
        (tx) => tx.$executeRaw`SELECT app.save_setting(${key}, '"x"'::jsonb, ${randomUUID()}::uuid, NULL)`,
      )
      .then(() => 'done', databaseCode);
  };

  it.each(FIRM_IDENTITY_FIELDS)('keeps the identity of the firm for the Director and the Developer (19/12/2026): %s', async (name) => {
    expect(await answer('manager', `firm.cabinet.${name}`)).toBe('42501');
    for (const as of ['director', 'developer'] as const) expect(await answer(as, `firm.cabinet.${name}`), as).toBe('done');
  });

  it('gives nobody a key that is of no list', async () => {
    for (const as of ['director', 'manager', 'developer'] as const) expect(await answer(as, 'autre.cabinet.x'), as).toBe('42501');
  });

  it.each([
    ['autre.cabinet.x', '"x"', 'settings_key_check'],
    ['firm.cabinet.x.y', '"x"', 'settings_key_check'],
    ['firm.cabinet.x', '1', 'settings_value_check'],
    ['firm.cabinet.x', '{"a":"b"}', 'settings_value_check'],
    ['firm.cabinet.x', JSON.stringify('x'.repeat(501)), 'settings_value_check'],
  ])('holds no such line: %s, %s', async (key, value, constraint) => {
    await expect(rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3)', [key, value, test.s.director])).rejects.toThrow(constraint);
  });

  it('shows nothing to an account that is nobody', async () => {
    await put('director', 'firm/relances', { calls: '3' });
    const seen = (userId: string) => db.run({ kind: 'staff', userId, role: 'DIRECTOR', delegations: [] }, (tx) => tx.setting.count());
    expect(await seen(test.s.director)).toBe(1);
    expect(await seen(randomUUID())).toBe(0);
  });
});

describe('what is shown of the settings', () => {
  it('is never a value of another kind than its field', async () => {
    await rows(
      `INSERT INTO settings (key, value, updated_by) VALUES ('firm.cabinet.name', 'true', $1), ('firm.regles.r3', '"non"', $1), ('firm.regles.indemnity', '"0 €"', $1)`,
      [test.s.director],
    );
    const catalogue = (section: string, id: string) =>
      firmGroups()
        .flatMap((group) => group.items)
        .find((item) => item.id === section)!
        .blocks.flatMap((block) => block.fields)
        .find((item) => item.id === id)!;
    for (const [section, id] of [
      ['cabinet', 'name'],
      ['regles', 'r3'],
      ['regles', 'indemnity'],
    ] as const)
      expect(await field('director', `firm/${section}`, id), id).toEqual(catalogue(section, id));
  });

  it('is nothing of a section that does not exist', async () => {
    expect((await get('director', 'firm/inconnu')).status).toBe(404);
  });

  it('tells what the firm has still to type', async () => {
    const status = async () =>
      settingsHub
        .parse((await get('director', 'firm')).body)
        .groups.flatMap((group) => group.tiles)
        .find((tile) => tile.id === 'cabinet')!.status;
    const before = Number.parseInt((await status())!, 10);
    await put('director', 'firm/cabinet', { iban: IBAN });
    expect(Number.parseInt((await status())!, 10)).toBe(before - 1);
  });

  it('says on each tile what is recorded', async () => {
    const tiles = async () =>
      new Map(
        settingsHub
          .parse((await get('director', 'firm')).body)
          .groups.flatMap((group) => group.tiles)
          .map((tile) => [tile.id, [tile.status, tile.statusTone]]),
      );
    const before = await tiles();
    expect(before.get('reversements')).toEqual(['Fréquence : mensuelle, le 15', 'neutral']);
    expect(before.get('ia')?.[0]).toMatch(/^\d+ fonctions? choisies?$|^Aucune fonction choisie$/u);
    // The scenarios offered (13/12/2026): the two of the catalogue, then one of the firm; one without any active step is said.
    expect(before.get('scenarios')).toEqual(['2 scénarios proposés', 'success']);
    const steps = (active: boolean) => JSON.stringify([{ day: 7, channel: 'EMAIL', title: 'Rappel', active }]);
    const [{ id }] = (
      await test.database.admin.query<{ id: string }>(
        "INSERT INTO reminder_scenarios (audience, name, steps) VALUES ('BUSINESS', 'Tuile', $1::jsonb) RETURNING id",
        [steps(true)],
      )
    ).rows as [{ id: string }];
    expect((await tiles()).get('scenarios')).toEqual(['3 scénarios proposés', 'success']);
    await test.database.admin.query('UPDATE reminder_scenarios SET steps = $1::jsonb WHERE id = $2', [steps(false), id]);
    expect((await tiles()).get('scenarios')).toEqual(['1 scénario sans étape active', 'warning']);
    await test.database.admin.query('UPDATE reminder_scenarios SET hidden = true WHERE id = $1', [id]);
    expect((await tiles()).get('scenarios')).toEqual(['2 scénarios proposés', 'success']);
  });

  it('tells the state of each integration from the keys typed in Secrets, never a value (05/12/2026)', async () => {
    const shown = await section('director', 'techniques/integrations');
    const rows = shown.tables.find((table) => table.id === 'tools')!.rows;
    const state = (tool: string) => rows.find((row) => row[0] === tool)?.at(-1);
    expect(state('Données entreprises')).toEqual({ text: 'Registres publics · sans clé', tone: 'success' });
    expect(['Connecté', 'Clé à saisir']).toContain((state('Resend') as { text: string }).text);
    const active = rows.filter((row) => (row.at(-1) as { tone?: string }).tone === 'success').length;
    const tile = settingsHub
      .parse((await get('director', 'techniques')).body)
      .groups.flatMap((group) => group.tiles)
      .find((item) => item.id === 'integrations')!;
    expect(tile.status).toBe(`${active} intégration${active > 1 ? 's' : ''} active${active > 1 ? 's' : ''}`);
    expect(JSON.stringify(shown)).not.toMatch(/value_cipher|re_[A-Za-z0-9]{8}/u);
  });

  it('is the extension of those who are there', async () => {
    const name = async () => JSON.stringify(await section('director', 'techniques/telephonie'));
    await rows("UPDATE users SET extension = '4817' WHERE id = $1", [test.s.officerB]);
    expect(await name()).toContain('4817');
    await rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE id = $1", [test.s.officerB]);
    expect(await name()).not.toContain('4817');
    await rows("UPDATE users SET status = 'ACTIVE', disabled_at = NULL, extension = NULL WHERE id = $1", [test.s.officerB]);
  });

  it('is the last actions of the journal, without the whole address of anyone', async () => {
    const add = (ip: string | null, count: number, age = '0 s') =>
      rows(
        "INSERT INTO audit_log (occurred_at, actor_kind, actor_label, action, params, ip) SELECT now() - $3::interval, 'STAFF', 'X', 'SETTING_CHANGED', '{}', $1::inet FROM generate_series(1, $2)",
        [ip, count, age],
      );
    await add('203.0.113.77', 501, '1 hour');
    await add('203.0.113.78', 1);
    await add('2001:db8:1234:5678::9', 1);
    const shown = (await section('developer', 'techniques/audit')).tables[0]!.rows;
    expect(shown).toHaveLength(500);
    const addresses = new Set(shown.map((row) => row[4]));
    for (const address of ['203.0.•••.77', '203.0.•••.78', '2001:db8:•••']) expect([...addresses], address).toContain(address);
    expect(
      shown
        .slice(0, 2)
        .map((row) => row[4])
        .sort(),
    ).toEqual(['2001:db8:•••', '203.0.•••.78']);
    expect(JSON.stringify(shown)).not.toContain('113.7');
  });
});

describe('two changes', () => {
  it('at the same time, of the same screen, are one: the other is refused', async () => {
    const kept = async () => (await rows("SELECT 1 FROM setting_versions WHERE key = 'firm.relances.calls'")).length;
    await put('director', 'firm/relances', { calls: '3' });
    const before = await kept();
    const { version } = await section('director', 'firm/relances');
    const answers = await Promise.all(
      (['director', 'manager'] as const).map((as, index) => put(as, `firm/relances?version=${version}`, { calls: String(index + 1) })),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual([204, 409]);
    expect(await kept()).toBe(before + 1);
  });

  it('each keep the value that they replaced, and say who made the last one', async () => {
    const versions = async () =>
      (
        await rows<{ id: string; previous_cipher: Buffer; changed_by: string; on_behalf_of_id: string | null }>(
          "SELECT id, previous_cipher, changed_by, on_behalf_of_id FROM setting_versions WHERE key = 'firm.relances.calls' ORDER BY changed_at",
        )
      ).slice(-2);
    const noted = async () => (await rows("SELECT 1 FROM audit_log WHERE action = 'SETTING_CHANGED' AND params = '{\"count\": 1}'")).length;
    await put('director', 'firm/relances', { calls: '3' });
    const before = await noted();
    const answers = [await put('director', 'firm/relances', { calls: '1' }), await put('manager', 'firm/relances', { calls: '2' })];
    expect(answers.map((answer) => answer.status)).toEqual([204, 204]);
    expect(await noted()).toBe(before + 2);
    const kept = await versions();
    const value = (version: (typeof kept)[number]) =>
      new Vault(test.config).openFor({ table: 'setting_versions', id: version.id, column: 'previous_cipher' }, version.previous_cipher);
    expect(value(kept[0]!)).toBe('"3"');
    expect(value(kept[1]!)).toBe(kept[0]!.changed_by === test.s.director ? '"1"' : '"2"');
    const behalf = (who: string) => (who === test.s.manager ? test.s.director : null);
    for (const version of kept) expect(version.on_behalf_of_id).toBe(behalf(version.changed_by));
    const who = kept[1]!.changed_by;
    expect(await rows("SELECT updated_by, on_behalf_of_id, version FROM settings WHERE key = 'firm.relances.calls'")).toEqual([
      { updated_by: who, on_behalf_of_id: behalf(who), version: 3 },
    ]);
  });
});

describe('the settings of the services (07/12/2026)', () => {
  const read = (actor: Parameters<Database['run']>[0]) => db.run(actor, (tx) => readServices(tx, 'production'));

  it('are typed by the Director or the Developer, each change of a mode written in the journal', async () => {
    expect((await field('director', 'techniques/emails', 'mode')).value).toBe('Test');
    expect((await put('manager', 'techniques/emails', { mode: 'Production' })).status).toBe(403);
    expect((await put('developer', 'techniques/emails', { mode: 'Production' })).status).toBe(204);
    expect((await put('director', 'techniques/smspartner', { mode: 'Production' })).status).toBe(204);
    // 3CX (11/12/2026): « Simulé » until it is changed.
    expect((await field('director', 'techniques/telephonie', 'mode')).value).toBe('Simulé');
    expect((await put('director', 'techniques/telephonie', { mode: 'Production' })).status).toBe(204);
    expect((await put('director', 'techniques/assistant', { enabled: true, fast: 'modele-rapide' })).status).toBe(204);
    expect((await put('director', 'techniques/emails', { mode: 'Test' })).status).toBe(204);
    const actions = (await rows<{ action: string }>('SELECT action FROM audit_log ORDER BY occurred_at')).map((row) => row.action);
    expect(actions).toEqual(
      expect.arrayContaining(['EMAILS_SET_TO_PRODUCTION', 'SMS_SET_TO_PRODUCTION', 'TELEPHONY_SET_TO_PRODUCTION', 'AI_SERVER_ENABLED', 'EMAILS_SET_TO_TEST']),
    );
  });

  it('keep the licence of 3CX with the API until it is changed; each change is confirmed in the journal (19/12/2026)', async () => {
    const staff = { kind: 'staff', userId: test.s.officerA, role: 'CLAIMS_OFFICER', delegations: [] } as const;
    expect((await field('director', 'techniques/telephonie', 'licence')).value).toBe('Licence 8 postes, avec clé d’API');
    expect((await read(staff)).telephonyApi).toBe(true);
    expect((await put('manager', 'techniques/telephonie', { licence: 'Licence 4 postes, sans clé d’API' })).status).toBe(403);
    expect((await put('director', 'techniques/telephonie', { licence: 'Licence 4 postes' })).status).toBe(422);
    expect((await put('director', 'techniques/telephonie', { licence: 'Licence 4 postes, sans clé d’API' })).status).toBe(204);
    // Read by the worker and by whoever handles a call, through `app.service_settings()`.
    expect((await read(staff)).telephonyApi).toBe(false);
    expect((await put('developer', 'techniques/telephonie', { licence: 'Licence 8 postes, avec clé d’API' })).status).toBe(204);
    expect((await read(staff)).telephonyApi).toBe(true);
    const actions = (await rows<{ action: string }>("SELECT action FROM audit_log WHERE action LIKE 'TELEPHONY_LICENCE%' ORDER BY occurred_at")).map(
      (row) => row.action,
    );
    expect(actions).toEqual(['TELEPHONY_LICENCE_SET_TO_NO_API', 'TELEPHONY_LICENCE_SET_TO_API']);
  });

  it.each([
    ['assistant', { 'price-input': 'quarante' }],
    ['assistant', { 'price-transcription': '150' }],
    ['assistant', { 'base-url': 'http://ia.exemple.test' }],
    ['assistant', { fast: 'modèle rapide' }],
    ['assistant', { provider: 'OpenAI' }],
    ['stockage', { bucket: 'Legarec_Documents' }],
    ['stockage', { bucket: 'legarec-documents', region: '' }],
    ['secrets', { url: 'http://api.legarec.fr' }],
    ['emails', { mode: 'production' }],
  ])('refuse what the screen refuses: %s %j', async (id, body) => {
    expect((await put('director', `techniques/${id}`, body)).status).toBe(422);
  });

  it('are read by whoever handles a file or the AI, and nothing else of the technical settings', async () => {
    await put('director', 'techniques/securite', { x5: false });
    await put('director', 'techniques/stockage', { bucket: 'legarec-documents' });
    for (const actor of [
      { kind: 'staff', userId: test.s.officerA, role: 'CLAIMS_OFFICER', delegations: [] },
      { kind: 'partner', userId: test.s.partnerA, creditorId: test.s.creditorA },
      { kind: 'debtor', debtorId: test.s.debtorA },
    ] as const) {
      const keys = await db.run(actor, (tx) => tx.$queryRaw<{ key: string }[]>`SELECT key FROM app.service_settings()`);
      expect(keys.map((row) => row.key)).toEqual(['technical.stockage.bucket']);
      expect((await read(actor)).bucket).toEqual({ bucket: 'legarec-documents', region: 'eu-west-par' });
    }
  });
});

describe('the mode maintenance (12/12/2026)', () => {
  const HOUR = 3_600_000;
  const at = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
  const closed = { status: 503, body: { code: 'MAINTENANCE' } };
  /** What would be there after a while: written as the screen would have, dates already passed included. */
  const stored = (values: Record<string, string | boolean>) =>
    rows(
      `INSERT INTO settings (key, value, updated_by) SELECT 'technical.maintenance.' || k, v, $2 FROM jsonb_each($1::jsonb) AS e (k, v)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, version = settings.version + 1`,
      [JSON.stringify(values), test.s.director],
    );

  it('closes Legarec to all but the Directors and the Developers, the sign-in and the hooks still open, each change in the journal', async () => {
    expect((await field('director', 'techniques/maintenance', 'enabled')).checked).toBe(false);
    expect((await put('manager', 'techniques/maintenance', { enabled: true })).status).toBe(403);
    expect((await put('developer', 'techniques/maintenance', { enabled: true })).status).toBe(204);
    expect(await test.call('GET', '/staff/notifications', { as: 'manager' })).toMatchObject(closed);
    expect(await test.call('GET', '/staff/notifications', { as: 'officerA' })).toMatchObject(closed);
    expect(await test.call('GET', '/partner/portal/requests', { as: 'partnerA' })).toMatchObject(closed);
    expect((await test.call('GET', '/staff/notifications', { as: 'director' })).status).toBe(200);
    expect((await test.call('GET', '/staff/notifications', { as: 'developer' })).status).toBe(200);
    expect((await test.call('GET', '/health', {})).status).not.toBe(503);
    // « Retour prévu » (13/12/2026; picked in a calendar, 17/12/2026): the page counts down to it; refused when it is not a
    // date or already passed.
    expect((await put('developer', 'techniques/maintenance', { endsAt: 'demain' })).status).toBe(422);
    expect((await put('developer', 'techniques/maintenance', { endsAt: at(-1) })).status).toBe(422);
    const back = at(3);
    expect((await put('developer', 'techniques/maintenance', { endsAt: back, message: 'Mise à jour de la base de données.' })).status).toBe(204);
    expect(await test.call('GET', '/staff/notifications', { as: 'manager' })).toMatchObject({
      status: 503,
      body: { code: 'MAINTENANCE', endsAt: back, message: 'Mise à jour de la base de données.' },
    });
    // Opened again: everyone is answered at once, and the dates go with it.
    expect((await put('director', 'techniques/maintenance', { enabled: false })).status).toBe(204);
    expect((await test.call('GET', '/staff/notifications', { as: 'manager' })).status).toBe(200);
    expect((await test.call('GET', '/partner/portal/requests', { as: 'partnerA' })).status).toBe(200);
    expect((await field('director', 'techniques/maintenance', 'endsAt')).value).toBe('');
    const actions = (await rows<{ action: string }>("SELECT action FROM audit_log WHERE action LIKE 'MAINTENANCE%' ORDER BY occurred_at")).map(
      (row) => row.action,
    );
    expect(actions).toEqual(['MAINTENANCE_STARTED', 'MAINTENANCE_ENDED']);
  });

  it('still reads a return typed before 17/12/2026 (« 13/12/2026 14:30 »)', async () => {
    await stored({ enabled: true, endsAt: '13/12/2026 14:30', autoEnd: false });
    expect(await test.call('GET', '/staff/notifications', { as: 'manager' })).toMatchObject({
      status: 503,
      body: { code: 'MAINTENANCE', endsAt: '2026-12-13T13:30:00.000Z' },
    });
  });

  it('schedules a start (17/12/2026): checked, proved and in the journal, announced during the notice, then closed by itself', async () => {
    // A return before the start, a start in the past or beyond 7 days, a link in the message: refused.
    for (const body of [
      { startsAt: at(5), endsAt: at(4) },
      { startsAt: at(-1) },
      { startsAt: at(8 * 24) },
      { message: 'Voir https://exemple.test' },
      { notice: '12 h avant' },
    ])
      expect((await put('developer', 'techniques/maintenance', body)).status, JSON.stringify(body)).toBe(422);
    const start = at(30);
    const back = at(34);
    expect((await put('developer', 'techniques/maintenance', { startsAt: start, endsAt: back })).status).toBe(204);
    // 30 hours ahead: nothing said yet with « 24 h avant »; with « 48 h avant », the screens are told.
    const quiet = await test.call('GET', '/staff/notifications', { as: 'officerA' });
    expect(quiet.status).toBe(200);
    expect(quiet.headers.get('x-maintenance-starts')).toBeNull();
    expect((await put('developer', 'techniques/maintenance', { notice: '48 h avant' })).status).toBe(204);
    for (const [as, path] of [
      ['officerA', '/staff/notifications'],
      ['partnerA', '/partner/portal/requests'],
    ] as const) {
      const told = await test.call('GET', path, { as });
      expect(told.status).toBe(200);
      expect(told.headers.get('x-maintenance-starts')).toBe(start);
      expect(told.headers.get('x-maintenance-ends')).toBe(back);
    }
    expect((await get('director', 'techniques')).body).toMatchObject({
      groups: expect.arrayContaining([
        expect.objectContaining({ tiles: expect.arrayContaining([expect.objectContaining({ id: 'maintenance', statusTone: 'warning' })]) }),
      ]),
    });
    // The start has come: closed by itself, without any task; the Directors and the Developers still in.
    const started = at(-0.5);
    await stored({ startsAt: started });
    expect(await test.call('GET', '/staff/notifications', { as: 'officerA' })).toMatchObject({
      status: 503,
      body: { code: 'MAINTENANCE', startsAt: started, endsAt: back },
    });
    expect(await test.call('GET', '/partner/portal/requests', { as: 'partnerA' })).toMatchObject(closed);
    expect((await test.call('GET', '/staff/notifications', { as: 'director' })).status).toBe(200);
    expect((await test.call('GET', '/staff/notifications', { as: 'developer' })).status).toBe(200);
    expect((await field('director', 'techniques/maintenance', 'enabled')).checked).toBe(true);
    expect(await rows("SELECT action FROM audit_log WHERE action LIKE 'MAINTENANCE_%SCHEDULED'")).toEqual([{ action: 'MAINTENANCE_SCHEDULED' }]);
  });

  it('ends by itself at « Retour prévu » with « Fin automatique », and stays closed without it', async () => {
    await stored({ enabled: true, endsAt: at(-0.1), autoEnd: true });
    expect((await test.call('GET', '/staff/notifications', { as: 'officerA' })).status).toBe(200);
    // Shown as it is: off, without its old dates.
    const shown = await section('director', 'techniques/maintenance');
    const fields = shown.blocks.flatMap((block) => block.fields);
    expect(fields.find((item) => item.id === 'enabled')?.checked).toBe(false);
    expect(fields.find((item) => item.id === 'endsAt')?.value).toBe('');
    // A new return does not open the old maintenance again.
    expect((await put('developer', 'techniques/maintenance', { endsAt: at(5) })).status).toBe(204);
    expect((await test.call('GET', '/staff/notifications', { as: 'officerA' })).status).toBe(200);
    await stored({ enabled: true, endsAt: at(-0.1), autoEnd: false });
    expect(await test.call('GET', '/staff/notifications', { as: 'officerA' })).toMatchObject(closed);
  });
});

describe('what the services run with', () => {
  const stored = (values: Record<string, string | boolean>) => (key: string) => values[key];

  it('is the safe value when nothing is set: tests, simulations, no AI, no bucket', () => {
    for (const nodeEnv of ['production', 'test'])
      expect(serviceSetup(() => undefined, nodeEnv)).toMatchObject({
        resend: false,
        ovh: false,
        letters: false,
        sms: false,
        api: 'https://api.legarec.fr',
        bucket: null,
        ai: { AI_ENABLED: undefined },
      });
  });

  it('puts a service in production in production only, whatever is recorded elsewhere', () => {
    const all = stored({
      [SERVICE_SETTINGS.RESEND_ENV]: 'Production',
      [SERVICE_SETTINGS.OVH_ENV]: 'Production',
      [SERVICE_SETTINGS.MYSENDINGBOX_ENV]: 'Production',
      [SERVICE_SETTINGS.SMSPARTNER_ENV]: 'Production',
      [SERVICE_SETTINGS.TCX_ENV]: 'Production',
      [SERVICE_SETTINGS.S3_DOCUMENTS_BUCKET]: 'legarec-documents',
    });
    expect(serviceSetup(() => undefined, 'production')).toMatchObject({ telephony: false });
    expect(serviceSetup(all, 'production')).toMatchObject({
      resend: true,
      ovh: true,
      letters: true,
      sms: true,
      telephony: true,
      bucket: { bucket: 'legarec-documents' },
    });
    for (const nodeEnv of ['development', 'test'])
      expect(serviceSetup(all, nodeEnv)).toMatchObject({ resend: false, ovh: false, letters: false, sms: false, telephony: false, bucket: null });
  });

  it('turns the AI on only with everything, and never with the simulated provider in production', () => {
    const on = {
      [SERVICE_SETTINGS.AI_ENABLED]: true,
      [SERVICE_SETTINGS.AI_PROVIDER]: 'Simulé (hors production)',
      [SERVICE_SETTINGS.IA_MODELE_RAPIDE]: 'modele-rapide',
      [SERVICE_SETTINGS.IA_MODELE_AVANCE]: 'modele-avance',
      [SERVICE_SETTINGS.AI_PRICE_INPUT]: '0,40',
      [SERVICE_SETTINGS.AI_PRICE_OUTPUT]: '2',
    };
    const setup = serviceSetup(stored(on), 'test');
    expect(setup.ai).toMatchObject({ AI_ENABLED: 'true', AI_PROVIDER: 'simulated', AI_PRICE_INPUT: 0.4, AI_PRICE_OUTPUT: 2 });
    expect(aiSetup(setup.ai)).not.toBeNull();
    expect(aiSetup(serviceSetup(stored(on), 'production').ai)).toBeNull();
    expect(aiSetup(serviceSetup(stored({ ...on, [SERVICE_SETTINGS.AI_ENABLED]: false }), 'test').ai)).toBeNull();
    // A value the screen would have refused is no value: the AI stays off.
    expect(aiSetup(serviceSetup(stored({ ...on, [SERVICE_SETTINGS.AI_PRICE_INPUT]: 'quarante' }), 'test').ai)).toBeNull();
  });

  it('is read again by the worker without a restart, and kept when a reading fails', async () => {
    let next: Record<string, string> = {};
    let fails = false;
    const warned: string[] = [];
    const live = new LiveServices(
      () => (fails ? Promise.reject(new Error('down')) : Promise.resolve(serviceSetup(stored(next), 'production'))),
      { warn: (_fields, message) => void warned.push(message) },
      'production',
    );
    expect(live.current.resend).toBe(false);
    next = { [SERVICE_SETTINGS.RESEND_ENV]: 'Production' };
    await live.refresh();
    expect(live.current.resend).toBe(true);
    fails = true;
    await live.refresh();
    expect([live.current.resend, warned]).toEqual([true, ['service settings unreadable, previous ones kept']]);
  });
});
