import { CALL_DISPUTE_REASONS, callDisputeRequest, callsData, incomingCall, shellData, TCX_LICENCES } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setServices, startApp, type TestApp } from '../../../test/app';
import { Database, type Transaction } from '../../platform/database/database';
import { Audit } from '../../platform/audit/audit';
import { Clock } from '../../platform/clock';
import { CONFIG } from '../../platform/config/config';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { Recordings } from '../../platform/storage/recordings';
import { PaymentLinks } from '../cases/payment-links';
import { Vault } from '../vault/vault';
import { CallsService } from './calls.service';
import { CallCampaigns } from './campaigns';
import { createLogger } from '../../platform/logging/logger';
import { readPresence, readRinging, telephonyOf } from './calls.jobs';
import { CallControlTelephony, NoApiTelephony, SimulatedTelephony, TelephonyError, type Telephony } from './telephony';

let test: TestApp;
let jobs: Database;
/** With the rights of the worker, as the clock runs it. */
const asWorker = <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => jobs.run({ kind: 'worker', job: 'test' }, work);
let reference = 70_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
const SHEET = {
  outcome: 'NO_ANSWER',
  tcxCode: 'NON_REPONSE',
  interlocutor: 'standard',
  notes: '',
  promise: null,
  alreadyPaid: null,
  dispute: null,
  absent: null,
  months: null,
  recall: null,
  announced: true,
  sendRecap: false,
};
/** A debtor, and a case of it held by `officer`, with a call planned in the agenda for today. */
const caseOf = async (officer: string | null, debtorName: string, debtor?: string, creditor = test.s.creditorA) => {
  const id = debtor ?? (await rows<{ id: string }>("INSERT INTO debtors (kind, name, siren) VALUES ('COMPANY', $1, NULL) RETURNING id", [debtorName]))[0]!.id;
  const [made] = await rows<{ id: string; creditor_id: string }>(
    'INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, contact_name) VALUES ($1, $2, $3, $4, $5) RETURNING id, creditor_id',
    [`LGR-2026-${(reference += 1)}`, creditor, id, officer, 'Julien Ferrand'],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, $3, '2026-01-01', '2026-02-01', 482000, 482000)",
    [made!.id, made!.creditor_id, `F-${reference}`],
  );
  await rows(
    "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, is_primary) VALUES ($1, $2, 'PHONE', 'Standard', '04 72 18 45 90', $3, 'CREDITOR', 'VERIFIED', true)",
    [made!.id, made!.creditor_id, `04${String(reference).padStart(8, '0')}`],
  );
  await rows("INSERT INTO planned_reminders (case_id, creditor_id, kind, due_on, title, created_by) VALUES ($1, $2, 'CALL', $3, 'Promesse non tenue', $4)", [
    made!.id,
    made!.creditor_id,
    today(),
    test.s.manager,
  ]);
  return { id: made!.id, debtor: id, phone: `04${String(reference).padStart(8, '0')}` };
};
const queue = async (as: string) => callsData.parse((await call(as, 'GET', '/calls')).body);

beforeAll(async () => {
  test = await startApp();
  jobs = new Database(test.database.url('jobs'));
});
afterAll(async () => {
  await jobs.close();
  await test.stop();
});

