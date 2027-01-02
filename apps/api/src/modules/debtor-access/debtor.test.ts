import { debtorCase, debtorSession, portalCase, portalDocuments } from '@legarec/contracts';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { Database } from '../../platform/database/database';
import { AuthKeys } from '../auth/keys';
import { startMailWorker } from '../../../test/worker';

let test: TestApp;
/** The same database, for the team: its callers named by the header of the tests. */
let staff: TestApp;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
/** Each test from a network of its own: the limit by network is tested on its own. */
let network = '';
const access = (value: string, code: string, kind: 'SIREN' | 'REFERENCE' = 'SIREN', remember = false) =>
  test.call('POST', '/debtor/access', { body: { identifier: { kind, value }, code, remember }, headers: { 'x-forwarded-for': network } });
const cookieOf = (answer: { headers: Headers }) => /__Host-debtor=([^;]+)/u.exec(answer.headers.get('set-cookie') ?? '')?.[1];
const asDebtor = (cookie: string, path: string) =>
  test.call('GET', `/debtor${path}`, { headers: { cookie: `__Host-debtor=${cookie}`, 'x-forwarded-for': network } });
let reference = 95_000;
const siren = (): string => {
  for (;;) {
    reference += 1;
    const digits = String(700_000_000 + reference);
    const sum = [...digits].reverse().reduce((total, char, index) => {
      const value = Number(char) * (index % 2 === 1 ? 2 : 1);
      return total + (value > 9 ? value - 9 : value);
    }, 0);
    if (sum % 10 === 0) return digits;
  }
};
/** A company with a case announced, held by the manager; its code drawn as a colleague shows it. */
const debtorWithCode = async (kind: 'COMPANY' | 'INDIVIDUAL' = 'COMPANY', announced = true, creditorId?: string) => {
  const number = kind === 'COMPANY' ? siren() : null;
  const [creditor] = creditorId ? [{ id: creditorId }] : await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Matériaux Delta') RETURNING id");
  const [debtor] = await rows<{ id: string }>('INSERT INTO debtors (kind, name, siren) VALUES ($1, $2, $3) RETURNING id', [
    kind,
    `Débiteur ${reference}`,
    number,
  ]);
  reference += 1;
  const ref = `LGR-2026-${String(reference).padStart(5, '0')}`;
  const [made] = await rows<{ id: string }>(
    'INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, first_letter_reference, first_letter_on) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [ref, creditor!.id, debtor!.id, test.s.officerA, announced ? 'LR-2026-0001' : null, announced ? '2026-11-02' : null],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', '2026-09-01', '2026-10-01', 120000, 120000)",
    [made!.id, creditor!.id],
  );
  const shown = await staff.call('GET', `/staff/cases/${made!.id}/access-code`, { as: 'officerA' });
  const { code, version } = shown.body as { code: string; version: number };
  return { caseId: made!.id, siren: number, reference: ref, code, version, debtorId: debtor!.id };
};
const wrong = (code: string) => (code === 'ABCD' ? 'ABCE' : 'ABCD');

beforeAll(async () => {
  test = await startApp([], { sessions: true });
  // The same keys: what one seals, the other opens.
  staff = await startApp([], { next: test, env: { VAULT_MASTER_KEY: test.config.VAULT_MASTER_KEY, SESSION_SIGNING_KEY: test.config.SESSION_SIGNING_KEY } });
});
afterAll(async () => {
  await staff.stop();
  await test.stop();
});

