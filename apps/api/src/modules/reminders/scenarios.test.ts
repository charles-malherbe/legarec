import { reminderScenarioCreated, reminderScenarios } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path = '', body?: unknown) =>
  test.call(method, `/staff/reminder-scenarios${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const list = async (as: string) => reminderScenarios.parse((await call(as, 'GET')).body);
/** Not in the order of their day: the API puts them in it. */
const STEPS = [
  { day: 30, channel: 'REGISTERED_LETTER', title: 'Mise en demeure', active: false },
  { day: 3, channel: 'EMAIL', title: 'Rappel amiable', active: true },
  { day: 15, channel: 'CALL', title: 'Appel du gestionnaire', active: true },
];
const create = (as: string, name: string, some: Record<string, unknown> = {}) => call(as, 'POST', '', { name, audience: 'BUSINESS', steps: STEPS, ...some });
const created = async (name: string) => {
  const answer = await create('director', name);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return reminderScenarioCreated.parse(answer.body).id;
};
const find = async (id: string) => (await list('director')).items.find((item) => item.id === id)!;
const builtIn = async (audience: 'BUSINESS' | 'CONSUMER') => (await list('director')).items.find((item) => item.builtIn && item.audience === audience)!;
const actions = async (id: string) =>
  (await rows<{ action: string }>('SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at, id', [id])).map((row) => row.action);

beforeAll(async () => {
  test = await startApp();
});
afterAll(() => test.stop());

describe('reminder scenarios (13/12/2026)', () => {
  it('the two of the catalogue come first, with the steps the settings had; the whole team reads them', async () => {
    const read = await list('officerA');
    expect(read.canEdit).toBe(false);
    expect(read.items.slice(0, 2).map((item) => [item.builtIn, item.audience, item.name, item.hidden])).toEqual([
      [true, 'BUSINESS', 'Professionnels (B2B), standard', false],
      [true, 'CONSUMER', 'Particuliers (B2C)', false],
    ]);
    expect(read.items[0]!.steps.map((step) => [step.day, step.channel, step.active])).toEqual([
      [-3, 'EMAIL', true],
      [7, 'EMAIL', true],
      [21, 'SMS', true],
      [30, 'EMAIL', true],
      [45, 'CALL', true],
      [60, 'REGISTERED_LETTER', false],
    ]);
    // The seeded cases follow the one of their code.
    expect(read.items[0]!.uses).toBeGreaterThan(0);
    expect((await list('director')).canEdit).toBe(true);
    expect((await list('manager')).canEdit).toBe(true);
    expect((await list('managerAlone')).canEdit).toBe(false);
    // The switches of before are gone from the settings.
    expect(await rows("SELECT key FROM settings WHERE key ~ '^firm\\.scenarios\\.(s[1-6]|scenario)$'")).toEqual([]);
  });

  it('one of the firm is created by those who set the firm, its steps in the order of their day', async () => {
    expect((await create('officerA', 'Grands comptes')).status).toBe(403);
    expect((await create('managerAlone', 'Grands comptes')).status).toBe(403);
    const answer = await create('manager', 'Grands comptes');
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const { id } = reminderScenarioCreated.parse(answer.body);
    const item = await find(id);
    expect(item).toMatchObject({ builtIn: false, name: 'Grands comptes', audience: 'BUSINESS', hidden: false, version: 1, uses: 0 });
    expect(item.steps.map((step) => step.day)).toEqual([3, 15, 30]);
    expect(await actions(id)).toEqual(['REMINDER_SCENARIO_CREATED']);
    // Never twice a name, whatever its case; never more than 12 steps, nor a day out of bounds, nor no step at all.
    const taken = await create('director', 'GRANDS COMPTES');
    expect(taken.status).toBe(409);
    expect(taken.body).toMatchObject({ code: 'SCENARIO_NAME_TAKEN' });
    expect((await create('director', 'Trop', { steps: Array.from({ length: 13 }, () => STEPS[1]) })).status).toBe(422);
    expect((await create('director', 'Hors bornes', { steps: [{ ...STEPS[1], day: 400 }] })).status).toBe(422);
    expect((await create('director', 'Vide', { steps: [] })).status).toBe(422);
    expect((await create('director', '  ')).status).toBe(422);
  });

  it('is changed at the version that was read; the catalogue keeps its name and its clientele', async () => {
    const id = await created('Petits montants');
    const body = { version: 1, name: 'Petits montants, particuliers', audience: 'CONSUMER', steps: [STEPS[1]] };
    expect((await call('officerA', 'PUT', `/${id}`, body)).status).toBe(403);
    expect((await call('director', 'PUT', `/${id}`, body)).status).toBe(204);
    expect(await find(id)).toMatchObject({ name: 'Petits montants, particuliers', audience: 'CONSUMER', version: 2 });
    // Read before the change: refused, nothing written.
    const late = await call('manager', 'PUT', `/${id}`, { ...body, name: 'Autre nom' });
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ code: 'CHANGED' });
    expect((await find(id)).name).toBe('Petits montants, particuliers');
    // Not the name of another.
    expect((await call('director', 'PUT', `/${id}`, { ...body, version: 2, name: 'grands comptes' })).body).toMatchObject({ code: 'SCENARIO_NAME_TAKEN' });
    const business = await builtIn('BUSINESS');
    const fixed = await call('director', 'PUT', `/${business.id}`, { version: business.version, name: 'Autre', audience: 'BUSINESS', steps: business.steps });
    expect(fixed.status).toBe(422);
    expect(fixed.body).toMatchObject({ code: 'SCENARIO_FIXED' });
    // Its steps, yes: the formal notice switched on.
    const steps = business.steps.map((step) => ({ ...step, active: true }));
    expect((await call('director', 'PUT', `/${business.id}`, { version: business.version, name: business.name, audience: 'BUSINESS', steps })).status).toBe(
      204,
    );
    expect((await builtIn('BUSINESS')).steps.every((step) => step.active)).toBe(true);
    expect((await call('director', 'PUT', `/${randomUUID()}`, body)).status).toBe(404);
    expect(await actions(id)).toEqual(['REMINDER_SCENARIO_CREATED', 'REMINDER_SCENARIO_CHANGED']);
  });

  it('one of the firm is hidden, then offered again; one of the catalogue never', async () => {
    const id = await created('Saisonnier');
    expect((await call('officerA', 'PUT', `/${id}/visibility`, { version: 1, hidden: true })).status).toBe(403);
    expect((await call('manager', 'PUT', `/${id}/visibility`, { version: 1, hidden: true })).status).toBe(204);
    expect(await find(id)).toMatchObject({ hidden: true, version: 2 });
    expect((await call('manager', 'PUT', `/${id}/visibility`, { version: 1, hidden: false })).status).toBe(409);
    expect((await call('manager', 'PUT', `/${id}/visibility`, { version: 2, hidden: false })).status).toBe(204);
    expect(await find(id)).toMatchObject({ hidden: false, version: 3 });
    const consumer = await builtIn('CONSUMER');
    const fixed = await call('director', 'PUT', `/${consumer.id}/visibility`, { version: consumer.version, hidden: true });
    expect(fixed.status).toBe(422);
    expect(fixed.body).toMatchObject({ code: 'SCENARIO_FIXED' });
    expect(await actions(id)).toEqual(['REMINDER_SCENARIO_CREATED', 'REMINDER_SCENARIO_HIDDEN', 'REMINDER_SCENARIO_SHOWN']);
  });

  it('a case follows one of the firm: its card names it and lists its steps; the count of uses follows', async () => {
    const id = await created('Relance courte');
    const before = (await builtIn('BUSINESS')).uses;
    await rows("UPDATE cases SET scenario = 'BUSINESS', scenario_id = $1 WHERE id = $2", [id, test.s.cases.ofA]);
    expect((await find(id)).uses).toBe(1);
    expect((await builtIn('BUSINESS')).uses).toBe(before - 1);
    const detail = await test.call('GET', `/staff/cases/${test.s.cases.ofA}`, { as: 'officerA' });
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ scenarioName: 'Relance courte' });
    expect((detail.body as { scenario: { label: string }[] }).scenario.map((step) => step.label)).toEqual(['Rappel amiable (e-mail)', 'Appel du gestionnaire']);
    // Hidden since: the case keeps it.
    await call('director', 'PUT', `/${id}/visibility`, { version: 1, hidden: true });
    expect((await test.call('GET', `/staff/cases/${test.s.cases.ofA}`, { as: 'officerA' })).body).toMatchObject({ scenarioName: 'Relance courte' });
  });
});