describe('the queue of the calls', () => {
  it('sends no queue in production while the telephony is « Simulé »: the page shows its examples (11/12/2026)', async () => {
    const mine = await caseOf(test.s.officerA, 'Bâtiplus Démonstration');
    expect((await queue('officerA')).demo).toBe(false);
    const production = new CallsService(
      test.pool,
      test.app.get(Outbox),
      test.app.get(Clock),
      { ...test.app.get(CONFIG), NODE_ENV: 'production' },
      test.app.get(PaymentLinks),
      test.app.get(RateLimits),
      test.app.get(Recordings),
      test.app.get(Vault),
      test.app.get(Audit),
      test.app.get(CallCampaigns),
    );
    const actor = { kind: 'staff', userId: test.s.officerA, role: 'CLAIMS_OFFICER', delegations: [] } as const;
    const shown = await test.pool.run(actor, () => production.queue(actor));
    expect(shown).toMatchObject({ demo: true, targets: [], active: null });
    expect(JSON.stringify(shown)).not.toContain(mine.id);
    // Nor in the counter of the menu.
    expect(await test.pool.run(actor, () => production.waiting(actor))).toBe(0);
  });

  it('counts in the menu the cases still to call, as the page shows them, until the call is qualified (25/12/2026)', async () => {
    const counted = async (as: string) => shellData.parse((await call(as, 'GET', '/shell')).body).counts.callQueue;
    const left = async (as: string) => (await queue(as)).targets.filter((item) => !item.doneOutcome).length;
    const before = { officerA: await counted('officerA'), officerB: await counted('officerB') };
    const mine = await caseOf(test.s.officerA, 'Bâtiplus Compteur');
    expect(await counted('officerA')).toBe(before.officerA + 1);
    expect(await counted('officerA')).toBe(await left('officerA'));
    expect(await counted('officerB')).toBe(before.officerB);
    await rows(
      `INSERT INTO calls (case_id, creditor_id, direction, taken_by, started_at, ended_at, outcome, tcx_code, qualified_at)
       VALUES ($1, $2, 'OUTBOUND', $3, now(), now(), 'NO_ANSWER', 'NON_REPONSE', now())`,
      [mine.id, test.s.creditorA, test.s.officerA],
    );
    expect(await counted('officerA')).toBe(before.officerA);
    expect(await counted('officerA')).toBe(await left('officerA'));
  });

  it('offers the calls planned up to today on the cases one acts on, with what the screen shows', async () => {
    const mine = await caseOf(test.s.officerA, 'Bâtiplus Appels');
    const theirs = await caseOf(test.s.officerB, 'Garage Appels');
    const shown = await queue('officerA');
    const target = shown.targets.find((item) => item.caseId === mine.id);
    expect(target).toMatchObject({
      kind: 'CALL',
      debtor: 'Bâtiplus Appels',
      contact: 'Julien Ferrand',
      amount: 482000,
      reason: 'Promesse non tenue',
      ai: null,
    });
    expect(target?.coordinates).toEqual([expect.objectContaining({ kind: 'PHONE', value: '04 72 18 45 90', status: 'VERIFIED', primary: true })]);
    expect(shown.targets.some((item) => item.caseId === theirs.id)).toBe(false);
    // Outside production, 3CX is simulated: connected; the address of the instance is not typed yet.
    expect(shown).toMatchObject({ tcx: 'CONNECTED', pbxUrl: null, line: '01 87 88 02 98', campaign: 'Appels du jour' });
    // The Director calls on their own cases only; the Developer, in his own name, on those of the officers (19/12/2026).
    expect((await queue('director')).targets.some((item) => item.caseId === mine.id)).toBe(false);
    expect((await queue('developerAlone')).targets.some((item) => item.caseId === mine.id)).toBe(true);
  });

  it('says beside an address what Resend said of its reminders, and the history of the coordinates in words', async () => {
    const made = await caseOf(test.s.officerA, 'Bâtiplus Rebonds');
    const email = async (label: string, value: string) =>
      (
        await rows<{ id: string }>(
          "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, is_primary) SELECT id, creditor_id, 'EMAIL', $2, $3, $3, 'CREDITOR', 'VERIFIED', false FROM cases WHERE id = $1 RETURNING id",
          [made.id, label, value],
        )
      )[0]!.id;
    /** A reminder sent to the address, and what Resend said of it. */
    const sent = async (contact: string, facts: string) => {
      const [{ id }] = (await rows<{ id: string }>(
        `INSERT INTO sendings (case_id, creditor_id, channel, template, level, contact_id, created_by, created_at)
         SELECT c.id, c.creditor_id, 'EMAIL', 'FRIENDLY', 1, $2, $3, '2026-11-12T07:00:00Z' FROM cases c WHERE c.id = $1 RETURNING id`,
        [made.id, contact, test.s.officerA],
      )) as [{ id: string }];
      await rows("UPDATE sendings SET status = 'UNCERTAIN' WHERE id = $1", [id]);
      await rows(
        `UPDATE sendings SET status = 'SENT', sent_at = created_at + interval '1 second', confirmed_at = created_at + interval '1 second', ${facts} WHERE id = $1`,
        [id],
      );
    };
    const bounced = await email('Dirigeant', 'dirigeant@rebonds.test');
    const delivered = await email('Comptabilité', 'compta@rebonds.test');
    const complained = await email('Direction', 'direction@rebonds.test');
    await sent(bounced, "undelivered_at = '2026-11-12T07:03:00Z', undelivered_reason = 'HARD_BOUNCE'");
    await sent(delivered, "delivered_at = '2026-11-05T09:00:00Z'");
    await sent(complained, "delivered_at = '2026-11-12T07:01:00Z', complained_at = '2026-11-13T08:00:00Z'");
    // Marked as wrong by the application, as the worker does (question 224); the complaint by a colleague.
    for (const [contact, by, label] of [
      [bounced, null, 'Application'],
      [complained, test.s.officerA, 'Agent A'],
    ] as const) {
      await rows("UPDATE case_contacts SET status = 'INVALID', is_primary = false, invalidated_at = '2026-11-14T08:00:00Z' WHERE id = $1", [contact]);
      await rows(
        "INSERT INTO case_contact_events (case_id, creditor_id, contact_id, actor_id, actor_label, what) SELECT case_id, creditor_id, id, $2, $3, 'INVALIDATED' FROM case_contacts WHERE id = $1",
        [contact, by, label],
      );
    }
    const target = (await queue('officerA')).targets.find((item) => item.caseId === made.id)!;
    const noteOf = (id: string) => target.coordinates.find((item) => item.id === id)?.note;
    expect(noteOf(bounced)).toBe('rebond Resend le 12/11');
    expect(noteOf(delivered)).toBe('relance distribuée le 05/11');
    // Marked by a colleague: nothing of Resend is said for it.
    expect(noteOf(complained)).toMatch(/^ajouté le /u);
    expect(target.coordinates.find((item) => item.kind === 'PHONE')?.note).toMatch(/^ajouté le /u);
    expect(target.coordinateHistory.map((item) => item.text).sort()).toEqual(
      ['Agent A · E-mail marqué invalide', 'Application · Adresse e-mail marquée invalide (Rebond Resend)'].sort(),
    );
    // Neither the address nor the number in the history.
    expect(JSON.stringify(target.coordinateHistory)).not.toContain('@');
  });

  it('leaves out a debtor whose cap of calls is reached this week, whatever the creditor; a missed call stays', async () => {
    const mine = await caseOf(test.s.officerA, 'Plafond Appels');
    const theirs = await caseOf(test.s.officerB, '', mine.debtor, test.s.creditorB);
    // Two calls a week by default: placed by colleagues, on another case of the same debtor. A second hang-up of the same
    // caller ends the same call; the manager's is another one (no call moved back in time: on Monday morning, it would
    // fall in the week before).
    for (let index = 0; index < 2; index += 1) expect((await call('officerB', 'POST', `/calls/${theirs.id}/hangup`)).status).toBe(204);
    expect((await call('manager', 'POST', `/calls/${theirs.id}/hangup`)).status).toBe(204);
    expect(await rows('SELECT count(*)::int AS count FROM calls WHERE case_id = $1', [theirs.id])).toEqual([{ count: 2 }]);
    expect((await queue('officerA')).targets.some((item) => item.caseId === mine.id)).toBe(false);
    // A call missed this week is answered by calling back: exempt.
    await asWorker((tx) => tx.$queryRaw`SELECT app.record_incoming_call(${mine.phone}, '201', ${`missed-${reference}`})`);
    const missed = (await queue('officerA')).targets.find((item) => item.caseId === mine.id);
    expect(missed).toMatchObject({ kind: 'MISSED', priority: 'HIGH', slot: 'Maintenant' });
  });

  describe('offers back a promise of payment whose day has passed without the money (07/12/2026)', () => {
    /** A day of Paris, `ago` days before today, at noon: the same day whatever the hour of the test. */
    const noonAgo = (ago: number) => `((now() AT TIME ZONE 'Europe/Paris')::date - ${ago} + time '12:00') AT TIME ZONE 'Europe/Paris'`;
    const dayAgo = (ago: number) =>
      new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', day: '2-digit', month: '2-digit' }).format(
        new Date(Date.parse(`${today()}T12:00:00Z`) - ago * 86_400_000),
      );
    /**
     * A case of `officer` with no call planned, and a promise of `cents` noted `madeAgo` days ago for `dueAgo` days ago.
     * Noted a week ago or more, the promise is out of the week: it never counts in the cap of calls of these tests.
     */
    const promised = async (name: string, cents: number, madeAgo: number, dueAgo: number, officer = test.s.officerA) => {
      const made = await caseOf(officer, name);
      await rows('DELETE FROM planned_reminders WHERE case_id = $1', [made.id]);
      await promise(made.id, cents, madeAgo, dueAgo, officer);
      return made;
    };
    const promise = (id: string, cents: number, madeAgo: number, dueAgo: number, officer = test.s.officerA) =>
      rows(
        `INSERT INTO calls (case_id, creditor_id, direction, taken_by, started_at, ended_at, outcome, tcx_code, promise_cents, promise_on, promise_method, qualified_at)
         SELECT id, creditor_id, 'OUTBOUND', $2, ${noonAgo(madeAgo)}, ${noonAgo(madeAgo)}, 'PROMISE_TO_PAY', 'PROMESSE', $3,
           (now() AT TIME ZONE 'Europe/Paris')::date - $4::int, 'TRANSFER', ${noonAgo(madeAgo)} FROM cases WHERE id = $1`,
        [id, officer, cents, dueAgo],
      );
    let cheque = 4_000_000;
    /** A cheque received `ago` days ago; returned unpaid, its allocation is reversed, as the API does. */
    const pay = (id: string, cents: number, ago: number, status: 'RECEIVED' | 'BOUNCED' = 'RECEIVED') =>
      rows(
        `WITH p AS (INSERT INTO payments (case_id, creditor_id, method, amount_cents, status, received_on, bounced_at, cheque_number, bank, recorded_by)
           SELECT id, creditor_id, 'CHEQUE', $2, $3::payment_status, (now() AT TIME ZONE 'Europe/Paris')::date - $4::int,
             CASE WHEN $3::payment_status = 'BOUNCED' THEN now() END, $5, 'BNP', $6 FROM cases WHERE id = $1 RETURNING id, case_id, creditor_id),
         a AS (INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents)
           SELECT p.case_id, p.creditor_id, p.id, 'OVERPAYMENT', $2 FROM p RETURNING id, case_id, creditor_id, payment_id)
         INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents, reverses_id)
         SELECT a.case_id, a.creditor_id, a.payment_id, 'OVERPAYMENT', -$2::int, a.id FROM a WHERE $3::payment_status = 'BOUNCED'`,
        [id, cents, status, ago, String((cheque += 1)), test.s.manager],
      );
    const entryOf = async (id: string, as = 'officerA') => (await queue(as)).targets.find((item) => item.caseId === id);

    it('the day after the promised day, in high priority, with what came since the call', async () => {
      const nothing = await promised('Promesse Rien Appels', 100_000, 8, 2);
      const entry = await entryOf(nothing.id);
      expect(entry).toMatchObject({ kind: 'PROMISE', priority: 'HIGH', slot: 'Maintenant' });
      expect(entry?.reason.replace(/\s/gu, ' ')).toBe(`Promesse non tenue : 1 000 € pour le ${dayAgo(2)} · rappeler`);
      const part = await promised('Promesse Partielle Appels', 100_000, 8, 1);
      await pay(part.id, 40_000, 3);
      expect((await entryOf(part.id))?.reason.replace(/\s/gu, ' ')).toBe(`Promesse non tenue : 1 000 € pour le ${dayAgo(1)}, 400 € reçus · rappeler`);
      // A cheque returned unpaid brings nothing.
      const bounced = await promised('Promesse Impayé Appels', 100_000, 8, 1);
      await pay(bounced.id, 100_000, 3, 'BOUNCED');
      expect((await entryOf(bounced.id))?.kind).toBe('PROMISE');
      // Only to whoever acts on the case.
      expect(await entryOf(nothing.id, 'officerB')).toBeUndefined();
    });

    it('not before the day has passed, nor once the money came, even late, nor a month after', async () => {
      const due = await promised('Promesse Du Jour Appels', 100_000, 8, 0);
      const kept = await promised('Promesse Tenue Appels', 100_000, 8, 2);
      await pay(kept.id, 100_000, 3);
      const late = await promised('Promesse En Retard Appels', 100_000, 8, 3);
      await pay(late.id, 100_000, 1);
      const old = await promised('Promesse Ancienne Appels', 100_000, 40, 31);
      const shown = (await queue('officerA')).targets.map((item) => item.caseId);
      for (const made of [due, kept, late, old]) expect(shown).not.toContain(made.id);
      // Thirty days after the day, still offered.
      expect((await entryOf((await promised('Promesse Trente Jours Appels', 100_000, 35, 30)).id))?.kind).toBe('PROMISE');
    });

    it('not once called back after the day, replaced by a later promise, in dispute, under a plan, or closed', async () => {
      const called = await promised('Promesse Rappelée Appels', 100_000, 8, 3);
      await rows(
        `INSERT INTO calls (case_id, creditor_id, direction, taken_by, started_at, ended_at, outcome, tcx_code, qualified_at)
         SELECT id, creditor_id, 'OUTBOUND', $2, ${noonAgo(1)}, ${noonAgo(1)}, 'NO_ANSWER', 'NON_REPONSE', ${noonAgo(1)} FROM cases WHERE id = $1`,
        [called.id, test.s.officerA],
      );
      const replaced = await promised('Promesse Remplacée Appels', 100_000, 8, 3);
      await promise(replaced.id, 100_000, 1, -5);
      const disputed = await promised('Promesse Litige Appels', 100_000, 8, 3);
      await rows("UPDATE cases SET status = 'DISPUTE' WHERE id = $1", [disputed.id]);
      const planned = await promised('Promesse Échéancier Appels', 100_000, 8, 3);
      await rows(
        `INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
         SELECT id, creditor_id, 482000, 6, 'TRANSFER', (now() AT TIME ZONE 'Europe/Paris')::date + 10, 'ACTIVE', 6, false, $2 FROM cases WHERE id = $1`,
        [planned.id, test.s.officerA],
      );
      const closed = await promised('Promesse Close Appels', 100_000, 8, 3);
      await rows("UPDATE cases SET status = 'LOST', closed_on = current_date WHERE id = $1", [closed.id]);
      const shown = (await queue('officerA')).targets.map((item) => item.caseId);
      for (const made of [called, replaced, disputed, planned, closed]) expect(shown).not.toContain(made.id);
    });

    it('counts in the cap of calls of the debtor: not exempt', async () => {
      const mine = await promised('Promesse Plafond Appels', 100_000, 9, 2);
      const theirs = await caseOf(test.s.officerB, '', mine.debtor, test.s.creditorB);
      expect((await entryOf(mine.id))?.kind).toBe('PROMISE');
      expect((await call('officerB', 'POST', `/calls/${theirs.id}/hangup`)).status).toBe(204);
      expect((await call('manager', 'POST', `/calls/${theirs.id}/hangup`)).status).toBe(204);
      expect(await entryOf(mine.id)).toBeUndefined();
    });
  });
});

