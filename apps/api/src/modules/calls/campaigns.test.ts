import { callCampaigns, callsData, DAY_CALLS } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
let reference = 74_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const queue = async (as: string, campaign?: string) => callsData.parse((await call(as, 'GET', `/calls${campaign ? `?campaign=${campaign}` : ''}`)).body);
const list = async (as: string) => callCampaigns.parse((await call(as, 'GET', '/calls/campaigns')).body);

/** A case of `officer`, its single invoice due on 01/02/2026, unpaid; its first letter sent unless said otherwise. */
const caseOf = async (officer: string, { creditor = test.s.creditorB, letter = true, status = 'REMINDER', cents = 482000 } = {}) => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Campagne SAS') RETURNING id");
  const [made] = await rows<{ id: string; creditor_id: string }>(
    `INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status, first_letter_on, first_letter_reference)
     VALUES ($1, $2, $3, $4, $5::case_status, CASE WHEN $6 THEN DATE '2026-02-15' END, CASE WHEN $6 THEN 'LR-2026-' || ($7::int)::text END) RETURNING id, creditor_id`,
    [`LGR-2026-${(reference += 1)}`, creditor, debtor!.id, officer, status, letter, reference],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, $3, '2026-01-01', '2026-02-01', $4, $4)",
    [made!.id, made!.creditor_id, `F-${reference}`, cents],
  );
  return made!.id;
};

beforeAll(async () => {
  test = await startApp();
});
afterAll(() => test.stop());

