import { issuedPassword, mailboxesData } from '@legarec/contracts';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { Vault } from '../vault/vault';
import { Keyring } from '../../platform/crypto/keyring';
import { Database } from '../../platform/database/database';
import { createLogger } from '../../platform/logging/logger';
import { keysIn } from '../vault/internal-keys';
import { passwordBinding } from './mailbox-password';
import { drawMailboxPassword } from './mailboxes.controller';
import { censusMailboxes, resealMailboxPasswords } from './mailboxes.jobs';
import { OVH_ENDPOINT, OvhMailClient, OvhRefused, ovhSignature, type JsonClient } from './ovh';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff/mailboxes${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const list = async (as = 'director') => mailboxesData.parse((await call(as, 'GET', '')).body);
const local = () => `f${randomBytes(5).toString('hex')}`;
const create = async (as = 'director', body: Record<string, unknown> = {}) => call(as, 'POST', '', { local: local(), holderId: null, sizeMb: 5000, ...body });
const boxOf = async (address: string) => (await list()).items.find((item) => item.address === address)!;
const census = () =>
  censusMailboxes(worker.asWorker, {
    vault: new Vault(test.config),
    real: () => false,
    simulated: worker.mailboxes,
    client: () => Promise.reject(new Error('never')),
    logger: createLogger('silent'),
  });
const actions = async (id: string) =>
  (await rows<{ action: string }>('SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at, ctid', [id])).map((row) => row.action);

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the mailboxes', () => {
  it('start with recouvrement@, protected, read with the password of the vault', async () => {
    const { items, sizes } = await list('developer');
    expect(items[0]).toMatchObject({ address: 'recouvrement@legarec.fr', kind: 'SHARED', protected: true, connection: 'PASSWORD_NEEDED', holder: null });
    expect(sizes).toEqual([1000, 5000, 10000]);
    await rows("INSERT INTO vault_secrets (name, value_cipher) VALUES ('COLLECTION_MAILBOX_PASSWORD', '\\x00')");
    expect((await list()).items[0]!.connection).toBe('OK');
    await rows("DELETE FROM vault_secrets WHERE name = 'COLLECTION_MAILBOX_PASSWORD'");
  });

  it('are read by the Director and the Developer only', async () => {
    for (const as of ['manager', 'officerA', 'partnerA']) expect((await call(as, 'GET', '')).status).toBe(403);
  });

  it('are created with a password shown once, kept encrypted, then made at OVH by the worker', async () => {
    const name = local();
    const answer = await create('developer', { local: name });
    expect(answer.status).toBe(200);
    const { password } = issuedPassword.parse(answer.body);
    expect(password).toMatch(/^[A-Za-z0-9]{20}$/u);
    const address = `${name}@legarec.fr`;
    expect(await boxOf(address)).toMatchObject({ kind: 'FUNCTION', connection: 'PENDING', sizeMb: 5000, usedMb: 0, protected: false });
    const everywhere = JSON.stringify([
      await rows("SELECT encode(password_cipher, 'escape') FROM mailboxes"),
      await rows('SELECT * FROM audit_log'),
      await rows('SELECT * FROM outbox'),
      await rows("SELECT encode(result, 'escape') FROM idempotency_keys"),
      await list(),
    ]);
    expect(everywhere + test.logs.join('')).not.toContain(password);
    await worker.run();
    expect(worker.mailboxes.accounts.get(name)).toEqual({ password, sizeMb: 5000 });
    const box = await boxOf(address);
    expect(box.connection).toBe('OK');
    expect(await actions(box.id)).toEqual(['MAILBOX_CREATED']);
    expect((await list()).history[0]).toMatchObject({ what: `Boîte e-mail créée : ${address}` });
  });

  it('refuse an address already there, recouvrement@, a reserved one for a person, and a size not offered', async () => {
    const name = local();
    expect((await create('director', { local: name })).status).toBe(200);
    expect((await create('director', { local: name })).body).toMatchObject({ code: 'ADDRESS_TAKEN' });
    expect((await create('director', { local: 'recouvrement' })).status).toBe(422);
    expect((await create('director', { local: 'support', holderId: test.s.officerA })).status).toBe(422);
    expect((await create('director', { sizeMb: 2000 })).status).toBe(422);
    // With a holder, the address is that of their account.
    expect((await create('director', { holderId: test.s.officerA })).status).toBe(422);
  });

  it('are refused to the manager, and to the Developer without the technical delegation', async () => {
    expect((await create('manager')).status).toBe(403);
    expect((await create('managerAlone')).status).toBe(403);
  });

  it('answer a request made at the invitation of a collaborator, who is then invited', async () => {
    const name = local();
    const { rows: invited } = await test.database.admin.query<{ id: string }>(
      "INSERT INTO users (role, status, first_name, last_name, email, invited_by, invited_at) VALUES ('CLAIMS_OFFICER', 'INVITED', 'Nadia', 'Kaci', $1, $2, now()) RETURNING id",
      [`${name}@legarec.fr`, test.s.manager],
    );
    const userId = invited[0]!.id;
    const [request] = await rows<{ id: string }>('INSERT INTO mailbox_requests (user_id, local, requested_by) VALUES ($1, $2, $3) RETURNING id', [
      userId,
      name,
      test.s.manager,
    ]);
    const before = await list();
    expect(before.requests).toContainEqual({ id: request!.id, holder: 'Nadia Kaci', local: name, requestedBy: expect.any(String), taken: false });
    expect(before.holders.map((item) => item.id)).not.toContain(userId);
    // The address and the holder come from the request, whatever the screen sends.
    const answer = await create('director', { local: 'autre', requestId: request!.id });
    expect(answer.status).toBe(200);
    expect(await boxOf(`${name}@legarec.fr`)).toMatchObject({ kind: 'MEMBER', holder: 'Nadia Kaci' });
    expect((await list()).requests.map((item) => item.id)).not.toContain(request!.id);
    expect((await create('director', { requestId: request!.id })).body).toMatchObject({ code: 'REQUEST_GONE' });
    // Queued once the mailbox exists at OVH, then sent.
    const mails = [...(await worker.run()), ...(await worker.run())];
    expect(mails.map((mail) => [mail.name, mail.to])).toEqual([['staff-invitation', `${name}@legarec.fr`]]);
  });

  it('let a request be refused, without touching the account', async () => {
    const name = local();
    const { rows: invited } = await test.database.admin.query<{ id: string }>(
      "INSERT INTO users (role, status, first_name, last_name, email, invited_by, invited_at) VALUES ('CLAIMS_OFFICER', 'INVITED', 'Léa', 'Roux', $1, $2, now()) RETURNING id",
      [`${name}@legarec.fr`, test.s.manager],
    );
    const [request] = await rows<{ id: string }>('INSERT INTO mailbox_requests (user_id, local, requested_by) VALUES ($1, $2, $3) RETURNING id', [
      invited[0]!.id,
      name,
      test.s.manager,
    ]);
    expect((await call('developer', 'DELETE', `/requests/${request!.id}`)).status).toBe(204);
    expect((await call('developer', 'DELETE', `/requests/${request!.id}`)).status).toBe(404);
    expect(await rows('SELECT status FROM users WHERE id = $1', [invited[0]!.id])).toEqual([{ status: 'INVITED' }]);
    expect((await list()).history[0]).toMatchObject({ what: `Demande de boîte e-mail refusée : ${name}@legarec.fr` });
  });

  it('change a password, shown once, but never that of recouvrement@', async () => {
    const name = local();
    await create('director', { local: name });
    await worker.run();
    const box = await boxOf(`${name}@legarec.fr`);
    const answer = await call('director', 'POST', `/${box.id}/password`);
    expect(answer.status).toBe(200);
    const { password } = issuedPassword.parse(answer.body);
    expect((await boxOf(box.address)).connection).toBe('PENDING');
    await worker.run();
    expect(worker.mailboxes.accounts.get(name)?.password).toBe(password);
    expect((await boxOf(box.address)).connection).toBe('OK');
    const shared = (await list()).items[0]!;
    expect((await call('director', 'POST', `/${shared.id}/password`)).status).toBe(403);
    expect((await call('director', 'POST', `/${randomUUID()}/password`)).status).toBe(404);
  });

  it('add, change and remove a redirection, at OVH too', async () => {
    const name = local();
    await create('director', { local: name });
    const box = await boxOf(`${name}@legarec.fr`);
    expect((await call('director', 'POST', `/${box.id}/redirections`, { to: 'suivi@exemple.test' })).status).toBe(204);
    await worker.run();
    const [redirection] = (await boxOf(box.address)).redirections;
    expect(redirection).toMatchObject({ to: 'suivi@exemple.test' });
    expect([...worker.mailboxes.redirections.values()]).toContainEqual({ from: box.address, to: 'suivi@exemple.test' });
    expect((await call('director', 'PUT', `/${box.id}/redirections/${redirection!.id}`, { to: 'autre@exemple.test' })).status).toBe(204);
    await worker.run();
    expect([...worker.mailboxes.redirections.values()]).toContainEqual({ from: box.address, to: 'autre@exemple.test' });
    expect((await call('director', 'DELETE', `/${box.id}/redirections/${redirection!.id}`)).status).toBe(204);
    expect((await boxOf(box.address)).redirections).toEqual([]);
    await worker.run();
    expect([...worker.mailboxes.redirections.values()].filter((item) => item.from === box.address)).toEqual([]);
    expect(await rows('SELECT 1 FROM mailbox_redirections WHERE id = $1', [redirection!.id])).toEqual([]);
    expect((await call('director', 'DELETE', `/${box.id}/redirections/${redirection!.id}`)).status).toBe(404);
    expect(await actions(box.id)).toEqual(['MAILBOX_CREATED', 'MAILBOX_REDIRECTION_ADDED', 'MAILBOX_REDIRECTION_CHANGED', 'MAILBOX_REDIRECTION_REMOVED']);
  });

  it('keep an automatic reply, never on recouvrement@', async () => {
    const name = local();
    await create('director', { local: name });
    const box = await boxOf(`${name}@legarec.fr`);
    const reply = { text: 'Absente jusqu’au 2 janvier.', until: '2027-01-02' };
    expect((await call('developer', 'PUT', `/${box.id}/auto-reply`, reply)).status).toBe(204);
    expect((await boxOf(box.address)).autoReply).toEqual(reply);
    await worker.run();
    expect(worker.mailboxes.responders.get(name)).toEqual(reply);
    expect((await call('developer', 'DELETE', `/${box.id}/auto-reply`)).status).toBe(204);
    expect((await boxOf(box.address)).autoReply).toBeNull();
    await worker.run();
    expect(worker.mailboxes.responders.has(name)).toBe(false);
    expect((await call('developer', 'DELETE', `/${box.id}/auto-reply`)).status).toBe(404);
    const shared = (await list()).items[0]!;
    expect((await call('director', 'PUT', `/${shared.id}/auto-reply`, reply)).status).toBe(403);
    expect((await call('director', 'PUT', `/${box.id}/auto-reply`, { text: '   ', until: null })).status).toBe(422);
  });

  it('are removed at OVH with their whole address typed again, then leave the list and stay in the history (10/12/2026)', async () => {
    const name = local();
    const address = `${name}@legarec.fr`;
    await create('director', { local: name });
    await worker.run();
    const box = await boxOf(address);
    await call('director', 'POST', `/${box.id}/redirections`, { to: 'suivi@exemple.test' });
    await worker.run();
    expect(box).toMatchObject({ removable: true, removing: false, problem: null });
    expect((await call('director', 'POST', `/${box.id}/remove`, { address: 'autre@legarec.fr' })).status).toBe(422);
    expect((await call('manager', 'POST', `/${box.id}/remove`, { address })).status).toBe(403);
    expect((await call('developer', 'POST', `/${box.id}/remove`, { address })).status).toBe(204);
    expect(await boxOf(address)).toMatchObject({ connection: 'REMOVING', removing: true, removable: false });
    expect(await rows('SELECT password_cipher FROM mailboxes WHERE id = $1', [box.id])).toEqual([{ password_cipher: null }]);
    // Nothing more changes on it meanwhile.
    expect((await call('director', 'POST', `/${box.id}/password`)).body).toMatchObject({ code: 'MAILBOX_REMOVING' });
    expect((await call('director', 'POST', `/${box.id}/remove`, { address })).body).toMatchObject({ code: 'MAILBOX_REMOVING' });
    await worker.run();
    expect(worker.mailboxes.accounts.has(name)).toBe(false);
    expect([...worker.mailboxes.redirections.values()].filter((item) => item.from === address)).toEqual([]);
    const after = await list();
    expect(after.items.map((item) => item.address)).not.toContain(address);
    expect(after.history.slice(0, 2).map((item) => item.what)).toEqual([
      `Boîte e-mail supprimée chez OVH : ${address}`,
      `Suppression d’une boîte e-mail demandée : ${address}`,
    ]);
    expect(await actions(box.id)).toEqual(['MAILBOX_CREATED', 'MAILBOX_REDIRECTION_ADDED', 'MAILBOX_REMOVAL_ASKED', 'MAILBOX_REMOVED']);
    expect((await call('director', 'POST', `/${box.id}/remove`, { address })).status).toBe(404);
    // The address may be given again.
    expect((await create('director', { local: name })).status).toBe(200);
  });

  it('never remove recouvrement@, nor the mailbox of a collaborator still active or invited', async () => {
    const shared = (await list()).items[0]!;
    expect(shared.removable).toBe(false);
    expect((await call('director', 'POST', `/${shared.id}/remove`, { address: shared.address })).status).toBe(403);
    const name = local();
    const address = `${name}@legarec.fr`;
    const [holder] = await rows<{ id: string }>(
      "INSERT INTO users (role, status, first_name, last_name, email) VALUES ('CLAIMS_OFFICER', 'ACTIVE', 'Inès', 'Vidal', $1) RETURNING id",
      [address],
    );
    const [box] = await rows<{ id: string }>(
      "INSERT INTO mailboxes (address, kind, holder_id, size_mb, ovh_state) VALUES ($1, 'MEMBER', $2, 5000, 'DONE') RETURNING id",
      [address, holder!.id],
    );
    expect((await boxOf(address)).removable).toBe(false);
    expect((await call('director', 'POST', `/${box!.id}/remove`, { address })).body).toMatchObject({ code: 'HOLDER_ACTIVE' });
    await rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE id = $1", [holder!.id]);
    expect((await boxOf(address)).removable).toBe(true);
    expect((await call('director', 'POST', `/${box!.id}/remove`, { address: address.toUpperCase() })).status).toBe(204);
  });

  it('are never made twice: for a collaborator who has one or for whom one is asked, nor at the address of a person', async () => {
    const name = local();
    const [person] = await rows<{ id: string }>(
      "INSERT INTO users (role, status, first_name, last_name, email) VALUES ('CLAIMS_OFFICER', 'ACTIVE', 'Paul', 'Simon', $1) RETURNING id",
      [`${name}@legarec.fr`],
    );
    const id = person!.id;
    expect((await list()).holders.map((item) => item.id)).toContain(id);
    expect((await create('director', { local: name })).body).toMatchObject({ code: 'ADDRESS_OF_MEMBER' });
    const [request] = await rows<{ id: string }>('INSERT INTO mailbox_requests (user_id, local, requested_by) VALUES ($1, $2, $3) RETURNING id', [
      id,
      name,
      test.s.director,
    ]);
    expect((await create('director', { local: name, holderId: id })).body).toMatchObject({ code: 'HOLDER_HAS_REQUEST' });
    expect((await create('director', { requestId: request!.id })).status).toBe(200);
    expect((await list()).holders.map((item) => item.id)).not.toContain(id);
    expect((await create('director', { local: name, holderId: id })).status).toBe(409);
  });
});