describe('a call and its sheet', () => {
  it('is ended and qualified by whoever acts on the case; the Director only on theirs', async () => {
    const mine = await caseOf(test.s.officerA, 'Fromagerie Appels');
    expect((await call('officerB', 'POST', `/calls/${mine.id}/hangup`)).status).toBe(404);
    expect((await call('director', 'POST', `/calls/${mine.id}/hangup`)).status).toBe(403);
    expect((await call('officerA', 'POST', `/calls/${mine.id}/hangup`)).status).toBe(204);
    // 3CX is asked to drop what is under way on the extension.
    expect(await rows("SELECT name FROM outbox WHERE name = 'tcx-drop' AND payload->>'case' = $1", [mine.id])).toEqual([{ name: 'tcx-drop' }]);
    // A code that is not the one of its qualification, a promise without its outcome: refused.
    expect((await call('officerA', 'POST', `/calls/${mine.id}/qualification`, { ...SHEET, tcxCode: 'PROMESSE' })).status).toBe(422);
    expect(
      (
        await call('officerA', 'POST', `/calls/${mine.id}/qualification`, {
          ...SHEET,
          promise: { amount: 100, date: '2026-12-31', method: 'TRANSFER', invoices: ['F-1'] },
        })
      ).status,
    ).toBe(422);
    // A recap tells what was said: not after a call nobody answered, nor without the address the confirmation showed.
    expect((await call('officerA', 'POST', `/calls/${mine.id}/qualification`, { ...SHEET, sendRecap: true, recapRecipient: 'a@b.fr' })).status).toBe(422);
    expect(
      (
        await call('officerA', 'POST', `/calls/${mine.id}/qualification`, {
          ...SHEET,
          outcome: 'CALLBACK',
          tcxCode: 'RAPPEL',
          recall: 'tomorrow',
          sendRecap: true,
        })
      ).status,
    ).toBe(422);
    const promise = { amount: 1860000, date: '2026-12-31', method: 'TRANSFER', invoices: [`F-${reference}`] };
    expect(
      (
        await call('officerA', 'POST', `/calls/${mine.id}/qualification`, {
          ...SHEET,
          outcome: 'PROMISE_TO_PAY',
          tcxCode: 'PROMESSE',
          notes: 'Virement vendredi',
          promise,
        })
      ).status,
    ).toBe(204);
    // One call: the one ended, now qualified; the call planned for today is done; the history says it, without the notes.
    expect(
      await rows('SELECT outcome, tcx_code, notes, promise_cents::int AS cents, ended_at IS NOT NULL AS ended FROM calls WHERE case_id = $1', [mine.id]),
    ).toEqual([{ outcome: 'PROMISE_TO_PAY', tcx_code: 'PROMESSE', notes: 'Virement vendredi', cents: 1860000, ended: true }]);
    expect(await rows("SELECT done_at IS NOT NULL AS done FROM planned_reminders WHERE case_id = $1 AND kind = 'CALL'", [mine.id])).toEqual([{ done: true }]);
    const [event] = await rows<{ title: string; detail: string }>("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'CALL_QUALIFIED'", [
      mine.id,
    ]);
    expect({ ...event, detail: event?.detail.replace(/\s/gu, ' ') }).toEqual({ title: 'Appel', detail: 'Promesse de paiement · 18 600 € le 31/12' });
    // Called today: still in the queue, with its outcome; counted in the session.
    const shown = await queue('officerA');
    expect(shown.targets.find((item) => item.caseId === mine.id)?.doneOutcome).toBe('PROMISE_TO_PAY');
    expect(shown.stats.promises).toMatch(/^\d+ · /u);
  });

  it('plans a callback, and takes the sheet back with it', async () => {
    const mine = await caseOf(test.s.officerA, 'Rappel Appels');
    expect(
      (await call('officerA', 'POST', `/calls/${mine.id}/qualification`, { ...SHEET, outcome: 'CALLBACK', tcxCode: 'RAPPEL', recall: 'tomorrow' })).status,
    ).toBe(204);
    const [planned] = await rows<{ id: string; due_on: string; due_time: string }>(
      'SELECT r.id, r.due_on::text, r.due_time FROM planned_reminders r JOIN calls c ON c.recall_reminder_id = r.id WHERE c.case_id = $1',
      [mine.id],
    );
    expect(planned?.due_time).toBe('10:00');
    expect(planned!.due_on > today()).toBe(true);
    expect((await call('officerA', 'DELETE', `/calls/${mine.id}/qualification`)).status).toBe(204);
    expect(await rows('SELECT outcome, recall_reminder_id FROM calls WHERE case_id = $1', [mine.id])).toEqual([{ outcome: null, recall_reminder_id: null }]);
    expect(await rows('SELECT id FROM planned_reminders WHERE id = $1', [planned!.id])).toEqual([]);
    expect(await rows("SELECT title FROM case_events WHERE case_id = $1 AND kind = 'CALL_UNQUALIFIED'", [mine.id])).toEqual([
      { title: 'Fiche d’appel annulée' },
    ]);
    // Nothing more to take back: nothing happens.
    expect((await call('officerA', 'DELETE', `/calls/${mine.id}/qualification`)).status).toBe(204);
  });

  it('is never written on the call of a colleague, nor removed, even straight in PostgreSQL', async () => {
    const mine = await caseOf(test.s.officerA, 'Équipe Appels');
    expect((await call('officerA', 'POST', `/calls/${mine.id}/hangup`)).status).toBe(204);
    const [line] = await rows<{ id: string }>('SELECT id FROM calls WHERE case_id = $1', [mine.id]);
    // The manager acts on the case, not on the call of the officer.
    const manager = { kind: 'staff' as const, userId: test.s.manager, role: 'COLLECTION_MANAGER' as const, delegations: [] };
    expect(await test.pool.run(manager, (tx) => tx.call.updateMany({ where: { id: line!.id }, data: { notes: 'x' } }))).toEqual({ count: 0 });
    await expect(test.pool.run(manager, (tx) => tx.call.deleteMany({ where: { id: line!.id } }))).rejects.toThrow();
  });

  it('has no suggestion of the assistant to decide yet', async () => {
    const mine = await caseOf(test.s.officerA, 'IA Appels');
    expect((await call('officerA', 'POST', `/calls/${mine.id}/ai-decision`, { decision: 'ACCEPTED' })).status).toBe(404);
  });
});

