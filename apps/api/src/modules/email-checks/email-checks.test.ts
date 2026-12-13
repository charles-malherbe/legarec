import { caseDetail, emailChecksState, emailChecksToRun, type NotificationItem } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setServices, startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { HunterClient, SimulatedVerifier, type HunterFetch } from '../../emails/hunter';
import { dayOf } from '../../platform/format';
import { createLogger } from '../../platform/logging/logger';
import type { JobContext } from '../../platform/queue/jobs';
import { shortDay } from '../reminders/delivery-facts';
import type { EmailChecksSetup } from '../settings/services';
import { Vault } from '../vault/vault';
import { Database } from '../../platform/database/database';
import { emailCheckJobs, monthOf, sweepNewEmails } from './email-checks.jobs';
import { checksOpen } from './verdicts';

let test: TestApp;
let worker: MailWorker;
let reference = 81_000;
/** Every address of these tests: none may ever be found in a log, a task or the audit. */
const ADDRESSES: string[] = [];
const DEFAULT: EmailChecksSetup = { real: false, active: true, monthly: 100, automatic: true };
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, ...(body === undefined ? {} : { body }), headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
type Made = { caseId: string; contactId: string; value: string };
/** A case of the first officer (or of nobody), with one e-mail address in service, never checked. */
const withAddress = async (value: string, officer: string | null = test.s.officerA): Promise<Made> => {
  ADDRESSES.push(value);
  reference += 1;
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', $1) RETURNING id", [`Débiteur ${reference}`]);
  const [made] = await rows<{ id: string }>('INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ($1, $2, $3, $4) RETURNING id', [
    `LGR-2026-${reference}`,
    test.s.creditorA,
    debtor!.id,
    officer,
  ]);
  const [contact] = await rows<{ id: string }>(
    `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status)
     VALUES ($1, $2, 'EMAIL', 'Comptabilité', $3, lower($3), 'CREDITOR', 'UNVERIFIED') RETURNING id`,
    [made!.id, test.s.creditorA, value],
  );
  return { caseId: made!.id, contactId: contact!.id, value };
};
const check = (as: string, made: Made) => call(as, 'POST', `/cases/${made.caseId}/coordinates/${made.contactId}/check`);
const detail = async (caseId: string, as = 'officerA') => caseDetail.parse((await call(as, 'GET', `/cases/${caseId}`)).body);
const stored = async (contactId: string) =>
  (
    await rows<{ status: string; email_check: string | null; email_check_score: number | null; is_primary: boolean }>(
      'SELECT status, email_check, email_check_score, is_primary FROM case_contacts WHERE id = $1',
      [contactId],
    )
  )[0]!;
const MONTH = () => dayOf(monthOf(new Date()));
const month = async () =>
  (
    await rows<{ used: number; exhausted: boolean }>('SELECT used, exhausted_at IS NOT NULL AS exhausted FROM email_check_months WHERE month = $1', [MONTH()])
  )[0] ?? {
    used: 0,
    exhausted: false,
  };
const failure = async (made: Made) =>
  (await rows<{ failure: string | null }>("SELECT failure FROM outbox WHERE name = 'verify-email' AND payload ->> 'contact' = $1", [made.contactId]))[0]
    ?.failure;
