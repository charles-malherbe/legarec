import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { Browser, newAccount } from '../../../test/browser';

/** Lock screen of the espace (12/12/2026): a code of four digits, never a proof of identity. */
let test: TestApp;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const LOCKED = { status: 423, body: { code: 'LOCKED', session: 'LOCKED' } };
const CODE = '2580';
const sessionOf = async (id: string) =>
  (
    await rows<{ locked_at: Date | null; revoked_at: Date | null; proved_at: Date }>(
      'SELECT locked_at, revoked_at, proved_at FROM user_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1',
      [id],
    )
  )[0]!;
const idle = (id: string, minutes: number) =>
  rows('UPDATE user_sessions SET last_seen_at = now() - make_interval(mins => $2) WHERE user_id = $1', [id, minutes]);
const audited = async (id: string, action: string) =>
  (await rows<{ n: number }>('SELECT count(*)::int AS n FROM audit_log WHERE actor_id = $1 AND action = $2', [id, action]))[0]!.n;
/** A colleague signed in, with a code of the lock screen or without. */
const colleague = async ({ code = true, role = 'CLAIMS_OFFICER' } = {}) => {
  const { id, email } = await newAccount(test, { role });
  const browser = new Browser(test);
  await browser.login(email);
  if (code) expect((await browser.change('/account/unlock-code', { code: CODE })).status).toBe(204);
  return { id, browser };
};

beforeAll(async () => {
  test = await startApp([], { sessions: true });
});
beforeEach(async () => void (await rows('DELETE FROM lockouts')));
afterAll(() => test.stop());

describe('the code of the lock screen', () => {
  it('refuses what is too easy to guess', async () => {
    const { browser } = await colleague({ code: false });
    for (const code of ['0000', '7777', '1234', '0123', '6789', '9876', '3210', '123', '12a4', '12345'])
      expect((await browser.change('/account/unlock-code', { code })).status, code).toBe(422);
    expect((await browser.get('/account')).body).toMatchObject({ unlockCode: { set: false, since: null } });
  });

  it('is chosen, told to the screen and to the account, and removed', async () => {
    const { id, browser } = await colleague();
    expect((await browser.session()).body).toMatchObject({ unlockCode: true });
    expect((await browser.get('/account')).body).toMatchObject({ unlockCode: { set: true } });
    const [stored] = await rows<{ code_hash: string }>('SELECT code_hash FROM staff_unlock_codes WHERE user_id = $1', [id]);
    expect(stored!.code_hash).toMatch(/^\$argon2id\$/u);
    expect(await audited(id, 'UNLOCK_CODE_SET')).toBe(1);
    expect((await browser.delete('/account/unlock-code')).status).toBe(204);
    expect((await browser.session()).body).toMatchObject({ unlockCode: false });
    expect(await audited(id, 'UNLOCK_CODE_REMOVED')).toBe(1);
  });

  it('asks for a proof of identity, which it never gives', async () => {
    const { id, browser } = await colleague();
    await rows("UPDATE user_sessions SET proved_at = now() - interval '11 minutes' WHERE user_id = $1", [id]);
    expect(await browser.change('/account/unlock-code', { code: '1470' })).toMatchObject({ status: 403, body: { code: 'PROOF_REQUIRED' } });
    expect(await browser.delete('/account/unlock-code')).toMatchObject({ status: 403, body: { code: 'PROOF_REQUIRED' } });
    const before = (await sessionOf(id)).proved_at;
    expect((await browser.post('/auth/lock')).status).toBe(204);
    expect((await browser.post('/auth/unlock', { code: CODE })).status).toBe(204);
    expect((await sessionOf(id)).proved_at).toEqual(before);
    expect(await browser.change('/account/unlock-code', { code: '1470' })).toMatchObject({ status: 403, body: { code: 'PROOF_REQUIRED' } });
  });

  it('is forgotten with the account', async () => {
    const { id } = await colleague();
    await rows('SELECT app.close_account($1)', [id]);
    expect(await rows('SELECT 1 FROM staff_unlock_codes WHERE user_id = $1', [id])).toEqual([]);
  });
});