describe('the mailboxes read at OVH every night (question 239)', () => {
  it('write in those made outside the application, with no password known, once', async () => {
    const name = local();
    worker.mailboxes.accounts.set(name, { password: 'inconnu', sizeMb: 10000 });
    worker.mailboxes.used.set(name, 1234);
    expect((await census()).found).toBe(1);
    const box = await boxOf(`${name}@legarec.fr`);
    expect(box).toMatchObject({ kind: 'FUNCTION', holder: null, connection: 'PASSWORD_NEEDED', sizeMb: 10000, usedMb: 1234, protected: false });
    expect(await actions(box.id)).toEqual(['MAILBOX_FOUND']);
    expect((await list()).history.find((entry) => entry.what.endsWith(box.address))).toMatchObject({ what: `Boîte e-mail trouvée chez OVH : ${box.address}` });
    expect(await rows('SELECT password_cipher FROM mailboxes WHERE id = $1', [box.id])).toEqual([{ password_cipher: null }]);
    expect((await census()).found).toBe(0);
    expect(await actions(box.id)).toEqual(['MAILBOX_FOUND']);
  });

  it('keep the size and the space used of the others up to date, but not of one being made', async () => {
    const name = local();
    await create('director', { local: name, sizeMb: 1000 });
    await census();
    expect(await boxOf(`${name}@legarec.fr`)).toMatchObject({ connection: 'PENDING', sizeMb: 1000, usedMb: 0 });
    await worker.run();
    worker.mailboxes.accounts.get(name)!.sizeMb = 5000;
    worker.mailboxes.used.set(name, 42);
    await census();
    expect(await boxOf(`${name}@legarec.fr`)).toMatchObject({ connection: 'OK', sizeMb: 5000, usedMb: 42 });
  });

  it('give a found mailbox to the collaborator of that address, invited once it has a password', async () => {
    const name = local();
    await test.database.admin.query(
      "INSERT INTO users (role, status, first_name, last_name, email, invited_by, invited_at) VALUES ('CLAIMS_OFFICER', 'INVITED', 'Inès', 'Morel', $1, $2, now())",
      [`${name}@legarec.fr`, test.s.manager],
    );
    worker.mailboxes.accounts.set(name, { password: 'inconnu', sizeMb: 5000 });
    await census();
    const box = await boxOf(`${name}@legarec.fr`);
    expect(box).toMatchObject({ kind: 'MEMBER', holder: 'Inès Morel', connection: 'PASSWORD_NEEDED' });
    expect(await worker.run()).toEqual([]);
    const { password } = issuedPassword.parse((await call('director', 'POST', `/${box.id}/password`)).body);
    const mails = [...(await worker.run()), ...(await worker.run())];
    expect(worker.mailboxes.accounts.get(name)?.password).toBe(password);
    expect(mails.map((mail) => [mail.name, mail.to])).toEqual([['staff-invitation', `${name}@legarec.fr`]]);
    // Not twice.
    await call('director', 'POST', `/${box.id}/password`);
    expect([...(await worker.run()), ...(await worker.run())]).toEqual([]);
  });

  it('close the request of a collaborator whose mailbox OVH already had (11/12/2026)', async () => {
    const name = local();
    const { rows: invited } = await test.database.admin.query<{ id: string }>(
      "INSERT INTO users (role, status, first_name, last_name, email, invited_by, invited_at) VALUES ('CLAIMS_OFFICER', 'INVITED', 'Léa', 'Roux', $1, $2, now()) RETURNING id",
      [`${name}@legarec.fr`, test.s.manager],
    );
    const [request] = await rows<{ id: string }>('INSERT INTO mailbox_requests (user_id, local, requested_by) VALUES ($1, $2, $3) RETURNING id', [
      invited[0]!.id,
      name,
      test.s.manager,
    ]);
    expect((await list()).requests.map((item) => item.id)).toContain(request!.id);
    worker.mailboxes.accounts.set(name, { password: 'inconnu', sizeMb: 5000 });
    await census();
    // The mailbox is theirs, and their request leaves the list: nothing is left to create nor to refuse.
    expect(await boxOf(`${name}@legarec.fr`)).toMatchObject({ kind: 'MEMBER', holder: 'Léa Roux' });
    expect((await list()).requests.map((item) => item.id)).not.toContain(request!.id);
    expect(await rows('SELECT status FROM mailbox_requests WHERE id = $1', [request!.id])).toEqual([{ status: 'DONE' }]);
    expect((await call('director', 'DELETE', `/requests/${request!.id}`)).status).toBe(404);
  });

  it('say a mailbox whose creation failed but that OVH has needs a new password', async () => {
    const name = local();
    worker.mailboxes.accounts.set(name, { password: 'inconnu', sizeMb: 5000 });
    await create('director', { local: name });
    await worker.run();
    expect((await boxOf(`${name}@legarec.fr`)).connection).toBe('ERROR');
    await census();
    expect(await boxOf(`${name}@legarec.fr`)).toMatchObject({ connection: 'PASSWORD_NEEDED' });
    expect(await rows('SELECT password_cipher FROM mailboxes WHERE address = $1', [`${name}@legarec.fr`])).toEqual([{ password_cipher: null }]);
  });
});