const notices = async (as: string) => (await call(as, 'GET', '/notifications')).body as NotificationItem[];

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
beforeEach(async () => {
  await rows('DELETE FROM email_check_months');
  Object.assign(worker.checks.setup, DEFAULT);
  await setServices(test.database, test.s.director, { EMAIL_CHECKS_MONTHLY: '100' });
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('« Vérifier l’adresse » (Hunter.io, 13/12/2026)', () => {
  it('checks an address asked from its case, by the worker, and says it on the case', async () => {
    const made = await withAddress('compta@valide-sarl.example');
    const before = await detail(made.caseId);
    expect(before.canCheckEmails).toBe(true);
    expect(before.contacts.find((contact) => contact.id === made.contactId)).toMatchObject({ verified: false, check: null });
    expect((await check('officerA', made)).status).toBe(204);
    // Identifiers only, by the colleague who asked: never the address.
    expect(
      await rows("SELECT queue, payload, actor_kind::text AS author FROM outbox WHERE name = 'verify-email' AND payload ->> 'contact' = $1", [made.contactId]),
    ).toEqual([{ queue: 'checks', payload: { contact: made.contactId, case: made.caseId }, author: 'STAFF' }]);
    expect(await stored(made.contactId)).toMatchObject({ email_check: null });
    await worker.run();
    expect((await detail(made.caseId)).contacts.find((contact) => contact.id === made.contactId)?.check).toEqual({ verdict: 'VALID', on: dayOf(new Date()) });
    expect(await stored(made.contactId)).toMatchObject({ status: 'UNVERIFIED', email_check: 'VALID', email_check_score: 96 });
    expect(await month()).toEqual({ used: 1, exhausted: false });
    expect(await rows("SELECT params FROM audit_log WHERE action = 'EMAIL_CHECK_ASKED' AND entity_id = $1", [made.caseId])).toEqual([{ params: {} }]);
    // The Director reads a case of someone else: nothing to ask from it.
    expect((await detail(made.caseId, 'director')).canCheckEmails).toBe(false);
  });

  it('sets aside an address that does not exist, as after a bounce, tells the officer, and lets a colleague use it anyway', async () => {
    const made = await withAddress('invalide@ancien-btp.example');
    await rows('UPDATE case_contacts SET is_primary = true WHERE id = $1', [made.contactId]);
    expect((await check('officerA', made)).status).toBe(204);
    await worker.run();
    expect(await stored(made.contactId)).toMatchObject({ status: 'INVALID', email_check: 'INVALID', email_check_score: 12, is_primary: false });
    const seen = await detail(made.caseId);
    expect(seen.contacts.some((contact) => contact.id === made.contactId)).toBe(false);
    expect(seen.invalidEmails).toEqual([{ id: made.contactId, value: made.value, note: `vérification Hunter.io le ${shortDay(new Date())}`, cause: 'CHECK' }]);
    expect(seen.history[0]).toMatchObject({ title: 'Adresse e-mail marquée invalide', detail: 'Vérification Hunter.io', actor: 'automatique' });
    expect(await rows("SELECT action FROM audit_log WHERE action = 'CONTACT_CHANGED' AND entity_id = $1", [made.caseId])).toHaveLength(1);
    // The officer of the case is told, in words, without the address.
    expect(await rows("SELECT case_id, case_count FROM notifications WHERE user_id = $1 AND kind::text = 'EMAIL_CHECK_INVALID'", [test.s.officerA])).toEqual([
      { case_id: made.caseId, case_count: 1 },
    ]);
    const said = (await notices('officerA')).find((item) => item.text.includes('Hunter.io'));
    expect(said).toMatchObject({ meta: `Dossier LGR-2026-${reference}`, cta: 'Ouvrir le dossier' });
    expect(said?.text).toBe(`L’adresse e-mail de Débiteur ${reference} n’existe pas selon Hunter.io : elle est écartée des envois automatiques`);
    // « Utiliser quand même »: back in service, said in the history; what Hunter.io said is still shown.
    expect((await call('officerA', 'PUT', `/cases/${made.caseId}/coordinates/${made.contactId}`, { status: 'UNVERIFIED' })).status).toBe(204);
    const restored = await detail(made.caseId);
    expect(restored.invalidEmails).toEqual([]);
    expect(restored.contacts.find((contact) => contact.id === made.contactId)).toMatchObject({ verified: false, check: { verdict: 'INVALID' } });
    expect(restored.history[0]).toMatchObject({ title: 'Adresse e-mail rétablie' });
    // Checked again, Hunter.io says the same: the word of the colleague stands.
    expect((await check('officerA', made)).status).toBe(204);
    await worker.run();
    expect(await stored(made.contactId)).toMatchObject({ status: 'UNVERIFIED', email_check: 'INVALID' });
    expect(await rows("SELECT 1 FROM notifications WHERE user_id = $1 AND kind::text = 'EMAIL_CHECK_INVALID'", [test.s.officerA])).toHaveLength(1);
  });

  it('tells the Responsable for a case without an officer, and never sets aside an address a colleague confirmed', async () => {
    const orphan = await withAddress('inexistant@orphelin-btp.example', null);
    const confirmed = await withAddress('inexistant@confirme-btp.example');
    await rows("UPDATE case_contacts SET status = 'VERIFIED' WHERE id = $1", [confirmed.contactId]);
    await rows(
      "INSERT INTO case_contact_events (case_id, creditor_id, contact_id, actor_id, actor_label, what) VALUES ($1, $2, $3, $4, 'Alba Test', 'VERIFIED')",
      [confirmed.caseId, test.s.creditorA, confirmed.contactId, test.s.officerA],
    );
    expect((await check('manager', orphan)).status).toBe(204);
    expect((await check('officerA', confirmed)).status).toBe(204);
    await worker.run();
    expect(await stored(orphan.contactId)).toMatchObject({ status: 'INVALID', email_check: 'INVALID' });
    expect(await rows("SELECT case_id FROM notifications WHERE user_id = $1 AND kind::text = 'EMAIL_CHECK_INVALID'", [test.s.manager])).toEqual([
      { case_id: orphan.caseId },
    ]);
    expect(await stored(confirmed.contactId)).toMatchObject({ status: 'VERIFIED', email_check: 'INVALID' });
  });

  it.each([
    ['contact@yopmail.com', 'DISPOSABLE'],
    ['j.ferrand@gmail.com', 'RISKY'],
    ['compta@catchall-btp.example', 'RISKY'],
    ['inconnu@btp.example', 'UNKNOWN'],
    // Its owner asked Hunter.io to leave it alone (451).
    ['refus@btp.example', 'UNKNOWN'],
  ])('says what Hunter.io said of %s (%s), and leaves the address in service', async (value, verdict) => {
    const made = await withAddress(value);
    expect((await check('officerA', made)).status).toBe(204);
    await worker.run();
    expect(await stored(made.contactId)).toMatchObject({ status: 'UNVERIFIED', email_check: verdict });
    expect((await detail(made.caseId)).contacts.find((contact) => contact.id === made.contactId)?.check?.verdict).toBe(verdict);
  });

  it('is asked by whoever acts on the case, for an address in service, within the month', async () => {
    const made = await withAddress('compta@droits-btp.example');
    expect((await check('officerB', made)).status).toBe(404);
    expect((await check('director', made)).status).toBe(403);
    expect((await call('officerA', 'POST', `/cases/${made.caseId}/coordinates/${randomUUID()}/check`)).status).toBe(404);
    expect((await call('officerA', 'POST', `/cases/${made.caseId}/coordinates/pas-un-identifiant/check`)).status).toBe(404);
    // A number is never sent.
    const [phone] = await rows<{ id: string }>(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source) VALUES ($1, $2, 'PHONE', 'Mobile', '06 12 34 56 78', '0612345678', 'CALL') RETURNING id",
      [made.caseId, test.s.creditorA],
    );
    expect((await call('officerA', 'POST', `/cases/${made.caseId}/coordinates/${phone!.id}/check`)).status).toBe(404);
    // A closed case: nothing is sent any more, nothing is worth a credit.
    await rows("UPDATE cases SET status = 'LOST', closed_on = current_date WHERE id = $1", [made.caseId]);
    expect(await check('officerA', made)).toMatchObject({ status: 409, body: { code: 'CASE_CLOSED' } });
    expect((await detail(made.caseId)).canCheckEmails).toBe(false);
    await rows("UPDATE cases SET status = 'NEW', closed_on = NULL WHERE id = $1", [made.caseId]);
    // The month spent: refused at once, nothing is queued.
    await setServices(test.database, test.s.director, { EMAIL_CHECKS_MONTHLY: '2' });
    await rows('INSERT INTO email_check_months (month, used) VALUES ($1, 2)', [MONTH()]);
    expect(await check('officerA', made)).toMatchObject({ status: 409, body: { code: 'EMAIL_CHECKS_SPENT' } });
    await rows('UPDATE email_check_months SET used = 0, exhausted_at = now()');
    expect(await check('officerA', made)).toMatchObject({ status: 409, body: { code: 'EMAIL_CHECKS_SPENT' } });
    // Set aside meanwhile.
    await rows('DELETE FROM email_check_months');
    await rows("UPDATE case_contacts SET status = 'INVALID', invalidated_at = now() WHERE id = $1", [made.contactId]);
    expect(await check('officerA', made)).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    expect(await rows("SELECT 1 FROM outbox WHERE name = 'verify-email' AND payload ->> 'case' = $1", [made.caseId])).toEqual([]);
  });

  it('asks nothing beyond the verifications of the month, nor once Hunter.io says its credits are spent', async () => {
    // Queued before the month ran out: the worker reads it again before calling.
    const late = await withAddress('compta@budget-btp.example');
    expect((await check('officerA', late)).status).toBe(204);
    worker.checks.setup.monthly = 1;
    await rows('INSERT INTO email_check_months (month, used) VALUES ($1, 1)', [MONTH()]);
    const asked = worker.checks.simulated.asked;
    await worker.run();
    expect(worker.checks.simulated.asked).toBe(asked);
    expect(await failure(late)).toBe('EMAIL_CHECKS_BUDGET');
    expect(await stored(late.contactId)).toMatchObject({ email_check: null });
    // Hunter.io says its credits are spent (429): nothing more until the next month, and the Developer is told.
    worker.checks.setup.monthly = 100;
    const spent = await withAddress('quota@credits-btp.example');
    expect((await check('officerA', spent)).status).toBe(204);
    await worker.run();
    expect(await failure(spent)).toBe('EMAIL_CHECKS_EXHAUSTED');
    expect(await month()).toEqual({ used: 1, exhausted: true });
    expect(await rows("SELECT 1 FROM notifications WHERE user_id = $1 AND kind::text = 'EMAIL_CHECKS_EXHAUSTED'", [test.s.developer])).toHaveLength(1);
    expect((await notices('developer')).find((item) => item.meta === 'Exploitation' && item.text.includes('Hunter.io'))).toMatchObject({
      href: '/parametres/techniques/verification',
    });
    expect(await check('officerA', await withAddress('compta@apres-btp.example'))).toMatchObject({ status: 409, body: { code: 'EMAIL_CHECKS_SPENT' } });
  });
});

describe('the task, as the worker runs it', () => {
  const quiet = createLogger('error', new Writable({ write: (_chunk: Buffer, _encoding, done) => done() }));
  const jobs = (http: HunterFetch, setup: Partial<EmailChecksSetup> = {}) =>
    emailCheckJobs({
      vault: new Vault(test.config),
      setup: () => ({ ...DEFAULT, ...setup }),
      hunter: new HunterClient(http, 1_000, 0),
      simulated: new SimulatedVerifier(),
      logger: quiet,
    })['verify-email']!;
  const context = (made: Made): JobContext => ({
    taskId: randomUUID(),
    payload: { contact: made.contactId, case: made.caseId },
    asAuthor: worker.asWorker,
    authorize: () => Promise.resolve(worker.asWorker),
  });

  it('asks Hunter.io with the key of the vault in « Production », and again later when it says so', async () => {
    const id = randomUUID();
    await rows("DELETE FROM vault_secrets WHERE name = 'HUNTER_API_KEY'");
    await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'HUNTER_API_KEY', $2)", [
      id,
      new Vault(test.config).seal(id, 'cle-hunter-de-test'),
    ]);
    const made = await withAddress('compta@reel-btp.example');
    const keys: string[] = [];
    let status = 202;
    const task = jobs(
      (url, init) => (
        keys.push(init.headers['x-api-key']!),
        Promise.resolve({ status, json: () => Promise.resolve(status === 200 ? { data: { status: 'valid', score: 91 } } : {}) })
      ),
      { real: true },
    );
    await expect(task.run(context(made))).rejects.toMatchObject({ name: 'TryLater', code: 'HUNTER_PENDING' });
    status = 222;
    await expect(task.run(context(made))).rejects.toMatchObject({ name: 'TryLater', code: 'HUNTER_SMTP' });
    // Under way, then too unsure: nothing counted.
    expect(await month()).toEqual({ used: 0, exhausted: false });
    status = 200;
    await task.run(context(made));
    expect(keys).toEqual(['cle-hunter-de-test', 'cle-hunter-de-test', 'cle-hunter-de-test']);
    expect(await stored(made.contactId)).toMatchObject({ email_check: 'VALID', email_check_score: 91 });
    expect(await month()).toEqual({ used: 1, exhausted: false });
    // A request cut on its way may have been counted by Hunter.io: counted here too, and given up.
    const cut = await withAddress('compta@coupe-btp.example');
    await expect(jobs(() => Promise.reject(new Error('cut')), { real: true }).run(context(cut))).rejects.toMatchObject({
      name: 'GiveUp',
      code: 'HUNTER_UNREACHABLE',
    });
    expect(await month()).toEqual({ used: 2, exhausted: false });
    // Without the key, nothing is asked.
    await rows("DELETE FROM vault_secrets WHERE name = 'HUNTER_API_KEY'");
    await expect(jobs(() => Promise.reject(new Error('never')), { real: true }).run(context(cut))).rejects.toMatchObject({ code: 'NO_KEY' });
  });

  it('checks nothing in production while the mode says « Simulée », nor an address set aside or of a closed case', async () => {
    const never: HunterFetch = () => Promise.reject(new Error('a test never reaches a provider'));
    const made = await withAddress('compta@simulee-btp.example');
    await expect(jobs(never, { active: false }).run(context(made))).rejects.toMatchObject({ code: 'EMAIL_CHECKS_OFF' });
    await rows("UPDATE case_contacts SET status = 'INVALID', invalidated_at = now() WHERE id = $1", [made.contactId]);
    await expect(jobs(never).run(context(made))).rejects.toMatchObject({ code: 'NOTHING_TO_CHECK' });
    await expect(jobs(never).run({ ...context(made), payload: { contact: 'x', case: made.caseId } })).rejects.toMatchObject({ code: 'UNKNOWN_CONTACT' });
  });
});