describe('a dispute said on the phone', () => {
  const dispute = (reason: string, suspendReminders: boolean) => ({
    ...SHEET,
    outcome: 'DISPUTE',
    tcxCode: 'LITIGE',
    interlocutor: 'Julien Ferrand',
    dispute: { reason, suspendReminders, askCreditor: false },
  });
  const statusOf = async (id: string) => (await rows<{ status: string }>('SELECT status FROM cases WHERE id = $1', [id]))[0]?.status;
  /** What the sheets wrote in the history of the case, in order. */
  const history = (id: string) =>
    rows<{ title: string; detail: string | null }>(
      "SELECT title, detail FROM case_events WHERE case_id = $1 AND kind IN ('CALL_QUALIFIED', 'CALL_DISPUTE', 'CALL_DISPUTE_UNDONE', 'CALL_UNQUALIFIED') ORDER BY occurred_at, id",
      [id],
    );
  const staff = (userId: string, role: 'CLAIMS_OFFICER' | 'COLLECTION_MANAGER') => ({ kind: 'staff' as const, userId, role, delegations: [] });

  it('puts the case in dispute when the reminders are suspended, says it with its reason, and is taken back with the sheet', async () => {
    const mine = await caseOf(test.s.officerA, 'Litige Appels');
    await rows("UPDATE cases SET status = 'REMINDER' WHERE id = $1", [mine.id]);
    expect((await call('officerA', 'POST', `/calls/${mine.id}/qualification`, dispute('Montant erroné', true))).status).toBe(204);
    expect(await statusOf(mine.id)).toBe('DISPUTE');
    expect(await history(mine.id)).toEqual([
      { title: 'Appel', detail: 'Litige' },
      { title: 'Passage en litige', detail: 'Montant erroné' },
    ]);
    // Suspended as by a contestation of the debtor: nothing asks for a payment any more.
    expect((await call('officerA', 'POST', `/cases/${mine.id}/payment-links`, { channel: 'SMS', recipient: '0612487703' })).body).toEqual({
      code: 'CASE_DISPUTED',
    });
    // « Annuler » of the toast: the status it had, said in the history.
    expect((await call('officerA', 'DELETE', `/calls/${mine.id}/qualification`)).status).toBe(204);
    expect(await statusOf(mine.id)).toBe('REMINDER');
    expect((await history(mine.id)).slice(2)).toEqual([
      { title: 'Passage en litige annulé', detail: null },
      { title: 'Fiche d’appel annulée', detail: null },
    ]);
    expect(await rows('SELECT outcome, status_before_dispute FROM calls WHERE case_id = $1', [mine.id])).toEqual([
      { outcome: null, status_before_dispute: null },
    ]);
  });

  it('notes the call alone when the reminders are not suspended, and leaves a case in dispute or in litigation as it is', async () => {
    const noted = await caseOf(test.s.officerA, 'Litige Noté Appels');
    expect((await call('officerA', 'POST', `/calls/${noted.id}/qualification`, dispute('Facture non reçue', false))).status).toBe(204);
    expect(await statusOf(noted.id)).toBe('NEW');
    expect(await history(noted.id)).toEqual([{ title: 'Appel', detail: 'Litige' }]);
    for (const status of ['DISPUTE', 'LITIGATION']) {
      const held = await caseOf(test.s.officerA, `Litige ${status} Appels`);
      await rows('UPDATE cases SET status = $2::case_status WHERE id = $1', [held.id, status]);
      expect((await call('officerA', 'POST', `/calls/${held.id}/qualification`, dispute('Avoir en attente', true))).status).toBe(204);
      expect(await statusOf(held.id)).toBe(status);
      expect(await history(held.id)).toEqual([{ title: 'Appel', detail: 'Litige' }]);
      // Nothing to give back.
      expect((await call('officerA', 'DELETE', `/calls/${held.id}/qualification`)).status).toBe(204);
      expect(await statusOf(held.id)).toBe(status);
    }
  });

  it('writes in the history a reason of the sheet only, and refuses any other before anything is written', async () => {
    const mine = await caseOf(test.s.officerA, 'Motif Libre Appels');
    expect(await call('officerA', 'POST', `/calls/${mine.id}/qualification`, dispute('Livraison incomplète selon M. Ferrand', true))).toMatchObject({
      status: 422,
      body: { code: 'INVALID', fields: ['dispute.reason'] },
    });
    expect(await rows('SELECT id FROM calls WHERE case_id = $1', [mine.id])).toEqual([]);
    // Each reason the sheet offers is taken by PostgreSQL as well.
    for (const reason of CALL_DISPUTE_REASONS) {
      const made = await caseOf(test.s.officerA, `Motif ${reason} Appels`);
      expect((await call('officerA', 'POST', `/calls/${made.id}/qualification`, dispute(reason, true))).status).toBe(204);
      expect(await rows("SELECT detail FROM case_events WHERE case_id = $1 AND kind = 'CALL_DISPUTE'", [made.id])).toEqual([{ detail: reason }]);
    }
  });

  it('is checked again by PostgreSQL: a sheet « Litige » of the caller, on a case they act on, with a reason of the list', async () => {
    const mine = await caseOf(test.s.officerA, 'Contrôle Litige Appels');
    expect((await call('officerA', 'POST', `/calls/${mine.id}/qualification`, dispute('Montant erroné', false))).status).toBe(204);
    const [line] = await rows<{ id: string }>('SELECT id FROM calls WHERE case_id = $1', [mine.id]);
    // The manager acts on the case, not on the call of the officer; a colleague of other cases acts on neither.
    for (const actor of [staff(test.s.manager, 'COLLECTION_MANAGER'), staff(test.s.officerB, 'CLAIMS_OFFICER')])
      await expect(test.pool.run(actor, (tx) => tx.$executeRaw`SELECT app.dispute_by_call(${line!.id}::uuid, 'Montant erroné')`)).rejects.toThrow();
    const officer = staff(test.s.officerA, 'CLAIMS_OFFICER');
    await expect(test.pool.run(officer, (tx) => tx.$executeRaw`SELECT app.dispute_by_call(${line!.id}::uuid, 'Texte libre')`)).rejects.toThrow();
    expect(await statusOf(mine.id)).toBe('NEW');
    // The same call, by the one who took it, with a reason of the list: taken.
    await test.pool.run(officer, (tx) => tx.$executeRaw`SELECT app.dispute_by_call(${line!.id}::uuid, 'Montant erroné')`);
    expect(await statusOf(mine.id)).toBe('DISPUTE');
  });

  it('asks the creditor in « Demandes » with « Demander l’avis du créancier », or refuses the whole sheet (07/12/2026)', async () => {
    const mine = await caseOf(test.s.officerA, 'Avis Créancier Appels');
    await rows("UPDATE cases SET status = 'REMINDER' WHERE id = $1", [mine.id]);
    // The queue says how many accounts of the creditor's space a request tells, as app.ask_creditor counts them.
    const accounts = (await queue('officerA')).targets.find((item) => item.caseId === mine.id)?.creditorAccounts ?? 0;
    expect(accounts).toBeGreaterThan(0);
    const asking = (count?: number) => ({
      ...dispute('Montant erroné', true),
      dispute: { reason: 'Montant erroné', suspendReminders: true, askCreditor: true, accounts: count },
    });
    // Without the number the confirmation said, or with another one: nothing is written, the case is not in dispute.
    expect(await call('officerA', 'POST', `/calls/${mine.id}/qualification`, asking())).toMatchObject({ status: 422, body: { code: 'INVALID' } });
    expect((await call('officerA', 'POST', `/calls/${mine.id}/qualification`, asking(accounts + 1))).body).toEqual({ code: 'CHANGED' });
    expect(await rows('SELECT id FROM calls WHERE case_id = $1 AND qualified_at IS NOT NULL', [mine.id])).toEqual([]);
    expect(await statusOf(mine.id)).toBe('REMINDER');
    expect(await rows('SELECT id FROM creditor_requests WHERE case_id = $1', [mine.id])).toEqual([]);
    // Taken: the request waits in « Demandes », each account is told by the outbox, the history says it after the dispute.
    expect((await call('officerA', 'POST', `/calls/${mine.id}/qualification`, asking(accounts))).status).toBe(204);
    expect(await rows('SELECT topic, text, state FROM creditor_requests WHERE case_id = $1', [mine.id])).toEqual([
      { topic: 'OTHER', text: callDisputeRequest('Montant erroné'), state: 'OPEN' },
    ]);
    expect(await rows("SELECT count(*)::int AS told FROM outbox WHERE name = 'creditor-request' AND payload->>'case' = $1", [mine.id])).toEqual([
      { told: accounts },
    ]);
    expect(await statusOf(mine.id)).toBe('DISPUTE');
    expect(
      await rows(
        "SELECT title, detail FROM case_events WHERE case_id = $1 AND kind IN ('CALL_QUALIFIED', 'CALL_DISPUTE', 'CREDITOR_REQUEST') ORDER BY occurred_at, id",
        [mine.id],
      ),
    ).toEqual([
      { title: 'Appel', detail: 'Litige' },
      { title: 'Passage en litige', detail: 'Montant erroné' },
      { title: 'Demande au créancier', detail: 'Avis sur la contestation' },
    ]);
  });

  it('refuses the request, and the sheet with it, when the space of the creditor has no active account', async () => {
    const theirs = await caseOf(test.s.officerA, 'Avis Sans Compte Appels', undefined, test.s.creditorB);
    await rows('UPDATE creditors SET portal_enabled = false WHERE id = $1', [test.s.creditorB]);
    try {
      expect((await queue('officerA')).targets.find((item) => item.caseId === theirs.id)?.creditorAccounts).toBe(0);
      const sheet = {
        ...dispute('Facture non reçue', false),
        dispute: { reason: 'Facture non reçue', suspendReminders: false, askCreditor: true, accounts: 1 },
      };
      expect((await call('officerA', 'POST', `/calls/${theirs.id}/qualification`, sheet)).body).toEqual({ code: 'NO_CREDITOR_ACCOUNT' });
      expect(await rows('SELECT id FROM calls WHERE case_id = $1 AND qualified_at IS NOT NULL', [theirs.id])).toEqual([]);
      expect(await rows('SELECT id FROM creditor_requests WHERE case_id = $1', [theirs.id])).toEqual([]);
      // Unticked, the sheet is saved: nothing leaves.
      expect((await call('officerA', 'POST', `/calls/${theirs.id}/qualification`, dispute('Facture non reçue', false))).status).toBe(204);
    } finally {
      await rows('UPDATE creditors SET portal_enabled = true WHERE id = $1', [test.s.creditorB]);
    }
  });

  it('stays when « Annuler » comes after a contestation of the debtor, or after another sheet « Litige »', async () => {
    const contested = await caseOf(test.s.officerA, 'Contestation Appels');
    expect((await call('officerA', 'POST', `/calls/${contested.id}/qualification`, dispute('Montant erroné', true))).status).toBe(204);
    await rows(
      "INSERT INTO portal_messages (case_id, creditor_id, side, text, request_kind) SELECT id, creditor_id, 'DEBTOR', 'Je conteste.', 'DISPUTE' FROM cases WHERE id = $1",
      [contested.id],
    );
    const confirmed = await caseOf(test.s.officerA, 'Confirmation Appels');
    expect((await call('officerA', 'POST', `/calls/${confirmed.id}/qualification`, dispute('Montant erroné', true))).status).toBe(204);
    expect((await call('manager', 'POST', `/calls/${confirmed.id}/qualification`, dispute('Facture non reçue', false))).status).toBe(204);
    for (const held of [contested, confirmed]) {
      expect((await call('officerA', 'DELETE', `/calls/${held.id}/qualification`)).status).toBe(204);
      expect(await statusOf(held.id)).toBe('DISPUTE');
      expect((await history(held.id)).map((event) => event.title)).not.toContain('Passage en litige annulé');
    }
  });
});

