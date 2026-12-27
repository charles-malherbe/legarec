import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ORIGINS, startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import type { HttpClient } from '../../emails/resend';
import { Vault } from '../vault/vault';
import { requeueContactMessages } from './contact-messages.jobs';

let test: TestApp;
let worker: MailWorker | undefined;
const asked: { headers: Record<string, string>; body: Record<string, unknown> }[] = [];
let status = 200;
const http: HttpClient = (_url, init) => {
  asked.push({ headers: init.headers, body: JSON.parse(init.body) as Record<string, unknown> });
  return Promise.resolve({ status, json: () => Promise.resolve({ id: 'ref-1' }) });
};
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const start = async (options: { production?: boolean; real?: boolean } = {}) => {
  await worker?.stop();
  worker = startMailWorker(test, { http, ...options });
  return worker;
};
const storeKey = async () => {
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'RESEND_API_KEY', $2)", [
    id,
    new Vault(test.config).seal(id, 're_test_site_0123456789'),
  ]);
};
const set = (key: string, value: unknown) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
    key,
    JSON.stringify(value),
    test.s.director,
  ]);
const creditor = (change: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  profile: 'CREDITOR',
  name: 'Sophie Delattre',
  company: 'Matériaux Delta',
  email: 'sophie@exemple.fr',
  phone: '01 23 45 67 89',
  amount: 480_050,
  claimAge: 'OVER_2_YEARS',
  debtorKind: 'COMPANY',
  message: 'Bonjour,\nTrois factures restent impayées.',
  ...change,
});
const debtor = (change: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  profile: 'DEBTOR',
  name: 'Marc Lefèvre',
  email: 'marc@exemple.fr',
  reason: 'DISPUTE',
  reference: 'LGR-2026-00142',
  message: 'Je conteste.',
  ...change,
});
const send = (body: unknown, headers: Record<string, string> = {}) => test.call('POST', '/public/contact', { body, headers });
const kept = () => rows<{ id: string; message: string }>('SELECT id, message FROM contact_messages');
const task = async (id: string) =>
  (
    await rows<{ started: boolean; done: boolean; failure: string | null }>(
      "SELECT started_at IS NOT NULL AS started, done_at IS NOT NULL AS done, failure FROM outbox WHERE name = 'contact-message' AND payload ->> 'message' = $1",
      [id],
    )
  )[0];
/** The task ran, and waits for its next hour. */
const waited = async (worker: MailWorker, said: string) => {
  const before = test.logs.length;
  const running = worker.run().catch(() => undefined);
  await expect.poll(() => test.logs.slice(before).join('')).toContain(said);
  await rows("UPDATE outbox SET published_at = NULL, claimed_at = now() WHERE name = 'contact-message' AND done_at IS NULL");
  await running;
};

beforeAll(async () => {
  test = await startApp();
});
afterEach(async () => {
  asked.length = 0;
  status = 200;
  await rows("DELETE FROM vault_secrets WHERE name = 'RESEND_API_KEY'");
  await rows("DELETE FROM settings WHERE key LIKE 'technical.site.%'");
  await rows("DELETE FROM outbox WHERE name = 'contact-message'");
  await rows('DELETE FROM contact_messages');
  await rows("DELETE FROM notifications WHERE kind = 'CONTACT_EMAIL_FAILED'");
  // Each test has its own five messages an hour.
  const keys = await test.valkey.keys('limit:site-contact*');
  if (keys.length) await test.valkey.del(...keys);
});
afterAll(async () => {
  await worker?.stop();
  await test.stop();
});

