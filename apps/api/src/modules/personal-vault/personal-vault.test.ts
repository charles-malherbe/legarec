import { VAULT_ENTRIES_MAX, vaultEntries, vaultSecret } from '@legarec/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { Browser, emailOf, givePassword, newAccount } from '../../../test/browser';

let test: TestApp;
let director: Browser;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const colleague = async (role = 'CLAIMS_OFFICER') => {
  // The firm has one manager at most: the one of the test set gives their place.
  if (role === 'COLLECTION_MANAGER')
    await rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE role = 'COLLECTION_MANAGER' AND status = 'ACTIVE'");
  const { id, email } = await newAccount(test, { role: role === 'DEVELOPER' ? 'CLAIMS_OFFICER' : role });
  const browser = new Browser(test);
  await browser.login(email);
  // Signed in first: a new Developer sets up a second factor before anything else, which second-factors.test.ts covers.
  if (role === 'DEVELOPER') await rows("UPDATE users SET role = 'DEVELOPER', two_factor_required = true WHERE id = $1", [id]);
  return { id, browser };
};
const ENTRY = { name: 'Impôts', site: 'https://www.impots.gouv.fr', login: 'cabinet-test', password: ' valeur-fictive 1 ', note: 'note-fictive' };
const list = async (browser: Browser) => vaultEntries.parse((await browser.get('/account/vault')).body).items;
const kept = (id: string) => rows('SELECT 1 FROM personal_vault_entries WHERE user_id = $1', [id]);

beforeAll(async () => {
  test = await startApp([], { sessions: true });
  await givePassword(test, test.s.director);
  director = new Browser(test);
  await director.login(await emailOf(test, test.s.director));
});
afterAll(() => test.stop());