describe('the recap of the calls on the case', () => {
  it('shows each call among the exchanges: the result, the duration and what follows', async () => {
    const mine = await caseOf(test.s.officerA, 'Récap Appels');
    expect(
      (
        await call('officerA', 'POST', `/calls/${mine.id}/qualification`, {
          ...SHEET,
          outcome: 'PROMISE_TO_PAY',
          tcxCode: 'PROMESSE',
          interlocutor: 'Julien Ferrand',
          notes: 'Note interne',
          promise: { amount: 1860000, date: '2026-12-31', method: 'TRANSFER', invoices: [`F-${reference}`] },
        })
      ).status,
    ).toBe(204);
    // Four minutes and thirty-two seconds, from the start of the call to its end.
    await rows("UPDATE calls SET ended_at = started_at + interval '272 seconds' WHERE case_id = $1", [mine.id]);
    const exchanges = async (as: string) =>
      ((await call(as, 'GET', `/cases/${mine.id}`)).body as { exchanges: { channel: string; title: string; text: string }[] }).exchanges.filter(
        (item) => item.channel === 'CALL',
      );
    const [promised] = await exchanges('officerA');
    expect({ ...promised, text: promised?.text.replace(/\s/gu, ' ') }).toMatchObject({
      title: 'Appel sortant · 4 min 32',
      text: 'Promesse de paiement de 18 600 € pour le 31/12 par virement avec Julien Ferrand.',
    });
    // The notes of the sheet stay on the call.
    expect(JSON.stringify(await exchanges('officerA'))).not.toContain('Note interne');
    // A callback: the day and the hour planned in the agenda.
    await rows("UPDATE calls SET started_at = started_at - interval '1 hour', ended_at = ended_at - interval '1 hour' WHERE case_id = $1", [mine.id]);
    expect(
      (await call('officerA', 'POST', `/calls/${mine.id}/qualification`, { ...SHEET, outcome: 'CALLBACK', tcxCode: 'RAPPEL', recall: 'tomorrow' })).status,
    ).toBe(204);
    const [callback, first] = await exchanges('officerA');
    expect(callback?.text).toMatch(/^Rappel demandé avec standard\. Rappel prévu le \d{2}\/\d{2} à 10:00\.$/u);
    expect(first?.title).toBe('Appel sortant · 4 min 32');
    // The Director reads the calls of every case; a colleague of another case reads nothing.
    expect(await exchanges('director')).toHaveLength(2);
    expect((await call('officerB', 'GET', `/cases/${mine.id}`)).status).toBe(403);
  });

  it('says a call unanswered and a missed call', async () => {
    const mine = await caseOf(test.s.officerA, 'Absent Appels');
    expect((await call('officerA', 'POST', `/calls/${mine.id}/qualification`, SHEET)).status).toBe(204);
    await rows(
      "INSERT INTO calls (case_id, creditor_id, direction, taken_by, phone, started_at) SELECT id, creditor_id, 'INBOUND', NULL, '0472184590', now() + interval '1 minute' FROM cases WHERE id = $1",
      [mine.id],
    );
    const body = (await call('officerA', 'GET', `/cases/${mine.id}`)).body as { exchanges: { channel: string; title: string; text: string }[] };
    expect(body.exchanges.filter((item) => item.channel === 'CALL').map(({ title, text }) => ({ title, text }))).toEqual([
      { title: 'Appel manqué', text: 'Appel manqué, à rappeler.' },
      { title: 'Appel sans réponse', text: 'Pas de réponse.' },
    ]);
  });
});