describe('the access of a debtor', () => {
  it('opens with the right code, and shows their cases only', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const { siren: value, code, caseId } = await debtorWithCode();
    const answer = await access(value!, code.toLowerCase());
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const session = debtorSession.parse(answer.body);
    expect(session.cases).toHaveLength(1);
    expect(session.cases[0]).toMatchObject({ id: caseId, creditor: 'Matériaux Delta', balance: expect.any(Number) as number });
    const cookie = cookieOf(answer)!;
    expect(answer.headers.get('set-cookie')).not.toMatch(/Max-Age/u);
    expect(debtorSession.parse((await asDebtor(cookie, '/session')).body).cases[0]?.id).toBe(caseId);
    const detail = debtorCase.parse((await asDebtor(cookie, `/cases/${caseId}`)).body);
    expect(detail).toMatchObject({ principal: 120_000, invoices: [{ number: 'F-1', amount: 120_000 }], plan: null });
    // Someone else's case does not exist.
    expect((await asDebtor(cookie, `/cases/${test.s.cases.ofA}`)).status).toBe(404);
    // Closed: the cookie opens nothing more.
    await test.call('POST', '/debtor/logout', { headers: { cookie: `__Host-debtor=${cookie}`, origin: 'http://localhost:5175' } });
    expect((await asDebtor(cookie, '/session')).status).toBe(401);
  });

  it('notes « Espace consulté le … » in the history, once a day, for the team only (question 349)', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const { siren: value, code, caseId } = await debtorWithCode();
    const visits = () =>
      rows<{ title: string; detail: string; visible_to_creditor: boolean; actor_kind: string }>(
        "SELECT title, detail, visible_to_creditor, actor_kind::text FROM case_events WHERE case_id = $1 AND kind = 'DEBTOR_SPACE_VISIT'",
        [caseId],
      );
    // A wrong code notes nothing.
    expect((await access(value!, wrong(code))).status).toBe(401);
    expect(await visits()).toEqual([]);
    // A visit of another day does not count for today.
    await rows(
      "INSERT INTO case_events (case_id, creditor_id, kind, title, tone, actor_kind, actor_label, occurred_at) SELECT id, creditor_id, 'DEBTOR_SPACE_VISIT', 'Espace consulté avant-hier', 'info', 'DEBTOR', 'débiteur', now() - interval '2 days' FROM cases WHERE id = $1",
      [caseId],
    );
    expect((await access(value!, code)).status).toBe(200);
    expect((await access(value!, code)).status).toBe(200);
    const noted = (await visits()).filter((event) => event.title !== 'Espace consulté avant-hier');
    expect(noted).toHaveLength(1);
    expect(noted[0]).toMatchObject({ visible_to_creditor: false, actor_kind: 'DEBTOR' });
    expect(noted[0]!.title).toMatch(/^Espace consulté le \d{2}\/\d{2}\/\d{4} à \d{2}:\d{2}$/u);
  });

  it('answers the same to an unknown identifier and to a wrong code', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const { siren: value, code } = await debtorWithCode();
    const unknown = await access(siren(), 'ABCD');
    const mistaken = await access(value!, wrong(code));
    expect([unknown.status, unknown.body]).toEqual([401, { code: 'INVALID', attemptsLeft: 4 }]);
    expect([mistaken.status, mistaken.body]).toEqual([401, { code: 'INVALID', attemptsLeft: 4 }]);
  });

  it('never opens a case not announced yet, nor a company by the reference of its case', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const silent = await debtorWithCode('COMPANY', false);
    expect((await access(silent.siren!, silent.code)).status).toBe(401);
    const company = await debtorWithCode();
    expect((await access(company.reference, company.code, 'REFERENCE')).status).toBe(401);
    const person = await debtorWithCode('INDIVIDUAL');
    expect((await access(person.reference, person.code, 'REFERENCE')).status).toBe(200);
  });

  it('five wrong codes lock it 15 minutes, ten block it, the right one too, until a colleague renews the code', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const { siren: value, code, caseId, version, debtorId } = await debtorWithCode();
    const opened = cookieOf(await access(value!, code))!;
    for (let attempt = 1; attempt <= 4; attempt += 1) expect((await access(value!, wrong(code))).body).toEqual({ code: 'INVALID', attemptsLeft: 5 - attempt });
    expect(await access(value!, wrong(code))).toMatchObject({ status: 423, body: { code: 'LOCKED', minutes: 15 } });
    expect(await access(value!, code)).toMatchObject({ status: 423, body: { code: 'LOCKED' } });
    // Fifteen minutes later.
    await rows("UPDATE lockouts SET locked_until = now() - interval '1 second' WHERE debtor_id = $1", [debtorId]);
    for (let attempt = 6; attempt <= 9; attempt += 1) expect((await access(value!, wrong(code))).body).toEqual({ code: 'INVALID', attemptsLeft: 10 - attempt });
    expect(await access(value!, wrong(code))).toMatchObject({ status: 423, body: { code: 'BLOCKED' } });
    expect(await access(value!, code)).toMatchObject({ status: 423, body: { code: 'BLOCKED' } });
    // Told to the officer, in the history of the case.
    expect(
      await rows("SELECT kind FROM notifications WHERE user_id = $1 AND kind = 'DEBTOR_BLOCKED' AND case_id = $2", [test.s.officerA, caseId]),
    ).toHaveLength(1);
    expect(await rows("SELECT kind FROM case_events WHERE case_id = $1 AND kind = 'DEBTOR_ACCESS_BLOCKED'", [caseId])).toHaveLength(1);
    const renewed = await staff.call('POST', `/staff/cases/${caseId}/access-code/regenerate`, {
      as: 'officerA',
      body: { version },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(renewed.status).toBe(204);
    // The old session is closed, the old code opens nothing, the new one does.
    expect((await asDebtor(opened, '/session')).status).toBe(401);
    expect((await access(value!, code)).status).toBe(401);
    const { code: next } = (await staff.call('GET', `/staff/cases/${caseId}/access-code`, { as: 'officerA' })).body as { code: string };
    expect((await access(value!, next)).status).toBe(200);
  });

  it('keeps the cookie 30 days when asked, never more than the session', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const { siren: value, code } = await debtorWithCode();
    const answer = await access(value!, code, 'SIREN', true);
    expect(answer.headers.get('set-cookie')).toMatch(/Max-Age=2592000/u);
    expect(await rows("SELECT persistent, expires_at < now() + interval '13 hours' AS short FROM debtor_sessions ORDER BY created_at DESC LIMIT 1")).toEqual([
      { persistent: true, short: true },
    ]);
  });

  it('refuses beyond twenty tries an hour from one network', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    for (let attempt = 0; attempt < 20; attempt += 1) await access(siren(), 'ABCD');
    expect(await access(siren(), 'ABCD')).toMatchObject({ status: 429, body: { code: 'TOO_MANY' } });
  });

  it('a session idle for 30 minutes opens nothing more', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const { siren: value, code } = await debtorWithCode();
    const cookie = cookieOf(await access(value!, code))!;
    await rows("UPDATE debtor_sessions SET last_seen_at = now() - interval '31 minutes'");
    expect((await asDebtor(cookie, '/session')).status).toBe(401);
  });
});