describe('the key of Hunter.io', () => {
  it('is said present or not to the team, never given, and read by the worker alone', async () => {
    const db = test.app.get(Database);
    const director = { kind: 'staff', userId: test.s.director, role: 'DIRECTOR', delegations: [] } as const;
    const ready = () => db.run(director, async (tx) => (await tx.$queryRaw<{ ready: boolean }[]>`SELECT app.hunter_ready() AS ready`)[0]?.ready);
    await rows("DELETE FROM vault_secrets WHERE name = 'HUNTER_API_KEY'");
    expect(await ready()).toBe(false);
    const id = randomUUID();
    await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'HUNTER_API_KEY', $2)", [
      id,
      new Vault(test.config).seal(id, 'cle-hunter-de-test'),
    ]);
    expect(await ready()).toBe(true);
    // In production, « Production » with the key opens the verification; without it, nothing is offered.
    expect(await db.run(director, (tx) => checksOpen(tx, { ...DEFAULT, real: true }))).toBe(true);
    await expect(db.run(director, (tx) => tx.$queryRaw`SELECT * FROM app.hunter_key()`)).rejects.toThrow();
    await expect(worker.asWorker((tx) => tx.$queryRaw`SELECT app.hunter_ready()`)).rejects.toThrow();
    await rows("DELETE FROM vault_secrets WHERE name = 'HUNTER_API_KEY'");
    expect(await db.run(director, (tx) => checksOpen(tx, { ...DEFAULT, real: true }))).toBe(false);
    expect(await db.run(director, (tx) => checksOpen(tx, { ...DEFAULT, active: false }))).toBe(false);
  });
});