describe('the campaigns of calls (question 242)', () => {
  it('are created and archived by whoever calls (question 427), never by the Developer without the administrative delegation', async () => {
    const name = `Retards ${randomUUID().slice(0, 6)}`;
    expect((await call('developerAlone', 'POST', '/calls/campaigns', { name, minDaysLate: 60, minAmount: null, creditorId: null })).status).toBe(403);
    const byOfficer = await call('officerA', 'POST', '/calls/campaigns', { name: `${name} G`, minDaysLate: 30, minAmount: null, creditorId: null });
    expect(byOfficer.status).toBe(201);
    expect((await call('officerA', 'PUT', `/calls/campaigns/${(byOfficer.body as { id: string }).id}`, { archived: true })).status).toBe(204);
    const made = await call('manager', 'POST', '/calls/campaigns', { name, minDaysLate: 60, minAmount: 100000, creditorId: test.s.creditorB });
    expect(made.status).toBe(201);
    const id = (made.body as { id: string }).id;
    // Two campaigns offered never share a name, whatever the case of the letters.
    expect(
      (await call('director', 'POST', '/calls/campaigns', { name: name.toUpperCase(), minDaysLate: 0, minAmount: null, creditorId: null })).body,
    ).toMatchObject({
      code: 'NAME_TAKEN',
    });
    expect((await call('director', 'POST', '/calls/campaigns', { name: 'Autre', minDaysLate: 0, minAmount: null, creditorId: randomUUID() })).status).toBe(422);
    expect((await call('director', 'POST', '/calls/campaigns', { name: 'x'.repeat(61), minDaysLate: 0, minAmount: null, creditorId: null })).status).toBe(422);

    const seen = await list('officerA');
    expect(seen.canManage).toBe(true);
    expect(seen.campaigns.find((item) => item.id === id)).toMatchObject({ name, minDaysLate: 60, minAmount: 100000, creditorId: test.s.creditorB });
    const steering = await list('manager');
    expect(steering.campaigns.find((item) => item.id === id)).toMatchObject({ creditor: 'Créancier BETA-MARK', author: expect.any(String) });
    expect(steering.canManage).toBe(true);
    expect(steering.creditors.length).toBeGreaterThan(1);
    expect(await rows('SELECT action FROM audit_log WHERE entity_id = $1', [id])).toEqual([{ action: 'CALL_CAMPAIGN_ADDED' }]);

    expect((await call('director', 'PUT', `/calls/campaigns/${id}`, { archived: true })).status).toBe(204);
    expect((await list('officerA')).campaigns.some((item) => item.id === id)).toBe(false);
    // « Annuler »: taken back, unless another one took its name meanwhile.
    expect((await call('manager', 'PUT', `/calls/campaigns/${id}`, { archived: false })).status).toBe(204);
    expect((await list('officerA')).campaigns.some((item) => item.id === id)).toBe(true);
    expect((await call('developerAlone', 'GET', '/calls/campaigns')).status).toBe(403);
  });

  it('are created and archived by the Developer for the Director under the administrative delegation (question 410)', async () => {
    const name = `Délégué ${randomUUID().slice(0, 6)}`;
    const shown = await list('developer');
    expect(shown.canManage).toBe(true);
    expect(shown.creditors.length).toBeGreaterThan(1);
    const made = await call('developer', 'POST', '/calls/campaigns', { name, minDaysLate: 30, minAmount: null, creditorId: test.s.creditorB });
    expect(made.status).toBe(201);
    const id = (made.body as { id: string }).id;
    expect(await rows('SELECT created_by, on_behalf_of_id FROM call_campaigns WHERE id = $1', [id])).toEqual([
      { created_by: test.s.developer, on_behalf_of_id: test.s.director },
    ]);
    // Both names, wherever it is offered.
    for (const as of ['developer', 'officerA'])
      expect(
        (await list(as)).campaigns.find((item) => item.id === id),
        as,
      ).toMatchObject({ name, author: 'Devon TEST pour le compte de Dora TEST' });
    expect((await call('developer', 'PUT', `/calls/campaigns/${id}`, { archived: true })).status).toBe(204);
    expect((await list('officerA')).campaigns.some((item) => item.id === id)).toBe(false);
    expect((await call('developer', 'PUT', `/calls/campaigns/${id}`, { archived: false })).status).toBe(204);
    expect(await rows('SELECT action, actor_id, on_behalf_of_id FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at, id', [id])).toEqual(
      ['CALL_CAMPAIGN_ADDED', 'CALL_CAMPAIGN_ARCHIVED', 'CALL_CAMPAIGN_RESTORED'].map((action) => ({
        action,
        actor_id: test.s.developer,
        on_behalf_of_id: test.s.director,
      })),
    );
    // Without the delegation, the route lets nothing through; once the Director withdrew it (the session still naming it),
    // PostgreSQL lets nothing through either.
    expect((await call('developerAlone', 'PUT', `/calls/campaigns/${id}`, { archived: true })).status).toBe(403);
    const [withdrawn] = await rows<{ granted_by: string }>(
      "UPDATE delegations SET withdrawn_at = now(), withdrawn_by = granted_by WHERE kind = 'ADMINISTRATIVE' AND delegate_role = 'DEVELOPER' AND withdrawn_at IS NULL RETURNING granted_by",
    );
    try {
      expect((await call('developer', 'POST', '/calls/campaigns', { name: `${name} 2`, minDaysLate: 30, minAmount: null, creditorId: null })).status).toBe(403);
      expect((await call('developer', 'PUT', `/calls/campaigns/${id}`, { archived: true })).status).toBe(403);
    } finally {
      await rows("INSERT INTO delegations (kind, delegate_role, granted_by) VALUES ('ADMINISTRATIVE', 'DEVELOPER', $1)", [withdrawn!.granted_by]);
    }
    expect(await rows('SELECT name, archived_at FROM call_campaigns WHERE created_by = $1', [test.s.developer])).toEqual([{ name, archived_at: null }]);
  });

  it('bring their cases into the queue after what the day asks, under the rules of the calls', async () => {
    const made = await call('manager', 'POST', '/calls/campaigns', {
      name: `Bêta ${randomUUID().slice(0, 6)}`,
      minDaysLate: 200,
      minAmount: 300000,
      creditorId: test.s.creditorB,
    });
    const id = (made.body as { id: string }).id;
    const kept = await caseOf(test.s.officerA);
    const noLetter = await caseOf(test.s.officerA, { letter: false });
    const disputed = await caseOf(test.s.officerA, { status: 'DISPUTE' });
    const otherCreditor = await caseOf(test.s.officerA, { creditor: test.s.creditorA });
    const small = await caseOf(test.s.officerA, { cents: 1000 });
    const theirs = await caseOf(test.s.officerB);
    const promised = await caseOf(test.s.officerA);
    await rows(
      `INSERT INTO calls (case_id, creditor_id, direction, taken_by, started_at, ended_at, outcome, tcx_code, promise_cents, promise_on, promise_method, qualified_at)
       SELECT id, creditor_id, 'OUTBOUND', $2, now() - interval '30 days', now() - interval '30 days', 'PROMISE_TO_PAY', 'PROMESSE', 1000, DATE '2099-01-01', 'TRANSFER',
         now() - interval '30 days' FROM cases WHERE id = $1`,
      [promised, test.s.officerB],
    );
    // Two calls this week to its debtor, by a colleague: the cap of the calls is reached.
    const capped = await caseOf(test.s.officerA);
    await rows(
      "INSERT INTO calls (case_id, creditor_id, direction, taken_by, ended_at) SELECT id, creditor_id, 'OUTBOUND', $2, now() FROM cases, generate_series(1, 2) WHERE id = $1",
      [capped, test.s.officerB],
    );

    const shown = await queue('officerA', id);
    expect(shown.campaignId).toBe(id);
    expect(shown.campaign).toMatch(/^Bêta /u);
    const ids = shown.targets.map((item) => item.caseId);
    expect(shown.targets.find((item) => item.caseId === kept)).toMatchObject({
      kind: 'CAMPAIGN',
      priority: 'NORMAL',
      reason: expect.stringContaining('jours de retard'),
    });
    for (const left of [noLetter, disputed, otherCreditor, small, theirs, promised, capped]) expect(ids).not.toContain(left);
    // What the day asks comes first.
    const kinds = shown.targets.map((item) => item.kind);
    expect(kinds.indexOf('CAMPAIGN')).toBeGreaterThanOrEqual(kinds.filter((kind) => kind === 'MISSED' || kind === 'PROMISE').length);

    // The Director calls on their own cases only.
    expect((await queue('director', id)).targets.some((item) => item.caseId === kept)).toBe(false);
    // Without a campaign, or once it is archived: the calls of the day.
    const plain = await queue('officerA');
    expect(plain).toMatchObject({ campaign: DAY_CALLS, campaignId: null });
    expect(plain.targets.some((item) => item.kind === 'CAMPAIGN')).toBe(false);
    await call('manager', 'PUT', `/calls/campaigns/${id}`, { archived: true });
    expect(await queue('officerA', id)).toMatchObject({ campaign: DAY_CALLS, campaignId: null });
    // Anything else than an identifier is the calls of the day.
    expect(await queue('officerA', 'pas-un-identifiant')).toMatchObject({ campaign: DAY_CALLS, campaignId: null });
  });
});