describe('the messages of the space of the debtor', () => {
  const post = (cookie: string, path: string, body?: unknown, file?: Uint8Array) =>
    test.call('POST', `/debtor${path}`, {
      body,
      file,
      headers: { cookie: `__Host-debtor=${cookie}`, 'x-forwarded-for': network, ...(file ? { 'content-type': 'application/pdf' } : {}) },
    });
  const signedIn = async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const found = await debtorWithCode();
    return { ...found, cookie: cookieOf(await access(found.siren!, found.code))! };
  };
  const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

  it('never keeps the access code of the debtor, however it is written', async () => {
    const { cookie, caseId, code } = await signedIn();
    const spaced = [...code].join(' ').toLowerCase();
    expect(
      (await post(cookie, `/cases/${caseId}/messages`, { text: `Mon code est ${code}, ou ${spaced}. Merci.`, attachmentKind: 'OTHER', attachments: [] }))
        .status,
    ).toBe(204);
    const [kept] = await rows<{ text: string }>('SELECT text FROM portal_messages WHERE case_id = $1', [caseId]);
    expect(kept!.text).toBe('Mon code est ••••, ou ••••. Merci.');
    expect(kept!.text.toUpperCase()).not.toContain(code);
  });

  it('a dispute puts the case in dispute, and the team answers; the debtor sees what is unread', async () => {
    const { cookie, caseId } = await signedIn();
    const dispute = await post(cookie, `/cases/${caseId}/requests`, {
      kind: 'DISPUTE',
      reason: 'Le montant est erroné',
      text: 'La facture F-1 a été annulée.',
      attachments: [],
    });
    expect(dispute.status).toBe(204);
    expect(await rows('SELECT status FROM cases WHERE id = $1', [caseId])).toEqual([{ status: 'DISPUTE' }]);
    const answer = await staff.call('POST', `/staff/cases/${caseId}/portal-messages`, {
      as: 'officerA',
      body: { text: 'Nous vérifions auprès du créancier.' },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(answer.status).toBe(204);
    expect(debtorCase.parse((await asDebtor(cookie, `/cases/${caseId}`)).body)).toMatchObject({ unread: 1, lastMessage: { who: 'Legarec' } });
    expect((await post(cookie, `/cases/${caseId}/messages/read`)).status).toBe(204);
    expect(debtorCase.parse((await asDebtor(cookie, `/cases/${caseId}`)).body).unread).toBe(0);
    const seen = (await staff.call('GET', `/staff/cases/${caseId}`, { as: 'officerA' })).body as { exchanges: { channel: string }[] };
    expect(seen.exchanges.map((item) => item.channel)).toEqual(['PORTAL_OUT', 'PORTAL_IN']);
  });

  it('a file of the debtor waits unseen by the team, then goes with their message, for that case only', async () => {
    const { cookie, caseId } = await signedIn();
    const sent = await post(cookie, '/attachments', undefined, PDF);
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const { id } = sent.body as { id: string };
    expect(
      ((await staff.call('POST', '/staff/documents/search?size=100', { as: 'manager', body: { query: '' } })).body as { items: { id: string }[] }).items.some(
        (item) => item.id === id,
      ),
    ).toBe(false);
    // Someone else cannot take it.
    const other = await signedIn();
    expect(
      (await post(other.cookie, `/cases/${other.caseId}/messages`, { text: 'Pièce', attachmentKind: 'OTHER', attachments: [{ id, name: 'x.pdf' }] })).status,
    ).toBe(409);
    expect(
      (
        await post(cookie, `/cases/${caseId}/messages`, {
          text: 'Voici le justificatif.',
          attachmentKind: 'TRANSFER_PROOF',
          attachments: [{ id, name: 'x.pdf' }],
        })
      ).status,
    ).toBe(204);
    expect(await rows('SELECT case_id, source FROM documents WHERE id = $1', [id])).toEqual([{ case_id: caseId, source: 'DEBTOR' }]);
    const listed = (await asDebtor(cookie, `/cases/${caseId}/messages`)).body as { items: { attachments: { id: string }[] }[] };
    expect(listed.items[0]?.attachments.map((item) => item.id)).toEqual([id]);
    expect((await post(cookie, '/attachments', undefined, new TextEncoder().encode('MZ programme'))).status).toBe(415);
  });
});

describe('what the review of the access found', () => {
  it('a right tenth try opens, and leaves nothing blocked', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const { siren: value, code, debtorId } = await debtorWithCode();
    for (let attempt = 1; attempt <= 4; attempt += 1) await access(value!, wrong(code));
    await access(value!, wrong(code));
    await rows("UPDATE lockouts SET locked_until = now() - interval '1 second' WHERE debtor_id = $1", [debtorId]);
    for (let attempt = 6; attempt <= 9; attempt += 1) await access(value!, wrong(code));
    expect((await access(value!, code)).status).toBe(200);
    expect(await rows('SELECT 1 FROM lockouts WHERE debtor_id = $1', [debtorId])).toEqual([]);
    expect(await rows("SELECT 1 FROM audit_log WHERE action = 'DEBTOR_SIGNED_IN'")).not.toHaveLength(0);
  });

  it('failures spread over days still block at ten', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const { siren: value, code, debtorId } = await debtorWithCode();
    for (let attempt = 1; attempt <= 5; attempt += 1) await access(value!, wrong(code));
    await rows("UPDATE lockouts SET locked_until = NULL, last_failure_at = now() - interval '3 days' WHERE debtor_id = $1", [debtorId]);
    expect((await access(value!, wrong(code))).body).toEqual({ code: 'INVALID', attemptsLeft: 4 });
  });

  it('a block made before the first letter is lifted by a new code, and told to the manager when nobody holds the case', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const found = await debtorWithCode('COMPANY', false);
    await rows('UPDATE cases SET officer_id = NULL WHERE id = $1', [found.caseId]);
    for (let attempt = 1; attempt <= 5; attempt += 1) await access(found.siren!, wrong(found.code));
    await rows("UPDATE lockouts SET locked_until = now() - interval '1 second' WHERE debtor_id = $1", [found.debtorId]);
    for (let attempt = 6; attempt <= 10; attempt += 1) await access(found.siren!, wrong(found.code));
    expect(await rows("SELECT user_id FROM notifications WHERE kind = 'DEBTOR_BLOCKED' AND case_id = $1", [found.caseId])).toEqual([
      { user_id: test.s.manager },
    ]);
    await rows("UPDATE cases SET first_letter_reference = 'LR-2026-0002', first_letter_on = '2026-11-03', officer_id = $2 WHERE id = $1", [
      found.caseId,
      test.s.officerA,
    ]);
    expect((await access(found.siren!, found.code)).body).toEqual({ code: 'BLOCKED' });
    const renewed = await staff.call('POST', `/staff/cases/${found.caseId}/access-code/regenerate`, {
      as: 'officerA',
      body: { version: found.version },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(renewed.status).toBe(204);
    const { code: next } = (await staff.call('GET', `/staff/cases/${found.caseId}/access-code`, { as: 'officerA' })).body as { code: string };
    expect((await access(found.siren!, next)).status).toBe(200);
  });
});