describe('the contact form of the public site', () => {
  it('writes to the address of the settings, answers go to the visitor, and nothing of it is kept once sent', async () => {
    const worker = await start();
    await set('technical.site.recipient', 'accueil@legarec.fr');
    const before = worker.simulated.length;
    const message = creditor();
    expect((await send(message)).status).toBe(204);
    await worker.run();
    const [sent, ...others] = worker.simulated.slice(before);
    expect(others).toEqual([]);
    expect(sent).toMatchObject({ to: 'accueil@legarec.fr', replyTo: 'sophie@exemple.fr', subject: 'Site internet : nouveau dossier à confier' });
    expect(sent!.from).toContain('ne-pas-repondre@mail.legarec.fr');
    for (const said of ['Matériaux Delta', 'Plus de 2 ans', 'Une entreprise', '800.50', 'Trois factures']) expect(sent!.html).toContain(said);
    expect(await kept()).toEqual([]);
    expect(await task(message.id)).toEqual({ started: true, done: true, failure: null });
    // Neither the visitor nor the message in the journals.
    for (const secret of ['sophie@exemple.fr', 'Delattre', 'Trois factures']) expect(test.logs.join('')).not.toContain(secret);
  });

  it('goes to contact@legarec.fr until the firm says otherwise, and once when it is sent twice', async () => {
    const worker = await start();
    const before = worker.simulated.length;
    const message = debtor();
    expect((await send(message)).status).toBe(204);
    await worker.run();
    // The answer was lost, the page sends the same message again.
    expect((await send(message)).status).toBe(204);
    await worker.run();
    expect(worker.simulated.slice(before).map((mail) => [mail.to, mail.subject])).toEqual([['contact@legarec.fr', 'Site internet : message d’un débiteur']]);
  });

  it('leaves by Resend with the key of the reminders', async () => {
    await storeKey();
    const worker = await start({ production: true, real: true });
    const message = debtor();
    await send(message);
    await worker.run();
    expect(asked).toHaveLength(1);
    expect(asked[0]!.body).toMatchObject({ to: ['contact@legarec.fr'], reply_to: 'marc@exemple.fr' });
    expect(asked[0]!.headers['idempotency-key']).toMatch(/^contact-message\//u);
    expect(await kept()).toEqual([]);
  });

  it.each([
    ['without a key', 'NO_KEY', false, true, 200],
    ['while the e-mails are in test', 'TEST_MODE', true, false, 200],
    ['when Resend refuses', 'PROVIDER_REFUSED', true, true, 422],
    ['when nobody knows whether it left', 'UNCERTAIN', true, true, 500],
  ])(
    'is never lost %s: it waits, the Developer is told once, and it leaves afterwards',
    async (_name, code, key, real, answer) => {
      if (key) await storeKey();
      status = answer;
      const message = creditor();
      await send(message);
      await waited(await start({ production: true, real }), code);
      expect(await kept()).toHaveLength(1);
      expect(await task(message.id)).toEqual({ started: false, done: false, failure: null });
      expect(await rows("SELECT user_id FROM notifications WHERE kind = 'CONTACT_EMAIL_FAILED'")).toEqual([{ user_id: test.s.developer }]);
      asked.length = 0;
      status = 200;
      if (!key) await storeKey();
      const next = await start({ production: true, real: true });
      // An hour later: Valkey has long forgotten the first try.
      await rows("UPDATE outbox SET claimed_at = NULL WHERE name = 'contact-message' AND done_at IS NULL");
      await next.run();
      expect(asked).toHaveLength(1);
      expect(await kept()).toEqual([]);
    },
    60_000,
  );

  it('waits when the task fails before the sending: a key that no longer opens is not a message lost', async () => {
    await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'RESEND_API_KEY', $2)", [
      randomUUID(),
      Buffer.from('not a sealed value at all, never'),
    ]);
    const message = creditor();
    await send(message);
    await waited(await start({ production: true, real: true }), 'UNCERTAIN');
    expect(asked).toEqual([]);
    expect(await kept()).toHaveLength(1);
    expect(await task(message.id)).toEqual({ started: false, done: false, failure: null });
    expect(await rows("SELECT user_id FROM notifications WHERE kind = 'CONTACT_EMAIL_FAILED'")).toHaveLength(1);
  });

  it('leaves again when the worker was stopped halfway, an hour later, and only while it is still there', async () => {
    // Nothing is published before `run()`: the tasks stay as they are written below.
    const started = await start();
    const sweep = () => requeueContactMessages(started.asWorker);
    const stopped = creditor();
    const recent = creditor();
    const sent = creditor();
    for (const message of [stopped, recent, sent]) await send(message);
    const set = (id: string, change: string) => rows(`UPDATE outbox SET ${change} WHERE name = 'contact-message' AND payload ->> 'message' = $1`, [id]);
    await set(stopped.id, "started_at = now() - interval '2 hours', failed_at = now() - interval '61 minutes', failure = 'UNCERTAIN'");
    await set(recent.id, "started_at = now() - interval '5 minutes'");
    await set(sent.id, "started_at = now() - interval '2 hours', failed_at = now() - interval '61 minutes', failure = 'UNCERTAIN'");
    await rows('DELETE FROM contact_messages WHERE id = $1', [sent.id]);
    expect(await sweep()).toBe(1);
    expect(await task(stopped.id)).toEqual({ started: false, done: false, failure: null });
    expect(await task(recent.id)).toMatchObject({ started: true });
    expect(await task(sent.id)).toMatchObject({ failure: 'UNCERTAIN' });
    expect(await sweep()).toBe(0);
  });

  it('never keeps what looks like an access code', async () => {
    await send(debtor({ message: 'Mon code est ABCD, merci.', reference: 'code WXYZ' }));
    expect((await kept()).map((row) => row.message)).toEqual(['Mon code est ••••, merci.']);
    expect(await rows('SELECT reference FROM contact_messages')).toEqual([{ reference: 'code ••••' }]);
  });

  it('answers a robot as anyone, and writes nothing', async () => {
    expect((await send(creditor({ website: 'https://exemple.com' }))).status).toBe(204);
    expect(await kept()).toEqual([]);
  });

  it('takes five messages an hour from one network', async () => {
    for (let count = 0; count < 5; count += 1) expect((await send(creditor())).status).toBe(204);
    expect(await send(creditor())).toMatchObject({ status: 429, body: { code: 'TOO_MANY' } });
    expect(await kept()).toHaveLength(5);
  });

  it('refuses a message out of the contract, and any when the form is out of service', async () => {
    expect((await send(creditor({ email: 'non' }))).status).toBe(422);
    expect((await send({ ...creditor(), profile: 'DEBTOR' })).status).toBe(422);
    await set('technical.site.form', false);
    expect(await send(creditor())).toMatchObject({ status: 409, body: { code: 'FORM_CLOSED' } });
    expect(await kept()).toEqual([]);
  });

  it('is open to the public site alone, without any cookie', async () => {
    for (const origin of ['https://exemple.com', 'https://legarec.fr', ORIGINS.staff]) expect((await send(creditor(), { origin })).status).toBe(403);
    const read = await test.call('GET', '/public/site', { headers: { origin: ORIGINS.public } });
    expect(read.headers.get('access-control-allow-origin')).toBe(ORIGINS.public);
    expect(read.headers.get('access-control-allow-credentials')).toBeNull();
    expect((await test.call('GET', '/public/site', { headers: { origin: ORIGINS.partner } })).status).toBe(403);
  });

  it('goes with the purge after 30 days', async () => {
    await send(creditor());
    await send(debtor());
    await rows("UPDATE contact_messages SET received_at = now() - interval '31 days' WHERE profile = 'DEBTOR'");
    const client = test.database.admin;
    await client.query('BEGIN; SET LOCAL ROLE legarec_retention');
    const gone = await client.query('DELETE FROM contact_messages');
    await client.query('COMMIT');
    expect(gone.rowCount).toBe(1);
  });
});