describe('the key of the passwords of the mailboxes', () => {
  const keys = async () => {
    const database = new Database(test.database.url('jobs'));
    try {
      return await database.run({ kind: 'worker', job: 'test' }, (tx) => keysIn(tx, new Vault(test.config), 'MAILBOX_SECRETS_KEY'));
    } finally {
      await database.close();
    }
  };
  const cipherOf = async (id: string) =>
    (await rows<{ password_cipher: Buffer }>('SELECT password_cipher FROM mailboxes WHERE id = $1', [id]))[0]!.password_cipher;

  it('is renewed from Secrets, and the passwords are encrypted again under the new one', async () => {
    const name = local();
    const { password } = issuedPassword.parse((await create('director', { local: name })).body);
    await worker.run();
    const box = await boxOf(`${name}@legarec.fr`);
    const before = await cipherOf(box.id);
    const [secret] = await rows<{ id: string }>("SELECT id FROM vault_secrets WHERE name = 'MAILBOX_SECRETS_KEY'");
    expect(
      (await test.call('POST', `/staff/secrets/${secret!.id}/rotate`, { as: 'manager', body: {}, headers: { 'idempotency-key': randomUUID() } })).status,
    ).toBe(403);
    expect(
      (await test.call('POST', `/staff/secrets/${secret!.id}/rotate`, { as: 'developer', body: {}, headers: { 'idempotency-key': randomUUID() } })).status,
    ).toBe(204);
    const [current, previous] = await keys();
    // Still opened with the former key, until the worker has encrypted it again.
    expect(new Keyring(previous!).decrypt(await cipherOf(box.id), passwordBinding(box.id)).toString()).toBe(password);
    await worker.run();
    const after = await cipherOf(box.id);
    expect(after).not.toEqual(before);
    expect(new Keyring(current!).isOutdated(after)).toBe(false);
    expect(new Keyring(current!).decrypt(after, passwordBinding(box.id)).toString()).toBe(password);
    expect((await boxOf(box.address)).connection).toBe('OK');
    expect(await rows("SELECT failure FROM outbox WHERE name = 'reseal-mailbox-passwords' AND done_at IS NULL")).toEqual([]);
    expect(JSON.stringify(await rows('SELECT * FROM audit_log')) + test.logs.join('')).not.toContain(password);
  });

  it('leaves a password no key opens as it is, and says so', async () => {
    const name = local();
    await create('director', { local: name });
    await worker.run();
    const box = await boxOf(`${name}@legarec.fr`);
    // Encrypted under a key the vault never had: none opens it.
    const stray = new Uint8Array(new Keyring(randomBytes(32)).encrypt(Buffer.from('perdu'), passwordBinding(box.id)));
    await rows('UPDATE mailboxes SET password_cipher = $2 WHERE id = $1', [box.id, Buffer.from(stray)]);
    const counts = await resealMailboxPasswords(worker.asWorker, new Vault(test.config));
    expect(counts.unreadable).toBeGreaterThanOrEqual(1);
    expect(Buffer.from(await cipherOf(box.id))).toEqual(Buffer.from(stray));
    await rows('UPDATE mailboxes SET password_cipher = NULL, password_changed_at = NULL WHERE id = $1', [box.id]);
  });
});