describe('the counter of a debtor, whatever the identifier', () => {
  /** One more case of the same individual, announced, held by the same officer: one more reference. */
  const anotherCase = async (debtorId: string) => {
    reference += 1;
    const ref = `LGR-2026-${String(reference).padStart(5, '0')}`;
    const [creditor] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Matériaux Delta') RETURNING id");
    const [made] = await rows<{ id: string }>(
      "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, first_letter_reference, first_letter_on) VALUES ($1, $2, $3, $4, 'LR-2026-0001', '2026-11-02') RETURNING id",
      [ref, creditor!.id, debtorId, test.s.officerA],
    );
    return { caseId: made!.id, reference: ref };
  };

  it('ten failures in all on the references of one individual block them, with the answer of the reference typed', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const person = await debtorWithCode('INDIVIDUAL');
    const second = await anotherCase(person.debtorId);
    const third = await anotherCase(person.debtorId);
    const fourth = await anotherCase(person.debtorId);
    const tryAs = (ref: string, code = wrong(person.code)) => access(ref, code, 'REFERENCE');
    for (let attempt = 1; attempt <= 4; attempt += 1) expect((await tryAs(person.reference)).body).toEqual({ code: 'INVALID', attemptsLeft: 5 - attempt });
    for (let attempt = 1; attempt <= 4; attempt += 1) expect((await tryAs(second.reference)).body).toEqual({ code: 'INVALID', attemptsLeft: 5 - attempt });
    expect((await tryAs(third.reference)).body).toEqual({ code: 'INVALID', attemptsLeft: 4 });
    expect(await rows("SELECT 1 FROM notifications WHERE kind = 'DEBTOR_BLOCKED' AND case_id = $1", [person.caseId])).toEqual([]);
    // The tenth failure of the debtor: blocked, told once for each of their cases.
    expect((await tryAs(third.reference)).body).toEqual({ code: 'INVALID', attemptsLeft: 3 });
    for (const caseId of [person.caseId, second.caseId, third.caseId, fourth.caseId])
      expect(await rows("SELECT 1 FROM notifications WHERE kind = 'DEBTOR_BLOCKED' AND case_id = $1", [caseId])).toHaveLength(1);
    // The right code opens nothing more, by any of the references; a reference never tried answers as an unknown one.
    expect((await tryAs(third.reference, person.code)).body).toEqual({ code: 'INVALID', attemptsLeft: 2 });
    expect((await tryAs(fourth.reference, person.code)).body).toEqual({ code: 'INVALID', attemptsLeft: 4 });
    expect((await access('LGR-2026-99999', person.code, 'REFERENCE')).body).toEqual({ code: 'INVALID', attemptsLeft: 4 });
    // Told once, however many failures follow.
    await tryAs(fourth.reference);
    expect(await rows("SELECT 1 FROM notifications WHERE kind = 'DEBTOR_BLOCKED' AND case_id = $1", [person.caseId])).toHaveLength(1);
    expect(await rows("SELECT 1 FROM case_events WHERE kind = 'DEBTOR_ACCESS_BLOCKED' AND case_id = $1", [person.caseId])).toHaveLength(1);
    // Said in the notifications of the officer, with the case.
    const told = (await staff.call('GET', '/staff/notifications', { as: 'officerA' })).body as { text: string; href: string }[];
    expect(told.find((item) => item.href === `/debiteurs/${person.caseId}`)?.text).toMatch(/bloqué après dix codes faux/u);
    // A new code lifts it all.
    const renewed = await staff.call('POST', `/staff/cases/${person.caseId}/access-code/regenerate`, {
      as: 'officerA',
      body: { version: person.version },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(renewed.status).toBe(204);
    const { code: next } = (await staff.call('GET', `/staff/cases/${person.caseId}/access-code`, { as: 'officerA' })).body as { code: string };
    expect((await tryAs(second.reference, next)).status).toBe(200);
    expect(await rows('SELECT 1 FROM lockouts WHERE debtor_id = $1', [person.debtorId])).toEqual([]);
  });

  it('a right try forgets the failures of its identifier only', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const person = await debtorWithCode('INDIVIDUAL');
    const second = await anotherCase(person.debtorId);
    const third = await anotherCase(person.debtorId);
    for (let attempt = 1; attempt <= 4; attempt += 1) await access(person.reference, wrong(person.code), 'REFERENCE');
    expect((await access(person.reference, person.code, 'REFERENCE')).status).toBe(200);
    // Nine on the second reference (its own pause of 15 minutes over), then the debtor signs in by the first.
    for (let attempt = 1; attempt <= 5; attempt += 1) await access(second.reference, wrong(person.code), 'REFERENCE');
    await rows("UPDATE lockouts SET locked_until = now() - interval '1 second' WHERE debtor_id = $1", [person.debtorId]);
    for (let attempt = 6; attempt <= 9; attempt += 1) await access(second.reference, wrong(person.code), 'REFERENCE');
    expect((await access(person.reference, person.code, 'REFERENCE')).status).toBe(200);
    // The nine still count: one more, on a third reference, blocks.
    expect((await access(third.reference, wrong(person.code), 'REFERENCE')).body).toEqual({ code: 'INVALID', attemptsLeft: 4 });
    expect(await rows("SELECT 1 FROM notifications WHERE kind = 'DEBTOR_BLOCKED' AND case_id = $1", [person.caseId])).toHaveLength(1);
    expect((await access(person.reference, person.code, 'REFERENCE')).status).toBe(401);
  });
});

describe('beyond 200 failures an hour in all', () => {
  /** An application of its own, with its own keys for the limits: what the other tests count is not counted here. */
  let watched: TestApp;
  beforeAll(async () => {
    watched = await startApp([], { sessions: true, next: test, env: { VAULT_MASTER_KEY: test.config.VAULT_MASTER_KEY } });
  });
  afterAll(async () => {
    vi.useRealTimers();
    await watched.stop().catch(() => undefined);
  });
  const tryFrom = (from: string, value: string, code: string) =>
    watched.call('POST', '/debtor/access', { body: { identifier: { kind: 'SIREN', value }, code, remember: false }, headers: { 'x-forwarded-for': from } });
  const alerts = async () =>
    (await rows<{ user_id: string }>("SELECT user_id FROM notifications WHERE kind = 'DEBTOR_ACCESS_ALERT' ORDER BY 1")).map((row) => row.user_id);

  it('tells the Director and the Developer once, and suspends 15 minutes the networks of three failures only', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const prefix = `10.${randomBytes(2).join('.')}`;
    const networks = Array.from({ length: 13 }, (_, index) => `${prefix}.${index + 1}`);
    const { siren: known, code } = await debtorWithCode();
    // 200 failures from ten networks, twenty each, on known (fewer than five) and unknown identifiers alike.
    for (const [index, from] of networks.slice(0, 10).entries())
      for (let attempt = 0; attempt < 20; attempt += 1)
        expect((await tryFrom(from, attempt === 0 && index < 4 ? known! : siren(), wrong(code))).status).toBe(401);
    expect(await alerts()).toEqual([]);
    // The 201st: counted and answered as any other, then told.
    expect(await tryFrom(networks[10]!, siren(), 'ABCD')).toMatchObject({ status: 401, body: { code: 'INVALID', attemptsLeft: 4 } });
    expect(await alerts()).toEqual([test.s.director, test.s.developer].sort());
    expect(await rows("SELECT 1 FROM audit_log WHERE action = 'DEBTOR_ACCESS_ALERT'")).toHaveLength(1);
    const told = (await staff.call('GET', '/staff/notifications', { as: 'director' })).body as { text: string }[];
    expect(told.some((item) => /plus de 200 codes faux/u.test(item.text))).toBe(true);
    // The networks of three failures or more in the hour are suspended, even with the right code; not the one of a
    // single failure, nor another one.
    for (const from of [networks[0]!, networks[9]!]) expect(await tryFrom(from, known!, code)).toMatchObject({ status: 429, body: { code: 'TOO_MANY' } });
    expect((await tryFrom(networks[10]!, known!, code)).status).toBe(200);
    expect((await tryFrom(networks[11]!, known!, code)).status).toBe(200);
    // During the episode, a network is suspended at its third failure, and nobody is told again.
    for (let attempt = 0; attempt < 3; attempt += 1) expect((await tryFrom(networks[12]!, siren(), 'ABCD')).status).toBe(401);
    expect((await tryFrom(networks[12]!, known!, code)).status).toBe(429);
    expect(await alerts()).toHaveLength(2);
    // Fifteen minutes later, lifted (the networks that used their twenty tries of the hour wait for them as before).
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1_000);
    expect((await tryFrom(networks[0]!, known!, code)).status).toBe(429);
    expect((await tryFrom(networks[12]!, known!, code)).status).toBe(200);
    // Without Valkey, nobody signs in.
    watched.valkey.disconnect();
    expect(await tryFrom(networks[11]!, known!, code)).toMatchObject({ status: 503, body: { code: 'UNAVAILABLE' } });
  });
});