describe('a locked session', () => {
  it('answers who is there and nothing else, background requests included', async () => {
    const { id, browser } = await colleague();
    expect((await browser.post('/auth/lock')).status).toBe(204);
    expect((await sessionOf(id)).locked_at).not.toBeNull();
    expect(await audited(id, 'SESSION_LOCKED')).toBe(1);
    expect(await browser.session()).toMatchObject({ status: 200, body: { locked: true, firstName: 'Nora', initials: 'NT' } });
    expect(Object.keys((await browser.session()).body as object).sort()).toEqual(['firstName', 'initials', 'locked']);
    for (const answer of [
      await browser.get('/account'),
      await browser.get('/shell', { 'x-background': '1' }),
      await browser.get('/members'),
      await browser.post('/auth/lock'),
      await browser.change('/auth/preferences', { theme: 'dark', density: 'compact' }),
    ])
      expect(answer).toMatchObject(LOCKED);
  });

  it('comes by itself after thirty minutes without activity when a code is chosen; without one, the session is closed as before', async () => {
    const locked = await colleague();
    await idle(locked.id, 31);
    expect((await locked.browser.session()).body).toMatchObject({ locked: true });
    expect(await locked.browser.get('/account')).toMatchObject(LOCKED);
    expect((await locked.browser.post('/auth/unlock', { code: CODE })).status).toBe(204);
    expect((await locked.browser.session()).body).toMatchObject({ firstName: 'Nora', unlockCode: true });

    const closed = await colleague({ code: false });
    expect(await closed.browser.post('/auth/lock')).toMatchObject({ status: 409, body: { code: 'NO_UNLOCK_CODE' } });
    await idle(closed.id, 31);
    expect((await closed.browser.session()).status).toBe(401);
  });

  it('ends all the same twelve hours after the sign-in', async () => {
    const { id, browser } = await colleague();
    await browser.post('/auth/lock');
    await rows("UPDATE user_sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1", [id]);
    expect((await browser.session()).status).toBe(401);
    expect((await browser.post('/auth/unlock', { code: CODE })).status).toBe(401);
  });

  it('is opened again by the code, with another cookie', async () => {
    const { id, browser } = await colleague();
    await browser.post('/auth/lock');
    const before = browser.token!;
    expect(await browser.post('/auth/unlock', { code: '1470' })).toMatchObject({ status: 422, body: { code: 'INVALID_CODE', attemptsLeft: 4 } });
    expect((await browser.post('/auth/unlock', { code: CODE })).status).toBe(204);
    expect(browser.token).not.toBe(before);
    expect((await sessionOf(id)).locked_at).toBeNull();
    expect((await browser.get('/account')).status).toBe(200);
    expect(await audited(id, 'SESSION_UNLOCKED')).toBe(1);
    expect(await audited(id, 'UNLOCK_REFUSED')).toBe(1);
    // The former cookie opens nothing any more.
    expect((await new Browser(test).put('staff', before).session()).status).toBe(401);
    // Already open: nothing to do.
    expect(await browser.post('/auth/unlock', { code: CODE })).toMatchObject({ status: 409, body: { code: 'NOT_LOCKED' } });
  });

  it('is closed by the fifth wrong code: a whole sign-in is needed', async () => {
    const { id, browser } = await colleague();
    await browser.post('/auth/lock');
    for (const left of [4, 3, 2, 1])
      expect(await browser.post('/auth/unlock', { code: '1470' })).toMatchObject({ status: 422, body: { code: 'INVALID_CODE', attemptsLeft: left } });
    expect(await browser.post('/auth/unlock', { code: '1470' })).toMatchObject({ status: 423, body: { code: 'LOCKED', closed: true } });
    expect((await sessionOf(id)).revoked_at).not.toBeNull();
    expect((await browser.session()).status).toBe(401);
  });

  it('gives the same answer whether a code was chosen or not', async () => {
    const without = await colleague({ code: false });
    await rows('UPDATE user_sessions SET locked_at = now() WHERE user_id = $1', [without.id]);
    const withCode = await colleague();
    await withCode.browser.post('/auth/lock');
    const answers = [await without.browser.post('/auth/unlock', { code: '1470' }), await withCode.browser.post('/auth/unlock', { code: '1470' })];
    expect(answers.map(({ status, body }) => ({ status, body }))).toEqual([
      { status: 422, body: { code: 'INVALID_CODE', attemptsLeft: 4 } },
      { status: 422, body: { code: 'INVALID_CODE', attemptsLeft: 4 } },
    ]);
  });

  it('can be left by a real sign-out', async () => {
    const { id, browser } = await colleague();
    await browser.post('/auth/lock');
    expect((await browser.post('/auth/logout')).status).toBe(204);
    expect((await sessionOf(id)).revoked_at).not.toBeNull();
    expect((await browser.session()).status).toBe(401);
  });
});