describe('an incoming call', () => {
  it('opens the window of whoever holds the extension it rings on, once', async () => {
    const mine = await caseOf(test.s.officerA, 'Entrant Appels');
    await rows("UPDATE users SET extension = '211' WHERE id = $1", [test.s.officerA]);
    expect(incomingCall.parse((await call('officerA', 'GET', '/calls/incoming')).body)).toEqual({ call: null });
    const ringing: Telephony = {
      simulated: false,
      drop: async () => undefined,
      ringing: async () => [
        { id: `in-${reference}`, caller: mine.phone, extension: '211' },
        // Unknown numbers open nothing.
        { id: `unknown-${reference}`, caller: '0999999999', extension: '211' },
      ],
      recording: async () => null,
      recordingFile: async () => null,
      presence: async () => [],
    };
    const logger = createLogger('silent');
    expect(await readRinging(asWorker, { vault: undefined as never, production: true, real: () => true, telephony: ringing }, logger)).toBe(1);
    // Read again: the same call is not noted twice.
    expect(await readRinging(asWorker, { vault: undefined as never, production: true, real: () => true, telephony: ringing }, logger)).toBe(0);
    const shown = incomingCall.parse((await call('officerA', 'GET', '/calls/incoming')).body);
    expect(shown.call).toMatchObject({ caseId: mine.id, company: 'Entrant Appels', name: 'Julien Ferrand' });
    expect(incomingCall.parse((await call('officerB', 'GET', '/calls/incoming')).body)).toEqual({ call: null });
    expect((await call('officerA', 'PUT', '/calls/incoming', { answered: true })).status).toBe(204);
    expect(incomingCall.parse((await call('officerA', 'GET', '/calls/incoming')).body)).toEqual({ call: null });
    expect(await rows('SELECT taken_by, answered_at IS NOT NULL AS answered FROM calls WHERE case_id = $1', [mine.id])).toEqual([
      { taken_by: test.s.officerA, answered: true },
    ]);
    await rows('UPDATE users SET extension = NULL WHERE id = $1', [test.s.officerA]);
  });
});

describe('a number told by the extension (26/12/2026)', () => {
  const told = async (as: string, phone: string) => incomingCall.parse((await call(as, 'POST', '/calls/incoming', { phone })).body).call;

  it('finds the case that has the number, for whoever reads it, however 3CX writes it', async () => {
    const mine = await caseOf(test.s.officerA, 'Annoncé Appels');
    for (const phone of [mine.phone, mine.phone.replace(/^0/u, '+33')])
      expect(await told('officerA', phone)).toMatchObject({ caseId: mine.id, company: 'Annoncé Appels' });
    expect(await told('officerB', mine.phone)).toBeNull();
    expect(await told('officerA', '0999999999')).toBeNull();
    expect((await call('officerA', 'POST', '/calls/incoming', { phone: 'x' })).status).toBe(422);
    // Asked, not answered: nothing is noted.
    expect(await rows('SELECT id FROM calls WHERE case_id = $1', [mine.id])).toEqual([]);
  });

  it('notes the call answered as received, once, and its sheet on it', async () => {
    const mine = await caseOf(test.s.officerA, 'Décroché Appels');
    const answer = (as: string) => call(as, 'PUT', '/calls/incoming', { answered: true, caseId: mine.id });
    expect((await answer('officerA')).status).toBe(204);
    expect((await answer('officerA')).status).toBe(204);
    expect((await answer('officerB')).status).toBe(404);
    // The Director reads the case of an officer, and does not act on it.
    expect((await answer('director')).status).toBe(403);
    expect((await call('officerA', 'POST', `/calls/${mine.id}/qualification`, SHEET)).status).toBe(204);
    expect(await rows('SELECT direction, taken_by, answered_at IS NOT NULL AS answered, outcome FROM calls WHERE case_id = $1', [mine.id])).toEqual([
      { direction: 'INBOUND', taken_by: test.s.officerA, answered: true, outcome: 'NO_ANSWER' },
    ]);
  });
});