describe('the space before any code', () => {
  it('a link fills the identifier in, until it expires or its case closes', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const { caseId, debtorId, siren: value } = await debtorWithCode();
    const token = randomBytes(8).toString('base64url');
    const [{ creditor_id: creditorId }] = (await rows<{ creditor_id: string }>('SELECT creditor_id FROM cases WHERE id = $1', [caseId])) as [
      { creditor_id: string },
    ];
    await rows(
      "INSERT INTO debtor_links (debtor_id, case_id, creditor_id, token_hash, channel, expires_at) VALUES ($1, $2, $3, $4, 'LETTER', now() + interval '30 days')",
      [debtorId, caseId, creditorId, test.app.get(AuthKeys).debtorLink(token)],
    );
    const found = await test.call('GET', `/debtor/links/${token}`, { headers: { 'x-forwarded-for': network } });
    expect(found).toMatchObject({ status: 200, body: { identifier: { kind: 'SIREN', value: value!.replace(/(\d{3})(\d{3})(\d{3})/u, '$1 $2 $3') } } });
    await rows('UPDATE debtor_links SET expires_at = now() WHERE case_id = $1', [caseId]);
    expect((await test.call('GET', `/debtor/links/${token}`, { headers: { 'x-forwarded-for': network } })).body).toEqual({ code: 'UNKNOWN_LINK' });
  });

  it('the code by text message leaves only for a mobile a colleague confirmed, with the same answer', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const { caseId, siren: value } = await debtorWithCode();
    const ask = () => test.call('POST', '/debtor/code-by-sms', { body: { kind: 'SIREN', value }, headers: { 'x-forwarded-for': network } });
    expect(await ask()).toMatchObject({ status: 200, body: { requested: true } });
    expect(await rows("SELECT 1 FROM outbox WHERE name = 'access-code-sms'")).toEqual([]);
    const [{ creditor_id: creditorId }] = (await rows<{ creditor_id: string }>('SELECT creditor_id FROM cases WHERE id = $1', [caseId])) as [
      { creditor_id: string },
    ];
    await rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status) VALUES ($1, $2, 'PHONE', 'Mobile', '06 12 34 56 78', '0612345678', 'CALL', 'VERIFIED')",
      [caseId, creditorId],
    );
    expect((await ask()).status).toBe(200);
    expect(await rows("SELECT payload FROM outbox WHERE name = 'access-code-sms'")).toHaveLength(1);
    // Three an hour for one identifier.
    expect((await ask()).status).toBe(200);
    expect(await ask()).toMatchObject({ status: 429, body: { code: 'TOO_MANY' } });
  });

  it('says how to pay, and takes a message without a code that only the manager reads', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    expect(((await test.call('GET', '/debtor/limited/payment', { headers: { 'x-forwarded-for': network } })).body as { iban: string }).iban).toBe(
      '[IBAN DU COMPTE DÉDIÉ]',
    );
    const sent = await test.call('POST', '/debtor/limited/messages', {
      body: { name: 'Jean Martin', email: 'jm@exemple.test', reference: 'LGR-2026-00001', text: 'Je ne retrouve pas mon code.', attachments: [] },
      headers: { 'x-forwarded-for': network, origin: 'http://localhost:5175' },
    });
    expect(sent.status).toBe(204);
    const read = (as: string) =>
      staff.app.get(Database).run(
        {
          kind: 'staff',
          userId: as === 'manager' ? test.s.manager : test.s.officerA,
          role: as === 'manager' ? 'COLLECTION_MANAGER' : 'CLAIMS_OFFICER',
          delegations: [],
        },
        (tx) => tx.limitedMessage.count(),
      );
    expect(await read('manager')).toBe(1);
    expect(await read('officerA')).toBe(0);
  });
});

