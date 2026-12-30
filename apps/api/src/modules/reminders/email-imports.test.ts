import { caseDetail, emailImports } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { ResendList, type ListClient } from '../../emails/resend-list';
import { Vault } from '../vault/vault';

let test: TestApp;
let worker: MailWorker;
let reference = 91_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });

/** A case of the creditor A, held by nobody, with one contact by e-mail. */
const made = async (name: string, email: string) => {
  reference += 1;
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', $1) RETURNING id", [name]);
  const [found] = await rows<{ id: string }>(
    `INSERT INTO cases (reference, creditor_id, debtor_id, status, debtor_address, debtor_postal_code, debtor_city)
     VALUES ($1, $2, $3, 'REMINDER', '1 rue de la Paix', '69007', 'Lyon') RETURNING id`,
    [`LGR-2026-${reference}`, test.s.creditorA, debtor!.id],
  );
  await rows(
    `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source)
     VALUES ($1, $2, 'EMAIL', 'E-mail', $3, lower($3), 'IMPORT')`,
    [found!.id, test.s.creditorA, email],
  );
  return { id: found!.id, reference: `LGR-2026-${reference}` };
};

/** Resend as these tests see it: the most recent first, two a page. */
let account: Record<string, unknown>[] = [];
let refusal: { status: number; body: unknown } | null = null;
const asked: string[] = [];
const resend: ListClient = (url, init) => {
  asked.push(`${init.method} ${url} ${init.headers.authorization}`);
  if (refusal) return Promise.resolve({ status: refusal.status, json: () => Promise.resolve(refusal!.body) });
  const after = new URL(url).searchParams.get('after');
  const from = after ? account.findIndex((email) => email.id === after) + 1 : 0;
  return Promise.resolve({
    status: 200,
    json: () => Promise.resolve({ object: 'list', data: account.slice(from, from + 2), has_more: from + 2 < account.length }),
  });
};
const email = (id: string, to: string | string[], day: string, subject: string, last_event = 'delivered') => ({
  id,
  to: [to].flat(),
  created_at: `${day} 10:13:42.674981+00`,
  subject,
  last_event,
});
const ask = async (since = '2026-03-01') => {
  expect((await call('manager', 'POST', '/emails/imports', { since })).status).toBe(204);
  await worker.run();
  return emailImports.parse((await call('manager', 'GET', '/emails/imports')).body).run!;
};
const history = (caseId: string) =>
  rows<{ detail: string; at: string }>(
    "SELECT detail, to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS at FROM case_events WHERE case_id = $1 AND kind = 'EMAIL_IMPORTED' ORDER BY occurred_at",
    [caseId],
  );

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test, { sentEmails: resend });
  const id = randomUUID();
  await rows("DELETE FROM vault_secrets WHERE name = 'RESEND_API_KEY'");
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'RESEND_API_KEY', $2)", [id, new Vault(test.config).seal(id, 're_test_key')]);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});
beforeEach(() => {
  account = [];
  refusal = null;
  asked.length = 0;
});

