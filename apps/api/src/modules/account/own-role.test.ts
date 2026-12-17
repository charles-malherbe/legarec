import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { Browser, newAccount } from '../../../test/browser';

let test: TestApp;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const signedIn = async (role: string) => {
  const { id, email } = await newAccount(test, { role });
  const browser = new Browser(test);
  await browser.login(email);
  return { id, browser };
};
const roleOf = async (id: string) => (await rows<{ role: string }>('SELECT role FROM users WHERE id = $1', [id]))[0]!.role;
/** Every other Director made inactive: this one is the last. */
const alone = (id: string) =>
  rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE role = 'DIRECTOR' AND status = 'ACTIVE' AND id <> $1", [id]);

beforeAll(async () => {
  test = await startApp([], { sessions: true });
});
afterAll(() => test.stop());

/** « Changer mon rôle » (17/12/2026): the Director alone, never the last one. */
describe('one’s own role', () => {
  it('lets a Director become a claims officer: their cases go to nobody, every session closes, the audit says it', async () => {
    await signedIn('DIRECTOR');
    const { id, browser } = await signedIn('DIRECTOR');
    const [creditor] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Crédit Horizon') RETURNING id");
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'Paul Meunier') RETURNING id");
    const [held] = await rows<{ id: string }>(
      "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ('LGR-2026-77001', $1, $2, $3) RETURNING id",
      [creditor!.id, debtor!.id, id],
    );
    expect((await browser.change('/account/role', { role: 'CLAIMS_OFFICER' })).status).toBe(204);
    expect(await roleOf(id)).toBe('CLAIMS_OFFICER');
    expect(await rows('SELECT officer_id FROM cases WHERE id = $1', [held!.id])).toEqual([{ officer_id: null }]);
    expect(await rows('SELECT 1 FROM user_sessions WHERE user_id = $1 AND revoked_at IS NULL', [id])).toEqual([]);
    expect(await rows("SELECT params FROM audit_log WHERE actor_id = $1 AND action = 'OWN_ROLE_CHANGED'", [id])).toEqual([
      { params: { from: 'DIRECTOR', to: 'CLAIMS_OFFICER' } },
    ]);
    // Signed out: the next request asks for a sign-in.
    expect((await browser.get('/account')).status).toBe(401);
  });

  it('never leaves the firm without a Director, nor takes the role of the manager while another holds it', async () => {
    const { id, browser } = await signedIn('DIRECTOR');
    await signedIn('DIRECTOR');
    await rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE role = 'COLLECTION_MANAGER' AND status <> 'DISABLED'");
    await signedIn('COLLECTION_MANAGER');
    expect(await browser.change('/account/role', { role: 'COLLECTION_MANAGER' })).toMatchObject({ status: 409, body: { code: 'ROLE_TAKEN' } });
    await alone(id);
    expect(await browser.change('/account/role', { role: 'DEVELOPER' })).toMatchObject({ status: 409, body: { code: 'LAST_DIRECTOR' } });
    expect(await roleOf(id)).toBe('DIRECTOR');
  });

  it('is the Director’s alone, after a recent proof of identity, and never to Director nor creditor', async () => {
    // The Developer, who signs in with a second factor, is refused in test/matrix.ts.
    for (const role of ['COLLECTION_MANAGER', 'CLAIMS_OFFICER']) {
      if (role === 'COLLECTION_MANAGER') await rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE role = 'COLLECTION_MANAGER'");
      const { id, browser } = await signedIn(role);
      expect((await browser.change('/account/role', { role: 'CLAIMS_OFFICER' })).status).toBe(403);
      expect(await roleOf(id)).toBe(role);
    }
    const { id, browser } = await signedIn('DIRECTOR');
    await signedIn('DIRECTOR');
    for (const role of ['DIRECTOR', 'CREDITOR']) expect((await browser.change('/account/role', { role })).status).toBe(422);
    await rows("UPDATE user_sessions SET proved_at = now() - interval '11 minutes' WHERE user_id = $1", [id]);
    expect(await browser.change('/account/role', { role: 'DEVELOPER' })).toMatchObject({ status: 403, body: { code: 'PROOF_REQUIRED' } });
    expect(await roleOf(id)).toBe('DIRECTOR');
  });
});