describe('the plan proposed to the debtor (question 76)', () => {
  const headers = (cookie: string) => ({ cookie: `__Host-debtor=${cookie}`, 'x-forwarded-for': network });
  const accept = (cookie: string, caseId: string, body: unknown) =>
    test.call('POST', `/debtor/cases/${caseId}/plan/acceptance`, { body, headers: { ...headers(cookie), 'idempotency-key': randomUUID() } });
  /** The values of the firm the PDF and the e-mails print, out of their brackets. */
  const fillFirm = async () => {
    for (const [key, value] of [
      ['firm.cabinet.siren', '732829007'],
      ['firm.cabinet.address', '10 rue de la Paix, 75002 Paris'],
      ['firm.cabinet.holder', 'Legarec'],
      ['firm.cabinet.iban', 'FR76 3000 6000 0112 3456 7890 189'],
      ['firm.cabinet.bic', 'AGRIFRPP'],
      ['firm.cabinet.bankName', 'Banque Test'],
      ['firm.cabinet.chequePayee', 'Legarec'],
      ['firm.cabinet.chequeAddress', '10 rue de la Paix, 75002 Paris'],
    ])
      await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
        key,
        value,
        test.s.director,
      ]);
  };
  const askCode = (cookie: string, caseId: string, channel: 'SMS' | 'EMAIL') =>
    test.call('POST', `/debtor/cases/${caseId}/plan/signature-code`, { body: { channel }, headers: { ...headers(cookie), 'idempotency-key': randomUUID() } });
  const signPlan = (cookie: string, caseId: string, body: unknown) =>
    test.call('POST', `/debtor/cases/${caseId}/plan/signature`, { body, headers: { ...headers(cookie), 'idempotency-key': randomUUID() } });

  it('is written once in PDF, downloaded, then signed by a one-time code as it was read (question 449)', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    // A case of creditor A, so that its portal can be read (question 450).
    const found = await debtorWithCode('COMPANY', true, test.s.creditorA);
    const cookie = cookieOf(await access(found.siren!, found.code))!;
    await fillFirm();
    const before = debtorCase.parse((await asDebtor(cookie, `/cases/${found.caseId}`)).body);
    // « Payer » says what the firm typed in Paramètres › Cabinet, with the code and without it (request of the user, 28/12/2026).
    const typed = {
      beneficiary: 'Legarec',
      iban: 'FR76 3000 6000 0112 3456 7890 189',
      bic: 'AGRIFRPP',
      chequeOrder: 'Legarec',
      chequeAddress: '10 rue de la Paix, 75002 Paris',
    };
    expect(before.payment).toEqual({ ...typed, reference: before.reference });
    expect((await test.call('GET', '/debtor/limited/payment', { headers: { 'x-forwarded-for': network } })).body).toEqual({ ...typed, reference: null });
    expect(before.plan).toBeNull();
    const asked = await staff.call('POST', '/staff/payment-plans', {
      as: 'officerA',
      body: { caseId: found.caseId, months: 3, method: 'TRANSFER', expected: before.balance },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(asked.status).toBe(200);
    // Proposed, without its PDF yet: shown, but nothing to accept.
    const proposed = debtorCase.parse((await asDebtor(cookie, `/cases/${found.caseId}`)).body).plan!;
    expect(proposed).toMatchObject({ acceptedOn: null, total: before.balance, method: 'TRANSFER', fingerprint: null });
    expect(proposed.installments).toHaveLength(3);
    expect((await asDebtor(cookie, `/cases/${found.caseId}/plan/file`)).status).toBe(404);

    const worker = startMailWorker(staff);
    // Only the PDF: what the tests above queued (texts, e-mails) is not run here.
    await rows("UPDATE outbox SET done_at = now() WHERE name <> 'plan-pdf' AND done_at IS NULL");
    try {
      await worker.run();
    } finally {
      await worker.stop();
    }
    const [plan] = await rows<{ document_id: string; document_sha256: string }>('SELECT document_id, document_sha256 FROM payment_plans WHERE case_id = $1', [
      found.caseId,
    ]);
    expect(await rows('SELECT category, source, visible_to_debtor, sha256 FROM documents WHERE id = $1', [plan!.document_id])).toEqual([
      { category: 'PAYMENT_PLAN', source: 'GENERATED', visible_to_debtor: true, sha256: plan!.document_sha256 },
    ]);
    const shown = debtorCase.parse((await asDebtor(cookie, `/cases/${found.caseId}`)).body).plan!;
    expect(shown.fingerprint).toBe(plan!.document_sha256);
    const file = await asDebtor(cookie, `/cases/${found.caseId}/plan/file`);
    expect(file.status).toBe(200);
    expect(file.headers.get('content-disposition')).toBe('attachment; filename="echeancier.pdf"');
    expect(new TextDecoder().decode((file.body as Uint8Array).slice(0, 5))).toBe('%PDF-');

    // « Accepter cet échéancier » is gone: signed by a code only (question 449).
    expect((await accept(cookie, found.caseId, { fingerprint: shown.fingerprint, total: shown.total, months: 3 })).status).toBe(410);
    expect(shown.destinations).toEqual([]);
    await rows(
      `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source, is_primary)
       SELECT c.id, c.creditor_id, 'PHONE'::contact_kind, 'Mobile', '06 12 34 56 78', '0612345678', 'VERIFIED'::contact_status, 'IMPORT'::contact_source, true FROM cases c WHERE c.id = $1
       UNION ALL SELECT c.id, c.creditor_id, 'EMAIL'::contact_kind, 'Comptabilité', 'compta@exemple.fr', 'compta@exemple.fr', 'UNVERIFIED'::contact_status, 'IMPORT'::contact_source, false FROM cases c WHERE c.id = $1`,
      [found.caseId],
    );
    const ready = debtorCase.parse((await asDebtor(cookie, `/cases/${found.caseId}`)).body).plan!;
    expect(ready.destinations).toEqual([
      { channel: 'SMS', destination: '06 •• •• •• 78' },
      { channel: 'EMAIL', destination: 'c•••@exemple.fr' },
    ]);
    const requested = await askCode(cookie, found.caseId, 'SMS');
    expect(requested.status).toBe(200);
    expect(requested.body).toEqual({ destination: '06 •• •• •• 78', minutes: 10 });
    const sign = (body: Record<string, unknown>) =>
      signPlan(cookie, found.caseId, { signerName: 'Marc Lefèvre', fingerprint: shown.fingerprint, total: shown.total, months: 3, ...body });
    // Not drawn yet: there is no code to type.
    expect((await sign({ code: '123456' })).status).toBe(409);

    const codes = startMailWorker(staff);
    await rows("UPDATE outbox SET done_at = now() WHERE name <> 'plan-code-sms' AND done_at IS NULL");
    try {
      await codes.run();
    } finally {
      await codes.stop();
    }
    expect(codes.smsApi.sent).toHaveLength(1);
    expect(codes.smsApi.sent[0]!.to).toBe('+33612345678');
    const code = /est (\d{6})\./u.exec(codes.smsApi.sent[0]!.text)![1]!;
    // Kept only as its digest: neither in the queue, nor in the audit, nor in a table.
    expect(JSON.stringify(await rows('SELECT payload FROM outbox WHERE payload::text LIKE $1', [`%${code}%`]))).toBe('[]');
    expect(await rows('SELECT 1 FROM plan_signature_codes WHERE code_hmac IS NULL AND case_id = $1', [found.caseId])).toEqual([]);

    const other = code === '000000' ? '000001' : '000000';
    const refused = await sign({ code: other });
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({ code: 'WRONG_CODE' });
    // Another total, another file: nothing is signed, even with the good code.
    expect((await sign({ code, total: shown.total + 1 })).status).toBe(409);
    expect((await sign({ code, fingerprint: 'b'.repeat(64) })).status).toBe(409);
    {
      const r = await sign({ code });
      if (r.status !== 204)
        (await import('node:fs')).writeFileSync(
          '/tmp/user/1000/claude-1000/-/1404b912-3383-4e7b-9469-50ae32fbb631/scratchpad/dbg.txt',
          test.logs.filter((l) => l.includes('"level":50') || l.includes('"level":40')).join('\n'),
        );
      expect(r.status).toBe(204);
    }

    expect(
      await rows('SELECT status, accepted_at IS NOT NULL AS accepted, accepted_ip IS NOT NULL AS ip FROM payment_plans WHERE case_id = $1', [found.caseId]),
    ).toEqual([{ status: 'ACTIVE', accepted: true, ip: true }]);
    expect(
      await rows("SELECT a.decision FROM plan_approvals a JOIN payment_plans p ON p.id = a.plan_id WHERE p.case_id = $1 AND a.step = 'DEBTOR'", [found.caseId]),
    ).toEqual([{ decision: 'APPROVED' }]);
    const [signature] = await rows<{
      id: string;
      plan_id: string;
      signer_name: string;
      code_channel: string;
      code_destination_masked: string;
      sealed: boolean;
    }>('SELECT id, plan_id, signer_name, code_channel, code_destination_masked, seal IS NOT NULL AS sealed FROM plan_signatures WHERE case_id = $1', [
      found.caseId,
    ]);
    expect(signature).toMatchObject({ signer_name: 'Marc Lefèvre', code_channel: 'SMS', code_destination_masked: '06 •• •• •• 78', sealed: true });
    expect(await rows("SELECT actor_kind, params FROM audit_log WHERE action = 'PLAN_SIGNED' AND entity_id = $1", [found.caseId])).toEqual([
      { actor_kind: 'DEBTOR', params: { months: 3, bySms: true } },
    ]);
    expect(await rows("SELECT title, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'PLAN_SIGNED'", [found.caseId])).toEqual([
      { title: 'Échéancier signé par le débiteur', visible_to_creditor: true },
    ]);
    expect(await rows("SELECT user_id FROM notifications WHERE kind = 'PLAN_SIGNED' AND case_id = $1", [found.caseId])).toEqual([{ user_id: test.s.officerA }]);
    const signed = debtorCase.parse((await asDebtor(cookie, `/cases/${found.caseId}`)).body).plan!;
    expect(signed).toMatchObject({ signer: 'Marc Lefèvre', signedFile: false, destinations: [] });
    expect(signed.signedAt).not.toBeNull();
    // Signed once.
    expect((await sign({ code })).status).toBe(404);
    expect((await askCode(cookie, found.caseId, 'SMS')).status).toBe(404);

    // The proof, its seal computed again: true, then false once a fact has changed behind the application's back.
    const proof = async () =>
      (await staff.call('GET', `/staff/payment-plans/${signature!.plan_id}/signature`, { as: 'officerA' })).body as Record<string, unknown>;
    expect(await proof()).toMatchObject({
      signer: 'Marc Lefèvre',
      channel: 'SMS',
      phone: '0612345678',
      sealValid: true,
      documentValid: true,
      consentVersion: '2026-12-12',
    });
    await expect(rows("UPDATE plan_signatures SET signer_name = 'Autre' WHERE id = $1", [signature!.id])).rejects.toThrow();
    await expect(rows('DELETE FROM plan_signatures WHERE id = $1', [signature!.id])).rejects.toThrow();
    await test.database.admin.query(
      `SET session_replication_role = replica; UPDATE plan_signatures SET signer_name = 'Autre' WHERE id = '${signature!.id}'; SET session_replication_role = origin`,
    );
    expect(await proof()).toMatchObject({ signer: 'Autre', sealValid: false });
    await test.database.admin.query(
      `SET session_replication_role = replica; UPDATE plan_signatures SET signer_name = 'Marc Lefèvre' WHERE id = '${signature!.id}'; SET session_replication_role = origin`,
    );

    // The number is a fact of the seal as the others (26/12/2026), and only the team reads it.
    const phoneSetTo = (value: string) =>
      test.database.admin.query(
        `SET session_replication_role = replica; UPDATE plan_signatures SET signer_phone = ${value} WHERE id = '${signature!.id}'; SET session_replication_role = origin`,
      );
    await phoneSetTo("'0699999999'");
    expect(await proof()).toMatchObject({ phone: '0699999999', sealValid: false });
    await phoneSetTo('NULL');
    expect(await proof()).toMatchObject({ phone: null, sealValid: false });
    await phoneSetTo("'0612345678'");
    expect(await proof()).toMatchObject({ sealValid: true });
    expect(JSON.stringify((await asDebtor(cookie, `/cases/${found.caseId}`)).body)).not.toContain('0612345678');

    // Its creditor reads when and by whom, never the address, the browser nor where the code went; no PDF yet.
    const portal = async (as: string) => staff.call('GET', `/partner/portal/cases/${found.caseId}`, { as });
    const told = portalCase.parse((await portal('partnerA')).body).signedPlan;
    expect(told).toEqual({ signedAt: expect.any(String), signer: 'Marc Lefèvre', document: null });
    expect((await portal('partnerB')).status).toBe(404);

    // The signed PDF, then its confirmation, the PDF joined, to the address of the case.
    const after = startMailWorker(staff);
    await rows("UPDATE outbox SET done_at = now() WHERE name NOT IN ('plan-signed', 'plan-signed-email') AND done_at IS NULL");
    try {
      await after.run();
      await after.run();
    } finally {
      await after.stop();
    }
    expect(debtorCase.parse((await asDebtor(cookie, `/cases/${found.caseId}`)).body).plan!.signedFile).toBe(true);
    const signedFile = await asDebtor(cookie, `/cases/${found.caseId}/plan/signed-file`);
    expect(signedFile.status).toBe(200);
    expect(signedFile.headers.get('content-disposition')).toBe('attachment; filename="echeancier-signe.pdf"');
    expect(
      await rows("SELECT name, failure, done_at IS NOT NULL AS done FROM outbox WHERE name = 'plan-signed-email' AND payload->>'signature' = $1", [
        signature!.id,
      ]),
    ).toEqual([{ name: 'plan-signed-email', failure: null, done: true }]);
    expect(after.planMails).toHaveLength(1);
    expect(after.planMails[0]!.message).toMatchObject({ to: 'compta@exemple.fr', subject: `Échéancier signé : dossier ${found.reference}` });
    expect(after.planMails[0]!.attachments.map((item) => item.filename)).toEqual(['echeancier-signe.pdf']);
    // The history of the case says it (02/01/2027), for the team alone.
    expect(
      await rows("SELECT title, detail, visible_to_creditor AS shown FROM case_events WHERE case_id = $1 AND kind = 'EMAIL_SENT'", [found.caseId]),
    ).toEqual([{ title: 'E-mail automatique envoyé', detail: 'E-mail · confirmation de l’échéancier signé', shown: false }]);
    expect((await asDebtor(cookie, `/cases/${found.caseId}/plan/file`)).status).toBe(200);

    // Shared with its creditor at once (question 450): on its case, in « Relevés et rapports », downloaded by it alone.
    const [written] = await rows<{ id: string }>('SELECT signed_document_id AS id FROM plan_signatures WHERE id = $1', [signature!.id]);
    expect(portalCase.parse((await portal('partnerA')).body).signedPlan).toMatchObject({ signer: 'Marc Lefèvre', document: written!.id });
    expect(portalDocuments.parse((await staff.call('GET', '/partner/portal/documents', { as: 'partnerA' })).body).items.map((item) => item.id)).toContain(
      written!.id,
    );
    expect(portalDocuments.parse((await staff.call('GET', '/partner/portal/documents', { as: 'partnerB' })).body).items.map((item) => item.id)).not.toContain(
      written!.id,
    );
    expect((await staff.call('GET', `/partner/portal/documents/${written!.id}/file`, { as: 'partnerA' })).status).toBe(200);
    expect((await staff.call('GET', `/partner/portal/documents/${written!.id}/file`, { as: 'partnerB' })).status).toBe(404);
    // For the worker alone.
    expect(
      await rows(
        "SELECT r AS role, has_function_privilege(r, 'app.share_signed_plan(uuid)', 'EXECUTE') AS can FROM unnest(ARRAY['legarec_worker', 'legarec_staff', 'legarec_partner', 'legarec_debtor']) r",
      ),
    ).toEqual([
      { role: 'legarec_worker', can: true },
      { role: 'legarec_staff', can: false },
      { role: 'legarec_partner', can: false },
      { role: 'legarec_debtor', can: false },
    ]);
  });

  it('closes a code at the fifth wrong one, and refuses one expired', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    await fillFirm();
    const found = await debtorWithCode();
    const cookie = cookieOf(await access(found.siren!, found.code))!;
    const document = await rows<{ id: string; sha256: string }>(
      `INSERT INTO documents (case_id, creditor_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, visible_to_debtor, scan_status, scanned_at)
       SELECT c.id, c.creditor_id, 'PAYMENT_PLAN', 'PDF', 'Échéancier', 'echeancier.pdf', $2, 5, $3, 'GENERATED', true, 'CLEAN', now() FROM cases c WHERE c.id = $1 RETURNING id, sha256`,
      [found.caseId, randomUUID(), 'c'.repeat(64)],
    );
    await rows(
      `WITH p AS (INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by, document_id, document_sha256)
         SELECT c.id, c.creditor_id, 120000, 3, 'TRANSFER', current_date + 30, 'WAITING_DEBTOR', 6, false, $2, $3, $4 FROM cases c WHERE c.id = $1 RETURNING id, case_id, creditor_id)
       INSERT INTO plan_approvals (case_id, creditor_id, plan_id, step) SELECT p.case_id, p.creditor_id, p.id, 'DEBTOR' FROM p`,
      [found.caseId, test.s.officerA, document[0]!.id, document[0]!.sha256],
    );
    await rows(
      `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source)
       SELECT c.id, c.creditor_id, 'EMAIL', 'Contact', 'marc@exemple.fr', 'marc@exemple.fr', 'VERIFIED', 'IMPORT' FROM cases c WHERE c.id = $1`,
      [found.caseId],
    );
    expect((await askCode(cookie, found.caseId, 'SMS')).status).toBe(409);
    expect((await askCode(cookie, found.caseId, 'EMAIL')).body).toEqual({ destination: 'm•••@exemple.fr', minutes: 10 });
    const worker = startMailWorker(staff);
    await rows("UPDATE outbox SET done_at = now() WHERE name <> 'plan-code-email' AND done_at IS NULL");
    try {
      await worker.run();
    } finally {
      await worker.stop();
    }
    expect(
      await rows("SELECT failure FROM outbox WHERE name = 'plan-code-email' AND payload->>'plan' IN (SELECT id::text FROM payment_plans WHERE case_id = $1)", [
        found.caseId,
      ]),
    ).toEqual([{ failure: null }]);
    expect(worker.planMails).toHaveLength(1);
    const { message } = worker.planMails[0]!;
    expect(message.subject).toBe(`Votre code de signature : dossier ${found.reference}`);
    const code = /letter-spacing:6px;[^"]*">(\d{6})</u.exec(message.html)![1]!;
    const sign = (typed: string) =>
      signPlan(cookie, found.caseId, { code: typed, signerName: 'Marc Lefèvre', fingerprint: 'c'.repeat(64), total: 120000, months: 3 });
    const other = code === '000000' ? '000001' : '000000';
    for (const left of [9, 8, 7, 6, 5, 4, 3, 2, 1]) expect((await sign(other)).body).toMatchObject({ code: 'WRONG_CODE', attemptsLeft: left });
    expect((await sign(other)).body).toMatchObject({ code: 'CODE_CLOSED' });
    // Closed: even the good one opens nothing.
    expect((await sign(code)).status).toBe(409);
    expect(await rows("SELECT count(*)::int AS n FROM audit_log WHERE action = 'PLAN_SIGNATURE_REFUSED' AND entity_id = $1", [found.caseId])).toEqual([
      { n: 10 },
    ]);

    // A new code, expired before it is typed.
    expect((await askCode(cookie, found.caseId, 'EMAIL')).status).toBe(200);
    const again = startMailWorker(staff);
    await rows("UPDATE outbox SET done_at = now() WHERE name <> 'plan-code-email' AND done_at IS NULL");
    try {
      await again.run();
    } finally {
      await again.stop();
    }
    const fresh = /letter-spacing:6px;[^"]*">(\d{6})</u.exec(again.planMails[0]!.message.html)![1]!;
    await rows("UPDATE plan_signature_codes SET expires_at = now() - interval '1 second' WHERE case_id = $1", [found.caseId]);
    expect((await sign(fresh)).status).toBe(409);
    expect(await rows('SELECT status FROM payment_plans WHERE case_id = $1', [found.caseId])).toEqual([{ status: 'WAITING_DEBTOR' }]);
  });

  it('never gives the file of another debtor, nor one that is not shown to it', async () => {
    network = `10.${randomBytes(3).join('.')}`;
    const mine = await debtorWithCode();
    const other = await debtorWithCode();
    const cookie = cookieOf(await access(mine.siren!, mine.code))!;
    const [document] = await rows<{ id: string }>(
      `INSERT INTO documents (case_id, creditor_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, scan_status, scanned_at)
       SELECT c.id, c.creditor_id, 'PAYMENT_PLAN', 'PDF', 'Échéancier', 'e.pdf', gen_random_uuid()::text, 10, repeat('0', 64), 'GENERATED', 'CLEAN', now() FROM cases c WHERE c.id = $1 RETURNING id`,
      [mine.caseId],
    );
    await rows(
      `INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by, document_id, document_sha256)
       SELECT c.id, c.creditor_id, 10000, 2, 'TRANSFER', current_date + 30, 'WAITING_DEBTOR', 6, false, $2, $3, repeat('0', 64) FROM cases c WHERE c.id = $1`,
      [mine.caseId, test.s.officerA, document!.id],
    );
    // Not shown to the debtor: not given.
    expect((await asDebtor(cookie, `/cases/${mine.caseId}/plan/file`)).status).toBe(404);
    expect((await asDebtor(cookie, `/cases/${other.caseId}/plan/file`)).status).toBe(404);
    expect((await askCode(cookie, other.caseId, 'SMS')).status).toBe(404);
    expect(
      (await signPlan(cookie, other.caseId, { code: '123456', signerName: 'Marc Test', fingerprint: '0'.repeat(64), total: 10000, months: 2 })).status,
    ).toBe(404);
    expect((await asDebtor(cookie, `/cases/${other.caseId}/plan/signed-file`)).status).toBe(404);
  });
});