describe('« Importer depuis Resend »', () => {
  it('adds each e-mail to the case of its recipient, on the day it left, once', async () => {
    const one = await made('Alice Import', 'alice@import.example');
    account = [
      email('re_1', 'Alice <Alice@Import.example>', '2026-05-04', 'Votre dossier'),
      email('re_2', 'inconnu@ailleurs.example', '2026-05-03', 'Bienvenue'),
      email('re_3', 'alice@import.example', '2026-05-02', 'Prévu', 'scheduled'),
      email('re_4', 'alice@import.example', '2026-04-01', 'Premier message', 'bounced'),
      email('re_5', ['alice@import.example', 'autre@import.example'], '2026-03-15', 'À deux'),
      email('re_6', 'alice@import.example', '2026-01-10', 'Trop ancien'),
    ];
    expect(await ask()).toMatchObject({ state: 'DONE', since: '01/03/2026', read: 4, added: 2, known: 0, several: 0, failure: null });
    expect(asked).toEqual([
      'GET https://api.resend.com/emails?limit=100 Bearer re_test_key',
      'GET https://api.resend.com/emails?limit=100&after=re_2 Bearer re_test_key',
      'GET https://api.resend.com/emails?limit=100&after=re_4 Bearer re_test_key',
    ]);
    expect(await history(one.id)).toEqual([
      { detail: 'Premier message · importé de Resend', at: '2026-04-01 10:13' },
      { detail: 'Votre dossier · importé de Resend', at: '2026-05-04 10:13' },
    ]);
    const detail = caseDetail.parse((await call('manager', 'GET', `/cases/${one.id}`)).body);
    expect(detail.exchanges.filter((line) => line.imported).map(({ title, delivery, provider }) => ({ title, delivery, provider }))).toEqual([
      { title: 'Votre dossier', delivery: 'DELIVERED', provider: 'RESEND' },
      { title: 'Premier message', delivery: 'UNDELIVERED', provider: 'RESEND' },
    ]);
    // Neither a reminder nor a contact that counts.
    expect(await rows('SELECT 1 FROM sendings WHERE case_id = $1', [one.id])).toEqual([]);
    // Asked again: nothing twice, and what became of one is brought up to date.
    account[0]!.last_event = 'complained';
    expect(await ask()).toMatchObject({ read: 4, added: 0, known: 2 });
    expect(await history(one.id)).toHaveLength(2);
    expect(await rows("SELECT state FROM email_imports WHERE provider_ref = 're_1'")).toEqual([{ state: 'COMPLAINED' }]);
    // Nothing of those who are no debtor is kept, nor said in the journal.
    expect(await rows("SELECT 1 FROM email_imports WHERE provider_ref IN ('re_2', 're_5')")).toEqual([]);
    expect(test.logs.join('')).not.toMatch(/import\.example|ailleurs\.example|Premier message/u);
  });

  it('leaves aside an address of several cases, unless the subject names one', async () => {
    const first = await made('Bruno Deux', 'bruno@deux.example');
    const second = await made('Bruno Deux', 'bruno@deux.example');
    account = [
      email('re_20', 'bruno@deux.example', '2026-06-02', 'Votre dossier'),
      email('re_21', 'bruno@deux.example', '2026-06-01', `Dossier ${second.reference.toLowerCase()}`),
    ];
    expect(await ask()).toMatchObject({ read: 2, added: 1, several: 1 });
    expect(await history(first.id)).toEqual([]);
    expect(await history(second.id)).toHaveLength(1);
  });

  it('skips what the application already shows, and the accounts of the application', async () => {
    const one = await made('Chloé Connue', 'chloe@connue.example');
    const [staff] = await rows<{ email: string }>('SELECT email FROM users WHERE id = $1', [test.s.manager]);
    await rows(
      `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source) VALUES ($1, $2, 'EMAIL', 'E-mail', $3, lower($3), 'IMPORT')`,
      [one.id, test.s.creditorA, staff!.email],
    );
    const line = async (ref: string | null, day: string) => {
      const [added] = await rows<{ id: string }>(
        `INSERT INTO sendings (case_id, creditor_id, channel, template, level, created_by, created_at, contact_id)
         VALUES ($1, $2, 'EMAIL', 'FIRM', 2, $3, $4, (SELECT id FROM case_contacts WHERE case_id = $1 AND value = 'chloe@connue.example')) RETURNING id`,
        [one.id, test.s.creditorA, test.s.manager, `${day}T10:13:00Z`],
      );
      await rows("UPDATE sendings SET status = 'UNCERTAIN' WHERE id = $1", [added!.id]);
      if (ref) await rows("UPDATE sendings SET status = 'SENT', sent_at = created_at, provider_ref = $2 WHERE id = $1", [added!.id, ref]);
    };
    await line('re_30', '2026-06-10');
    await line(null, '2026-06-09');
    account = [
      email('re_30', 'chloe@connue.example', '2026-06-10', 'Relance'),
      email('re_31', 'chloe@connue.example', '2026-06-09', 'Relance'),
      email('re_32', staff!.email, '2026-06-08', 'Votre invitation'),
    ];
    expect(await ask()).toMatchObject({ read: 3, added: 0, known: 2, several: 0 });
    expect(await history(one.id)).toEqual([]);
  });

  it('says why it failed: a key that may only send, a refusal, too many requests', async () => {
    for (const [status, body, failure] of [
      [401, { name: 'restricted_api_key' }, 'PROVIDER_KEY_RESTRICTED'],
      [401, { name: 'missing_api_key' }, 'PROVIDER_KEY_REFUSED'],
      [429, {}, 'PROVIDER_BUSY'],
      [500, {}, 'PROVIDER_FAILED'],
    ] as const) {
      refusal = { status, body };
      expect(await ask()).toMatchObject({ state: 'FAILED', failure });
    }
  });

  it('is refused to an officer, and from a day to come', async () => {
    expect((await call('officerA', 'POST', '/emails/imports', { since: '2026-01-01' })).status).toBe(403);
    expect((await call('manager', 'POST', '/emails/imports', { since: '2099-01-01' })).status).toBe(422);
  });
});

it('reads a page of Resend, never saying what it answered', async () => {
  const list = new ResendList(() => Promise.reject(new Error('alice@import.example')));
  await expect(list.list('k', null)).rejects.toThrow('PROVIDER_UNREACHABLE');
  const odd = new ResendList(() =>
    Promise.resolve({ status: 200, json: () => Promise.resolve({ data: [{ id: 'a b' }, email('re_9', 'x@y.example', '2026-02-30x', '')], has_more: true }) }),
  );
  expect(await odd.list('k', null)).toEqual({ emails: [], next: 're_9', oldest: null });
});