describe('« Vérifier les adresses existantes »', () => {
  it('is read by the Director and the Developer, and checks the addresses never checked within the month, once', async () => {
    // What the other tests left unchecked is out of the way: the numbers are those of this test.
    await rows("UPDATE case_contacts SET email_check = 'UNKNOWN', email_checked_at = now() WHERE kind = 'EMAIL' AND email_check IS NULL");
    const made = [await withAddress('a@lot-btp.example'), await withAddress('b@lot-btp.example', null)];
    const state = emailChecksState.parse((await call('director', 'GET', '/email-checks')).body);
    expect(state).toEqual({ mode: 'SIMULATED', monthly: 100, used: 0, exhausted: false, unchecked: 2, canRun: true });
    expect(emailChecksState.parse((await call('developer', 'GET', '/email-checks')).body).canRun).toBe(true);
    expect((await call('manager', 'GET', '/email-checks')).status).toBe(403);
    expect((await call('officerA', 'GET', '/email-checks')).status).toBe(403);
    // The number confirmed is the one found, or nothing is queued.
    expect(await call('director', 'POST', '/email-checks', { count: 3 })).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    expect((await call('manager', 'POST', '/email-checks', { count: 2 })).status).toBe(403);
    expect((await call('developer', 'POST', '/email-checks', { count: emailChecksToRun(state) })).status).toBe(204);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'EMAIL_CHECKS_BATCH'")).toEqual([{ params: { count: 2 } }]);
    // The batch queues one task per address, by the application; then each address is checked.
    await worker.run();
    const queued = await rows<{ author: string; payload: Record<string, string> }>(
      "SELECT actor_kind::text AS author, payload FROM outbox WHERE name = 'verify-email' AND payload ->> 'contact' = ANY ($1::text[]) ORDER BY created_at",
      [made.map((item) => item.contactId)],
    );
    expect(queued.map((row) => row.author)).toEqual(['SYSTEM', 'SYSTEM']);
    expect(queued.map((row) => Object.keys(row.payload).sort())).toEqual([
      ['case', 'contact'],
      ['case', 'contact'],
    ]);
    await worker.run();
    for (const item of made) expect(await stored(item.contactId)).toMatchObject({ email_check: 'VALID' });
    expect(emailChecksState.parse((await call('director', 'GET', '/email-checks')).body)).toMatchObject({ used: 2, unchecked: 0 });
    // Nothing left to check: nothing to confirm.
    expect(await call('director', 'POST', '/email-checks', { count: 1 })).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
  });
});