describe('what the public site reads', () => {
  it('shows the firm and the settings of the site, never the address of reception nor the bank account', async () => {
    await set('firm.cabinet.phone', '01 87 88 02 98');
    await set('firm.cabinet.iban', 'FR7630001007941234567890185');
    await set('technical.site.recipient', 'accueil@legarec.fr');
    await set('technical.site.insurance', 'Assureur, contrat 123');
    const { status: answered, body } = await test.call('GET', '/public/site');
    expect(answered).toBe(200);
    expect(body).toMatchObject({ phone: '01 87 88 02 98', insurance: 'Assureur, contrat 123', mediator: null, form: true });
    expect(JSON.stringify(body)).not.toMatch(/FR76|accueil/u);
    await set('technical.site.form', false);
    expect((await test.call('GET', '/public/site')).body).toMatchObject({ form: false });
  });

  it('is set in Paramètres techniques, by the Developer or the Director', async () => {
    const { body } = await test.call('GET', '/staff/settings/techniques/site', { as: 'director' });
    const { version } = body as { version: number };
    const save = (as: string, changes: object) =>
      test.call('PUT', `/staff/settings/techniques/site?version=${version}`, { as, body: changes, headers: { 'idempotency-key': randomUUID() } });
    expect((await save('manager', { mediator: 'Médiateur' })).status).toBe(403);
    expect(await save('director', { recipient: 'contact@exemple.fr' })).toMatchObject({ status: 422, body: { fields: ['recipient'] } });
    expect((await save('director', { mediator: 'CM2C, cm2c.net', form: false })).status).toBe(204);
    expect((await test.call('GET', '/public/site')).body).toMatchObject({ mediator: 'CM2C, cm2c.net', form: false });
  });
});