describe('an incoming call for the Developer (question 410, in his own name since 19/12/2026)', () => {
  /** A call from the number of `made`, ringing on the extension of the Developer. */
  const ring = async (made: { phone: string }) => {
    const ringing: Telephony = {
      simulated: false,
      drop: async () => undefined,
      ringing: async () => [{ id: `in-${randomUUID()}`, caller: made.phone, extension: '212' }],
      recording: async () => null,
      recordingFile: async () => null,
      presence: async () => [],
    };
    expect(await readRinging(asWorker, { vault: undefined as never, production: true, real: () => true, telephony: ringing }, createLogger('silent'))).toBe(1);
  };
  const shown = async (as: string) => incomingCall.parse((await call(as, 'GET', '/calls/incoming')).body).call;

  it('opens on a case he acts on, and is taken in his own name, without any delegation (19/12/2026)', async () => {
    const mine = await caseOf(test.s.officerA, 'Entrant Délégué');
    await rows("UPDATE users SET extension = '212' WHERE id = $1", [test.s.developer]);
    try {
      expect(await shown('developerAlone')).toBeNull();
      // On a case of an officer: the window opens; answered, the call is his, in his own name.
      await ring(mine);
      expect(await shown('developerAlone')).toMatchObject({ caseId: mine.id, company: 'Entrant Délégué', name: 'Julien Ferrand' });
      expect((await call('developerAlone', 'PUT', '/calls/incoming', { answered: true })).status).toBe(204);
      expect(await shown('developerAlone')).toBeNull();
      expect(await rows('SELECT taken_by, on_behalf_of_id, answered_at IS NOT NULL AS answered FROM calls WHERE case_id = $1', [mine.id])).toEqual([
        { taken_by: test.s.developer, on_behalf_of_id: null, answered: true },
      ]);
    } finally {
      await rows('UPDATE users SET extension = NULL WHERE id = $1', [test.s.developer]);
    }
  });

  it('opens and is taken on a case of a Director too, in his own name (19/12/2026, « sans limite »)', async () => {
    const theirs = await caseOf(test.s.director, 'Entrant Directeur');
    await rows("UPDATE users SET extension = '212' WHERE id = $1", [test.s.developer]);
    try {
      await ring(theirs);
      expect(await shown('developerAlone')).toMatchObject({ caseId: theirs.id, company: 'Entrant Directeur' });
      expect((await call('developerAlone', 'PUT', '/calls/incoming', { answered: true })).status).toBe(204);
      expect(await rows('SELECT taken_by, on_behalf_of_id, answered_at IS NOT NULL AS answered FROM calls WHERE case_id = $1', [theirs.id])).toEqual([
        { taken_by: test.s.developer, on_behalf_of_id: null, answered: true },
      ]);
    } finally {
      await rows('UPDATE users SET extension = NULL WHERE id = $1', [test.s.developer]);
    }
  });
});

describe('the presence of the colleagues (question 243)', () => {
  const as = (presence: Telephony['presence']): Telephony => ({
    simulated: false,
    drop: async () => undefined,
    ringing: async () => [],
    recording: async () => null,
    recordingFile: async () => null,
    presence,
  });
  const setup = (telephony: Telephony) => ({ vault: undefined as never, production: true, real: () => true, telephony });
  const colleagues = async () => (await queue('officerA')).colleagues.filter((item) => ['221', '222', '223', '224'].includes(item.extension));

  it('names the state of each extension as the worker last read it at 3CX, and greys a transfer to whoever is busy or away', async () => {
    const people = [test.s.officerB, test.s.manager, test.s.director];
    for (const [index, id] of people.entries()) await rows('UPDATE users SET extension = $2 WHERE id = $1', [id, String(221 + index)]);
    try {
      expect((await colleagues()).map((item) => [item.extension, item.state, item.available])).toEqual([
        ['221', 'Statut inconnu', true],
        ['222', 'Statut inconnu', true],
        ['223', 'Statut inconnu', true],
      ]);
      const logger = createLogger('silent');
      const read = as(async () => [
        { extension: '221', state: 'ON_CALL' },
        { extension: '222', state: 'PAUSE' },
        { extension: '223', state: 'AVAILABLE' },
        { extension: '224', state: 'ABSENT' },
      ]);
      expect(await readPresence(asWorker, setup(read), logger)).toBe(4);
      expect((await colleagues()).map((item) => [item.extension, item.state, item.available])).toEqual([
        ['221', 'En appel', false],
        ['222', 'En pause', true],
        ['223', 'Disponible', true],
      ]);
      // Each reading replaces the last one: an extension no longer read is unknown again.
      expect(await readPresence(asWorker, setup(as(async () => [{ extension: '223', state: 'ABSENT' }])), logger)).toBe(1);
      expect((await colleagues()).map((item) => [item.extension, item.state, item.available])).toEqual([
        ['221', 'Statut inconnu', true],
        ['222', 'Statut inconnu', true],
        ['223', 'Absent', false],
      ]);
      // 3CX unreachable: nothing is written, and what was read is no longer shown after a minute.
      const unreachable = as(async () => {
        throw new TelephonyError('status 503');
      });
      expect(await readPresence(asWorker, setup(unreachable), logger)).toBeNull();
      expect((await colleagues()).find((item) => item.extension === '223')?.state).toBe('Absent');
      await rows("UPDATE extension_presence SET read_at = now() - interval '61 seconds'");
      expect((await colleagues()).find((item) => item.extension === '223')).toMatchObject({ state: 'Statut inconnu', available: true });
      // Simulated, as outside production: nothing is known.
      expect(await readPresence(asWorker, { vault: undefined as never, production: false, real: () => false }, logger)).toBe(0);
      expect(await rows('SELECT * FROM extension_presence')).toEqual([]);
    } finally {
      for (const id of people) await rows('UPDATE users SET extension = NULL WHERE id = $1', [id]);
    }
  });

  it('keeps only the lines that are states of an extension (the worker alone may write them: rights of the functions)', async () => {
    const [row] = await asWorker(
      (tx) =>
        tx.$queryRaw<{ kept: number }[]>`SELECT app.record_presence(${JSON.stringify([
          { extension: '231', state: 'AVAILABLE' },
          { extension: '231', state: 'PAUSE' },
          { extension: '2 31', state: 'AVAILABLE' },
          { extension: '232', state: 'Disponible' },
          'x',
        ])}::jsonb) AS kept`,
    );
    expect(row?.kept).toBe(1);
    expect(await rows('SELECT extension FROM extension_presence')).toEqual([{ extension: '231' }]);
    await rows('DELETE FROM extension_presence');
  });
});