describe('« Vérifier les adresses nouvelles »', () => {
  it('queues each address added in the last day once, by the application, within the month, when the setting says so', async () => {
    const old = await withAddress('ancienne@nouvelles-btp.example');
    await rows("UPDATE case_contacts SET created_at = now() - interval '2 days' WHERE id = $1", [old.contactId]);
    const fresh = await withAddress('nouvelle@nouvelles-btp.example');
    expect(await sweepNewEmails(worker.asWorker, () => ({ ...DEFAULT, automatic: false }))).toBe(0);
    expect(await sweepNewEmails(worker.asWorker, () => ({ ...DEFAULT, active: false }))).toBe(0);
    const taskOf = (made: Made) =>
      rows<{ author: string }>("SELECT actor_kind::text AS author FROM outbox WHERE name = 'verify-email' AND payload ->> 'contact' = $1", [made.contactId]);
    // The month spent: nothing.
    await rows('INSERT INTO email_check_months (month, used) VALUES ($1, 100)', [MONTH()]);
    expect(await sweepNewEmails(worker.asWorker, () => DEFAULT)).toBe(0);
    await rows('DELETE FROM email_check_months');
    expect(await sweepNewEmails(worker.asWorker, () => DEFAULT)).toBeGreaterThanOrEqual(1);
    expect(await taskOf(fresh)).toEqual([{ author: 'SYSTEM' }]);
    expect(await taskOf(old)).toEqual([]);
    // Once.
    expect(await sweepNewEmails(worker.asWorker, () => DEFAULT)).toBe(0);
    await worker.run();
    expect(await stored(fresh.contactId)).toMatchObject({ email_check: 'VALID' });
    expect(await stored(old.contactId)).toMatchObject({ email_check: null });
  });
});

describe('what is kept of an address', () => {
  it('is never written in a log, a task, a notification or the audit', async () => {
    const logs = test.logs.join('\n');
    const tasks = (await rows<{ text: string }>('SELECT payload::text AS text FROM outbox')).map((row) => row.text).join('\n');
    const audit = (await rows<{ text: string }>('SELECT params::text AS text FROM audit_log')).map((row) => row.text).join('\n');
    expect(ADDRESSES.length).toBeGreaterThan(10);
    for (const address of ADDRESSES) for (const kept of [logs, tasks, audit]) expect(kept).not.toContain(address);
    for (const item of [...(await notices('officerA')), ...(await notices('developer'))])
      expect(ADDRESSES.some((address) => item.text.includes(address))).toBe(false);
  });
});