describe('Mon compte › Coffre', () => {
  it('keeps an entry, lists it without its password, and opens it as it was typed', async () => {
    const { id, browser } = await colleague();
    expect((await browser.post('/account/vault', ENTRY)).status).toBe(204);
    const [entry] = await list(browser);
    expect(entry).toMatchObject({ kind: 'LOGIN', name: 'Impôts', site: ENTRY.site, login: 'cabinet-test' });
    expect(JSON.stringify(entry)).not.toContain('fictive');
    const answer = await browser.post(`/account/vault/${entry!.id}/reveal`);
    expect(answer.status).toBe(200);
    expect(vaultSecret.parse(answer.body)).toEqual({ password: ENTRY.password, note: ENTRY.note, totp: '' });
    // Who and what, never which site.
    const told = await rows<{ action: string; params: unknown }>(
      "SELECT action, params FROM audit_log WHERE actor_id = $1 AND action LIKE 'VAULT_ENTRY_%' ORDER BY occurred_at, id",
      [id],
    );
    expect(told.map((row) => row.action)).toEqual(['VAULT_ENTRY_ADDED', 'VAULT_ENTRY_REVEALED']);
    expect(JSON.stringify(told)).not.toMatch(/imp[oô]t|cabinet|fictive/iu);
  });

  it('writes nothing readable in the database, the name of the site included', async () => {
    const { id, browser } = await colleague();
    await browser.post('/account/vault', ENTRY);
    const [row] = await rows<{ details: string; secret: string }>(
      "SELECT encode(details_cipher, 'escape') AS details, encode(secret_cipher, 'escape') AS secret FROM personal_vault_entries WHERE user_id = $1",
      [id],
    );
    expect(`${row!.details}${row!.secret}`).not.toMatch(/imp|cabinet|fictive/iu);
    // Neither does what the API remembers of the requests.
    const remembered = await rows('SELECT result FROM idempotency_keys WHERE result IS NOT NULL AND route LIKE $1', ['%account/vault%']);
    expect(remembered).toEqual([]);
  });

  it.each(['CLAIMS_OFFICER', 'COLLECTION_MANAGER', 'DEVELOPER', 'DIRECTOR'])('is closed to everyone else, a %s included', async (role) => {
    const { browser } = await colleague();
    await browser.post('/account/vault', ENTRY);
    const [entry] = await list(browser);
    const other = role === 'DIRECTOR' ? director : (await colleague(role)).browser;
    expect((await list(other)).map((item) => item.id)).not.toContain(entry!.id);
    expect((await other.post(`/account/vault/${entry!.id}/reveal`)).status).toBe(404);
    expect((await other.change(`/account/vault/${entry!.id}`, ENTRY)).status).toBe(404);
    expect((await other.delete(`/account/vault/${entry!.id}`)).status).toBe(404);
    expect(await list(browser)).toHaveLength(1);
  });

  it('cannot open a value moved to the line of someone else', async () => {
    const [one, other] = [await colleague(), await colleague()];
    await one.browser.post('/account/vault', ENTRY);
    await other.browser.post('/account/vault', { ...ENTRY, name: 'Autre' });
    await rows('UPDATE personal_vault_entries SET secret_cipher = (SELECT secret_cipher FROM personal_vault_entries WHERE user_id = $1) WHERE user_id = $2', [
      one.id,
      other.id,
    ]);
    const [entry] = await list(other.browser);
    expect((await other.browser.post(`/account/vault/${entry!.id}/reveal`)).status).toBe(500);
  });

  it('changes and removes an entry, and refuses an address that is not one of the web', async () => {
    const { id, browser } = await colleague();
    await browser.post('/account/vault', ENTRY);
    const [entry] = await list(browser);
    expect((await browser.change(`/account/vault/${entry!.id}`, { ...ENTRY, site: 'javascript:alert(1)' })).status).toBe(422);
    expect((await browser.change(`/account/vault/${entry!.id}`, { ...ENTRY, name: 'Taxes', password: 'autre-fictive', note: '' })).status).toBe(204);
    expect((await list(browser))[0]!.name).toBe('Taxes');
    expect((await browser.post(`/account/vault/${entry!.id}/reveal`)).body).toEqual({ password: 'autre-fictive', note: '', totp: '' });
    expect((await browser.delete(`/account/vault/${entry!.id}`)).status).toBe(204);
    expect(await kept(id)).toEqual([]);
  });

  it('keeps a note as a note when an application that knows no kind changes it, and the longest one', async () => {
    const { browser } = await colleague();
    const note = '\u{1F512}'.repeat(1000);
    expect((await browser.post('/account/vault', { ...ENTRY, kind: 'NOTE', site: '', login: '', password: '', note: '' })).status).toBe(422);
    expect((await browser.post('/account/vault', { ...ENTRY, kind: 'NOTE', site: '', login: '', password: '', note })).status).toBe(204);
    const [entry] = await list(browser);
    expect(entry!.kind).toBe('NOTE');
    expect((await browser.post(`/account/vault/${entry!.id}/reveal`)).body).toEqual({ password: '', note, totp: '' });
    expect((await browser.change(`/account/vault/${entry!.id}`, ENTRY)).status).toBe(204);
    expect((await list(browser))[0]).toMatchObject({ kind: 'NOTE', name: ENTRY.name });
    expect((await browser.change(`/account/vault/${entry!.id}`, { ...ENTRY, kind: 'CODE' })).status).toBe(204);
    expect((await list(browser))[0]!.kind).toBe('CODE');
  });

  it('keeps the key of the codes of a site, says only that there is one, and loses it neither to an older application', async () => {
    const { id, browser } = await colleague();
    const totp = 'otpauth://totp/Exemple:cabinet-test?secret=gezdgnbvgy3tqojq&issuer=Exemple';
    expect((await browser.post('/account/vault', { ...ENTRY, totp: '123 456' })).status).toBe(422);
    expect((await browser.post('/account/vault', { ...ENTRY, totp })).status).toBe(204);
    const [entry] = await list(browser);
    expect(entry!.twoFactor).toBe(true);
    expect(JSON.stringify(entry)).not.toMatch(/gezd/iu);
    const [row] = await rows<{ kept: string }>(
      "SELECT encode(details_cipher, 'escape') || encode(secret_cipher, 'escape') AS kept FROM personal_vault_entries WHERE user_id = $1",
      [id],
    );
    expect(row!.kept).not.toMatch(/gezd|otpauth/iu);
    const opened = async () => (await browser.post(`/account/vault/${entry!.id}/reveal`)).body;
    expect(await opened()).toMatchObject({ totp: 'GEZDGNBVGY3TQOJQ' });
    // Changed by an application that does not know the codes.
    await browser.change(`/account/vault/${entry!.id}`, { ...ENTRY, name: 'Taxes' });
    expect(await opened()).toMatchObject({ totp: 'GEZDGNBVGY3TQOJQ' });
    expect((await list(browser))[0]).toMatchObject({ name: 'Taxes', twoFactor: true });
    await browser.change(`/account/vault/${entry!.id}`, { ...ENTRY, totp: '' });
    expect(await opened()).toMatchObject({ totp: '' });
    expect((await list(browser))[0]!.twoFactor).toBe(false);
  });

  it('has room for the longest entry, its key included', async () => {
    const { browser } = await colleague();
    const long = { ...ENTRY, password: '\u0001'.repeat(500), note: `a${'\u0001'.repeat(1998)}a`, totp: 'A'.repeat(256) };
    expect((await browser.post('/account/vault', long)).status).toBe(204);
  });

  it('stops at the most entries a vault holds', async () => {
    const { id, browser } = await colleague();
    await rows(
      "INSERT INTO personal_vault_entries (user_id, details_cipher, secret_cipher) SELECT $1, decode(repeat('00', 40), 'hex'), decode(repeat('00', 40), 'hex') FROM generate_series(1, $2::int)",
      [id, VAULT_ENTRIES_MAX],
    );
    expect(await browser.post('/account/vault', ENTRY)).toMatchObject({ status: 409, body: { code: 'VAULT_FULL' } });
  });

  it('goes with the account, removed or anonymized, and stays while it is only disabled', async () => {
    const add = (id: string) =>
      rows(
        "INSERT INTO personal_vault_entries (user_id, details_cipher, secret_cipher) VALUES ($1, decode(repeat('00', 40), 'hex'), decode(repeat('00', 40), 'hex'))",
        [id],
      );
    const unused = await newAccount(test);
    await add(unused.id);
    expect(await director.post(`/members/${unused.id}/erase`, { cases: 0, erase: true })).toMatchObject({ status: 200, body: { outcome: 'DELETED' } });
    expect(await kept(unused.id)).toEqual([]);
    const active = await colleague();
    await add(active.id);
    await rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE id = $1", [active.id]);
    expect(await kept(active.id)).toHaveLength(1);
    expect(await director.post(`/members/${active.id}/erase`, { cases: 0, erase: false })).toMatchObject({ status: 200, body: { outcome: 'ANONYMIZED' } });
    expect(await kept(active.id)).toEqual([]);
  });
});