describe('the licence of 3CX with 4 extensions, without the API (19/12/2026)', () => {
  /** The licence of 4 extensions for the time of `work`, then the one with the API again, as for the other tests. */
  const withoutApi = async (work: () => Promise<void>, mode = 'Simulé') => {
    await setServices(test.database, test.s.director, { TCX_LICENCE: TCX_LICENCES[1], TCX_ENV: mode });
    try {
      await work();
    } finally {
      await setServices(test.database, test.s.director, { TCX_LICENCE: TCX_LICENCES[0], TCX_ENV: 'Simulé' });
    }
  };
  const productionService = () =>
    new CallsService(
      test.pool,
      test.app.get(Outbox),
      test.app.get(Clock),
      { ...test.app.get(CONFIG), NODE_ENV: 'production' },
      test.app.get(PaymentLinks),
      test.app.get(RateLimits),
      test.app.get(Recordings),
      test.app.get(Vault),
      test.app.get(Audit),
      test.app.get(CallCampaigns),
    );

  it('asks 3CX nothing and shows no example: no ringing, no presence, no recording, nothing dropped', async () => {
    const setup = { vault: undefined as never, production: true, real: () => true, api: () => false };
    const telephony = await telephonyOf(asWorker, setup);
    expect(telephony).toBeInstanceOf(NoApiTelephony);
    expect(telephony!.simulated).toBe(false);
    expect(await telephony!.ringing()).toEqual([]);
    expect(await telephony!.presence()).toEqual([]);
    const query = { extension: '101', numbers: ['0472184590'], from: new Date(), to: new Date() };
    expect(await telephony!.recording(query)).toBeNull();
    expect(await telephony!.recordingFile(query)).toBeNull();
    await expect(telephony!.drop('101')).resolves.toBeUndefined();
    // The same outside production: the licence says what the firm holds.
    expect(await telephonyOf(asWorker, { ...setup, production: false })).toBeInstanceOf(NoApiTelephony);
    // With the API, as before: simulated outside production, nothing without the keys in production.
    expect(await telephonyOf(asWorker, { ...setup, production: false, api: () => true })).toBeInstanceOf(SimulatedTelephony);
    expect(await telephonyOf(asWorker, { ...setup, api: () => true })).toBeNull();
    // The clock reads nothing, and writes nothing.
    const logger = createLogger('silent');
    expect(await readRinging(asWorker, setup, logger)).toBe(0);
    expect(await readPresence(asWorker, setup, logger)).toBeNull();
  });

  it('needs neither keys nor address in production: the page is connected, nothing is summarized', async () => {
    await withoutApi(async () => {
      const actor = { kind: 'staff', userId: test.s.officerA, role: 'CLAIMS_OFFICER', delegations: [] } as const;
      const service = productionService();
      const shown = await test.pool.run(actor, () => service.queue(actor));
      expect(shown).toMatchObject({ demo: false, tcx: 'CONNECTED', licence: 'WITHOUT_API', aiAfterCall: false });
    }, 'Production');
  });

  it('sends no hang-up nor search of a recording to 3CX, and refuses « Résumer »', async () => {
    const mine = await caseOf(test.s.officerA, 'Imprimerie Sans Clé');
    await withoutApi(async () => {
      expect((await queue('officerA')).licence).toBe('WITHOUT_API');
      expect((await call('officerA', 'POST', `/calls/${mine.id}/hangup`)).status).toBe(204);
      expect((await call('officerA', 'POST', `/calls/${mine.id}/ai-summary`)).body).toMatchObject({ code: 'AI_OFF' });
      expect((await call('officerA', 'POST', `/calls/${mine.id}/qualification`, SHEET)).status).toBe(204);
      expect(await rows("SELECT name FROM outbox WHERE name IN ('tcx-drop', 'call-recording', 'call-summary') AND payload->>'case' = $1", [mine.id])).toEqual(
        [],
      );
      expect(
        await rows(
          "SELECT o.name FROM outbox o JOIN calls c ON c.id::text = o.payload->>'call' WHERE c.case_id = $1 AND o.name IN ('tcx-drop', 'call-recording', 'call-summary')",
          [mine.id],
        ),
      ).toEqual([]);
    });
    // With the API again, as before.
    expect((await queue('officerA')).licence).toBe('WITH_API');
  });
});

describe('the adapter of 3CX', () => {
  it('is simulated outside production, whatever the vault holds', async () => {
    expect(await telephonyOf(asWorker, { vault: undefined as never, production: false, real: () => false })).toBeInstanceOf(SimulatedTelephony);
    // In production, nothing while its keys and the address of the instance are missing.
    expect(await telephonyOf(asWorker, { vault: undefined as never, production: true, real: () => true })).toBeNull();
    // In production, « Simulé » in Paramètres techniques › Téléphonie (11/12/2026): 3CX is never asked, and no silence
    // is kept as a recording of the firm.
    const simulated = await telephonyOf(asWorker, { vault: undefined as never, production: true, real: () => false });
    expect(simulated).toBeInstanceOf(SimulatedTelephony);
    expect(await simulated!.recording({ extension: '101', numbers: [], from: new Date(), to: new Date() })).toBeNull();
    expect(await new SimulatedTelephony().ringing()).toEqual([]);
    expect(await new SimulatedTelephony().presence()).toEqual([]);
  });

  it('asks a token, reads the ringing calls and drops the call of an extension, never following a redirection', async () => {
    const asked: { url: string; init: RequestInit }[] = [];
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    const fake = async (url: string, init: RequestInit) => {
      asked.push({ url, init });
      if (url.endsWith('/connect/token')) return answer({ access_token: 'jeton', expires_in: 3600 });
      if (url.endsWith('/callcontrol'))
        return answer([
          { dn: '201', participants: [{ id: 7, status: 'Ringing', party_caller_id: '+33 4 72 18 45 90', callid: 99 }] },
          { dn: '202', participants: [{ id: 8, status: 'Connected', party_caller_id: '0612345678', callid: 100 }] },
        ]);
      return answer({});
    };
    const tcx = new CallControlTelephony('https://cabinet.3cx.fr', { clientId: 'id', secret: 'secret' }, fake);
    expect(await tcx.ringing()).toEqual([{ id: '99', caller: '0472184590', extension: '201' }]);
    await tcx.drop('202');
    expect(asked.map((item) => `${item.init.method ?? 'GET'} ${item.url}`)).toEqual([
      'POST https://cabinet.3cx.fr/connect/token',
      'GET https://cabinet.3cx.fr/callcontrol',
      'GET https://cabinet.3cx.fr/callcontrol',
      'POST https://cabinet.3cx.fr/callcontrol/202/participants/8/drop',
    ]);
    expect(asked.every((item) => item.init.redirect === 'error')).toBe(true);
    // The status only, never the body.
    const refusing = new CallControlTelephony('https://cabinet.3cx.fr', { clientId: 'id', secret: 'secret' }, async () => answer({ secret: 'x' }, 401));
    await expect(refusing.ringing()).rejects.toThrow(new TelephonyError('status 401'));
    expect(() => new CallControlTelephony('http://cabinet.3cx.fr', { clientId: 'id', secret: 'secret' })).toThrow(TelephonyError);
  });

  it('reads the presence: in a call from Call Control, the status chosen from the users, unknown without a registered phone', async () => {
    const asked: string[] = [];
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    let users: Response | null = null;
    const fake = async (url: string) => {
      asked.push(url);
      if (url.endsWith('/connect/token')) return answer({ access_token: 'jeton', expires_in: 3600 });
      if (url.endsWith('/callcontrol'))
        return answer([{ dn: '201', participants: [{ id: 7, status: 'Connected' }] }, { dn: '202', participants: [] }, { dn: '203' }]);
      if (url.includes('/xapi/v1/Users'))
        return (
          users ??
          answer({
            value: [
              { Number: '201', CurrentProfileName: 'Available', IsRegistered: true },
              { Number: '202', CurrentProfileName: 'Away', IsRegistered: true },
              { Number: '203', CurrentProfileName: 'Out of office', IsRegistered: true },
              { Number: '204', CurrentProfileName: 'Available', IsRegistered: false },
              { Number: '205', CurrentProfileName: 'Available', IsRegistered: true },
            ],
          })
        );
      return answer({});
    };
    const tcx = new CallControlTelephony('https://cabinet.3cx.fr', { clientId: 'id', secret: 'secret' }, fake);
    expect(await tcx.presence()).toEqual([
      { extension: '201', state: 'ON_CALL' },
      { extension: '202', state: 'PAUSE' },
      { extension: '203', state: 'ABSENT' },
      { extension: '205', state: 'AVAILABLE' },
    ]);
    expect(asked).toContain('https://cabinet.3cx.fr/xapi/v1/Users?$select=Number,CurrentProfileName,IsRegistered&$top=200');
    // The users unreadable: only the calls are known.
    users = answer({}, 403);
    expect(await tcx.presence()).toEqual([{ extension: '201', state: 'ON_CALL' }]);
    users = answer({ value: [{ Number: 201 }] });
    expect(await tcx.presence()).toEqual([{ extension: '201', state: 'ON_CALL' }]);
  });
});
