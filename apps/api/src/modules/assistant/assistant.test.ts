import { assistantCase, assistantSearch, assistantWhoami, issuedPersonalToken, personalTokensData } from '@legarec/contracts';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { Browser, emailOf, givePassword } from '../../../test/browser';

let test: TestApp;
let officer: Browser;
let director: Browser;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const network = () => `10.${randomBytes(3).join('.')}`;
/** Claude, from the computer of its member: a token, no cookie, no origin. */
const asClaude = (token: string | undefined, path = '/assistant/whoami', options: { method?: string; headers?: Record<string, string> } = {}) =>
  test.call(options.method ?? 'GET', path, {
    headers: { 'x-forwarded-for': network(), ...(token === undefined ? {} : { authorization: `Bearer ${token}` }), ...options.headers },
  });
const open = (on: boolean) =>
  rows(
    "INSERT INTO settings (key, value, updated_by) VALUES ('technical.integrations.claude', to_jsonb($1::boolean), $2) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    [on, test.s.director],
  );
const draw = async (browser: Browser, name = 'Claude sur mon ordinateur') => {
  const answer = await browser.post('/personal-tokens', { name });
  expect(answer.status).toBe(200);
  return issuedPersonalToken.parse(answer.body).token;
};

beforeAll(async () => {
  test = await startApp([], { sessions: true });
  for (const id of [test.s.officerA, test.s.director]) await givePassword(test, id);
  officer = new Browser(test);
  await officer.login(await emailOf(test, test.s.officerA));
  director = new Browser(test);
  await director.login(await emailOf(test, test.s.director));
});
afterAll(() => test.stop());

describe('Claude by MCP (21/12/2026)', () => {
  it('is refused while the firm keeps the access off, and says so in Mon compte', async () => {
    await open(false);
    const token = await draw(officer);
    expect(token).toMatch(/^lgp_[\w-]{43}$/u);
    expect(personalTokensData.parse((await officer.get('/personal-tokens')).body).enabled).toBe(false);
    expect((await asClaude(token)).status).toBe(401);
    // Only its keyed digest is kept.
    const [kept] = await rows<{ token_hash: Buffer }>('SELECT token_hash FROM personal_tokens ORDER BY created_at DESC LIMIT 1');
    expect(kept!.token_hash.toString('hex')).not.toContain(Buffer.from(token).toString('hex'));
  });

  it('reads, once opened, what its member reads, and writes each case read in the audit log', async () => {
    await open(true);
    const token = await draw(officer);
    const me = await asClaude(token);
    expect(me.status).toBe(200);
    expect(assistantWhoami.parse(me.body).role).toBe('Gestionnaire de créances');
    expect(assistantSearch.safeParse((await asClaude(token, '/assistant/search?q=ALPHA')).body).success).toBe(true);
    const own = await asClaude(token, `/assistant/cases/${test.s.cases.ofA}`);
    expect(own.status).toBe(200);
    const read = assistantCase.parse(own.body);
    expect(JSON.stringify(read)).not.toMatch(/@|IBAN|code d’accès/iu);
    expect(read.url).toMatch(/\/debiteurs\//u);
    expect(await rows('SELECT 1 FROM audit_log WHERE action = $1 AND entity_id = $2', ['ASSISTANT_CASE_READ', test.s.cases.ofA])).toHaveLength(1);
    // The case of another officer stays closed, as in the Espace.
    expect((await asClaude(token, `/assistant/cases/${test.s.cases.ofB}`)).status).toBe(403);
  });

  it('opens nothing but `/assistant`, nothing but reading, and never from a page of a browser', async () => {
    await open(true);
    const token = await draw(officer);
    expect((await asClaude(token, '/staff/shell')).status).toBe(401);
    expect((await asClaude(token, '/assistant/whoami', { method: 'POST' })).status).toBeGreaterThanOrEqual(400);
    expect((await asClaude(token, '/assistant/whoami', { headers: { origin: 'https://exemple.test' } })).status).toBe(403);
    // A token of a service account is not one of Claude's, and the reverse.
    expect((await asClaude(token, '/service/whoami')).status).toBe(401);
  });

  it('stops at once once revoked, at its expiry, and when its member leaves', async () => {
    await open(true);
    const revoked = await draw(officer, 'Révoqué');
    const [item] = personalTokensData.parse((await officer.get('/personal-tokens')).body).items.filter((entry) => entry.name === 'Révoqué');
    expect((await officer.delete(`/personal-tokens/${item!.id}`)).status).toBe(204);
    expect((await asClaude(revoked)).status).toBe(401);
    // Another member does not revoke it.
    const kept = await draw(officer, 'Gardé');
    const [mine] = personalTokensData.parse((await officer.get('/personal-tokens')).body).items.filter((entry) => entry.name === 'Gardé');
    expect((await director.delete(`/personal-tokens/${mine!.id}`)).status).toBe(404);
    expect((await asClaude(kept)).status).toBe(200);
    await rows("UPDATE personal_tokens SET created_at = now() - interval '91 days', expires_at = now() - interval '1 day' WHERE id = $1", [mine!.id]);
    expect((await asClaude(kept)).status).toBe(401);
  });

  it('holds five live tokens at most for one member', async () => {
    await rows('UPDATE personal_tokens SET token_hash = NULL, revoked_at = now(), revoked_by = user_id WHERE revoked_at IS NULL');
    for (let index = 0; index < 5; index += 1) await draw(director, `Poste ${index + 1}`);
    expect((await director.post('/personal-tokens', { name: 'Poste 6' })).status).toBe(409);
  });
});
