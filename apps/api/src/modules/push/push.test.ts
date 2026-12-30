import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { Browser, newAccount } from '../../../test/browser';
import { startMailWorker } from '../../../test/worker';
import type { PushGateway, PushOutcome } from '../../push/fcm';
import { createLogger } from '../../platform/logging/logger';
import { Vault } from '../vault/vault';
import { pushNotices, pushSentence, SENTENCES } from './push.jobs';

const KEY = JSON.stringify({
  type: 'service_account',
  project_id: 'legarec-essai',
  client_email: 'essai@legarec-essai.iam.gserviceaccount.com',
  private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
});
let test: TestApp;
let worker: Awaited<ReturnType<typeof startMailWorker>>;
let told: { token: string; body: string }[] = [];
let outcome: PushOutcome = 'SENT';
let refused = false;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const gateway: PushGateway = {
  open: () =>
    refused ? Promise.reject(new Error('PROVIDER_REFUSED_KEY')) : Promise.resolve((token, body) => (told.push({ token, body }), Promise.resolve(outcome))),
};
const round = (real = true) => pushNotices({ asWorker: worker.asWorker, vault: new Vault(test.config), gateway, real, logger: createLogger('silent') });
const phone = () => `telephone:${randomUUID()}${randomUUID()}`;
/** A colleague with a phone, without the quiet hours: the tests run at any time. */
const colleague = async (token: string | null = phone()) => {
  const { id, email } = await newAccount(test, { role: 'CLAIMS_OFFICER' });
  await rows('UPDATE users SET quiet_hours = false WHERE id = $1', [id]);
  const browser = new Browser(test);
  await browser.login(email);
  if (token) expect((await browser.change('/account/push', { token })).status).toBe(204);
  return { id, email, browser, token };
};
const notify = (user: string, kind = 'SENDING_FAILED', actor = user) =>
  rows('INSERT INTO notifications (user_id, kind, actor_id, target_id) VALUES ($1, $2::notification_kind, $3, $1)', [user, kind, actor]);
const devices = (user: string) =>
  rows<{ cipher: string }>("SELECT encode(push_token_cipher, 'escape') AS cipher FROM user_sessions WHERE user_id = $1 AND push_token_hash IS NOT NULL", [
    user,
  ]);

beforeAll(async () => {
  test = await startApp([], { sessions: true });
  worker = await startMailWorker(test);
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'FCM_SERVICE_ACCOUNT', $2)", [id, new Vault(test.config).seal(id, KEY)]);
});
beforeEach(async () => {
  await rows('UPDATE notifications SET pushed_at = now() WHERE pushed_at IS NULL');
  told = [];
  outcome = 'SENT';
  refused = false;
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the notifications of the phones', () => {
  it('say what happened, never more, once', async () => {
    const { id, token } = await colleague();
    await notify(id);
    expect(await round()).toBe(1);
    expect(told).toEqual([{ token, body: 'Un envoi n’est pas parti.' }]);
    expect(await round()).toBe(0);
    await notify(id);
    await notify(id, 'PLAN_SIGNED');
    await round();
    expect(told[1]).toEqual({ token, body: '2 nouvelles notifications.' });
    expect(pushSentence(['INCONNU'])).toBe('Une nouvelle notification.');
  });

  it('have a sentence for every kind of notification', async () => {
    const kinds = await rows<{ kind: string }>('SELECT unnest(enum_range(NULL::notification_kind))::text AS kind');
    expect(kinds.map(({ kind }) => kind).sort()).toEqual(Object.keys(SENTENCES).sort());
  });

  it('keep the address of a phone unreadable, and one line for each phone', async () => {
    const one = await colleague();
    expect((await devices(one.id))[0]!.cipher).not.toContain('telephone');
    // The phone changes hands: its former session is told nothing more.
    const other = await colleague(one.token);
    expect(await devices(one.id)).toHaveLength(0);
    expect(await devices(other.id)).toHaveLength(1);
    expect((await other.browser.delete('/account/push')).status).toBe(204);
    expect(await devices(other.id)).toHaveLength(0);
  });

  it('stop with the session, wherever it is closed', async () => {
    const { id, browser } = await colleague();
    await browser.post('/auth/logout');
    await notify(id);
    await round();
    expect(told).toEqual([]);
  });

  it('still reach a phone whose application is locked or idle', async () => {
    const { id } = await colleague();
    await rows("UPDATE user_sessions SET locked_at = now(), last_seen_at = now() - interval '5 hours' WHERE user_id = $1", [id]);
    await notify(id);
    expect(await round()).toBe(1);
  });

  it('follow « Dans l’app », what was read, and leave out what happened before the phone was known', async () => {
    const { id, browser } = await colleague(null);
    await notify(id);
    await browser.change('/account/push', { token: phone() });
    expect(await round()).toBe(0);
    await notify(id);
    await rows('UPDATE notifications SET read_at = now() WHERE user_id = $1', [id]);
    expect(await round()).toBe(0);
    await rows("INSERT INTO notification_preferences (user_id, kind, in_app, email) VALUES ($1, 'failure', false, false)", [id]);
    await notify(id);
    expect(await round()).toBe(0);
    await notify(id, 'PLAN_SIGNED');
    expect(await round()).toBe(1);
  });

  it('wait for 8:00 with « Ne pas déranger »', async () => {
    const { id } = await colleague();
    await rows('UPDATE users SET quiet_hours = true WHERE id = $1', [id]);
    await notify(id);
    const [clock] = await rows<{ day: boolean }>("SELECT extract(hour FROM now() AT TIME ZONE 'Europe/Paris') BETWEEN 8 AND 18 AS day");
    expect(await round()).toBe(clock!.day ? 1 : 0);
    const [kept] = await rows<{ pushed: boolean }>('SELECT pushed_at IS NOT NULL AS pushed FROM notifications WHERE user_id = $1', [id]);
    expect(kept!.pushed).toBe(clock!.day);
  });

  it('forget a phone whose application was removed, and keep one that only failed', async () => {
    const { id } = await colleague();
    outcome = 'FAILED';
    await notify(id);
    expect(await round()).toBe(0);
    expect(await devices(id)).toHaveLength(1);
    outcome = 'GONE';
    await notify(id);
    await round();
    expect(await devices(id)).toHaveLength(0);
  });

  it('take nothing outside production, nor with a key that Google refuses', async () => {
    const { id } = await colleague();
    await notify(id);
    expect(await round(false)).toBe(0);
    refused = true;
    expect(await round()).toBe(0);
    refused = false;
    expect(await round()).toBe(1);
  });
});