describe('OVH', () => {
  const keys = { appKey: 'cle-app', appSecret: 'secret-app', consumerKey: 'cle-client' };
  const recorded: { url: string; method: string; headers: Record<string, string>; body?: string }[] = [];
  const answering =
    (status = 200, json: unknown = null): JsonClient =>
    (url, init) => {
      recorded.push({ url, method: init.method, headers: init.headers, ...(init.body ? { body: init.body } : {}) });
      return Promise.resolve({ status, json: () => Promise.resolve(json) });
    };

  it('signs each call as OVH asks', async () => {
    recorded.length = 0;
    const client = new OvhMailClient(answering(), keys, () => 1_800_000_000_000);
    await client.createAccount('cl', 'Mot2Passe', 5000);
    const [sent] = recorded;
    expect(sent!.url).toBe(`${OVH_ENDPOINT}/email/domain/legarec.fr/account`);
    expect(JSON.parse(sent!.body!)).toEqual({ accountName: 'cl', password: 'Mot2Passe', size: 5_000_000_000 });
    expect(sent!.headers).toMatchObject({ 'X-Ovh-Application': 'cle-app', 'X-Ovh-Consumer': 'cle-client', 'X-Ovh-Timestamp': '1800000000' });
    expect(sent!.headers['X-Ovh-Signature']).toBe(ovhSignature(keys, 'POST', sent!.url, sent!.body!, 1_800_000_000));
    // SHA-1 of « secret-app+cle-client+GET+<address>++1 », computed apart.
    expect(ovhSignature(keys, 'GET', `${OVH_ENDPOINT}/email/domain/legarec.fr/account`, '', 1)).toBe('$1$a597e7cb48a5ef2d26ed0a53f2d43f49c21b32af');
  });

  it('reaches nothing but the mailboxes of legarec.fr', async () => {
    recorded.length = 0;
    const client = new OvhMailClient(answering(200, ['42']), keys);
    for (const name of ['../../me', 'a/b', 'ABC', '']) await expect(client.changePassword(name, 'x')).rejects.toThrow(OvhRefused);
    await expect(client.changeRedirection('../../../me', 'x@exemple.test')).rejects.toThrow(OvhRefused);
    expect(await client.addRedirection('cl@legarec.fr', 'suivi+test@exemple.test')).toBe('42');
    expect(recorded.every((item) => item.url.startsWith(`${OVH_ENDPOINT}/email/domain/legarec.fr/`))).toBe(true);
  });

  it('lists the mailboxes of legarec.fr, their size and the space used, and skips a name unlike ours', async () => {
    recorded.length = 0;
    const client: JsonClient = (url, init) => {
      recorded.push({ url, method: init.method, headers: init.headers });
      const path = url.slice(`${OVH_ENDPOINT}/email/domain/legarec.fr`.length);
      const json =
        path === '/account'
          ? ['cl', '../me', 'Bad', 'vide']
          : path.endsWith('/usage')
            ? { quota: 1_234_567_890 }
            : path === '/account/vide'
              ? { size: 0 }
              : { size: 5_000_000_000 };
      return Promise.resolve({ status: 200, json: () => Promise.resolve(json) });
    };
    expect(await new OvhMailClient(client, keys).listAccounts()).toEqual([{ local: 'cl', sizeMb: 5000, usedMb: 1235 }]);
    expect(recorded.map((item) => `${item.method} ${item.url}`)).toEqual(
      ['/account', '/account/cl', '/account/cl/usage', '/account/vide', '/account/vide/usage'].map(
        (path) => `GET ${OVH_ENDPOINT}/email/domain/legarec.fr${path}`,
      ),
    );
  });

  it('says a refusal by a code of ours, never by what OVH answered', async () => {
    const client = new OvhMailClient(answering(403, { message: 'This call has not been granted' }), keys);
    await expect(client.changePassword('cl', 'x')).rejects.toMatchObject({ code: 'OVH_REFUSED', status: 403 });
    const down = new OvhMailClient(() => Promise.reject(new Error('ECONNREFUSED')), keys);
    await expect(down.changePassword('cl', 'x')).rejects.toMatchObject({ code: 'OVH_UNREACHABLE' });
    // Already gone: done.
    await expect(new OvhMailClient(answering(404), keys).removeRedirection('42')).resolves.toBeUndefined();
  });

  it('marks what OVH refused, and leaves the rest as it was', async () => {
    const refusing = startMailWorker(test, { ovh: answering(403) });
    await rows("INSERT INTO vault_secrets (name, value_cipher) VALUES ('OVH_API_APP_KEY', $1), ('OVH_API_APP_SECRET', $2), ('OVH_API_CONSUMER_KEY', $3)", [
      ...['OVH_API_APP_KEY', 'OVH_API_APP_SECRET', 'OVH_API_CONSUMER_KEY'].map(() => Buffer.from([0])),
    ]);
    // The cipher above opens nothing: the keys are sealed for their line.
    const sealed = await rows<{ id: string; name: string }>("SELECT id, name::text FROM vault_secrets WHERE name::text LIKE 'OVH_API_%'");
    const vault = new Vault(test.config);
    for (const { id, name } of sealed) await rows('UPDATE vault_secrets SET value_cipher = $2 WHERE id = $1', [id, vault.seal(id, `valeur-${name}`)]);
    try {
      const name = local();
      await create('director', { local: name });
      await refusing.run();
      // Why, as the screen says it: the key lacks the rights, or the offer is full.
      expect(await boxOf(`${name}@legarec.fr`)).toMatchObject({ connection: 'ERROR', problem: 'RIGHTS' });
      expect(await rows("SELECT failure FROM outbox WHERE name = 'mailbox-create' ORDER BY created_at DESC LIMIT 1")).toEqual([{ failure: 'OVH_REFUSED' }]);
    } finally {
      await refusing.stop();
      await rows("DELETE FROM vault_secrets WHERE name::text LIKE 'OVH_API_%'");
    }
  });
});

describe('a password drawn for a mailbox', () => {
  it('mixes letters and digits, and is never the same', () => {
    const drawn = Array.from({ length: 200 }, drawMailboxPassword);
    expect(new Set(drawn).size).toBe(200);
    for (const value of drawn) expect(value).toMatch(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z\d]{20}$/u);
  });
});
