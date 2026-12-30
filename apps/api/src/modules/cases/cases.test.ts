import { caseCheckResult, caseChoices, caseDetail, caseList, isValidSiren, isValidSiret, notePlan, type CaseInvoice, type NewCase } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { databaseCode } from '../../platform/database/codes';
import { Database, type Transaction } from '../../platform/database/database';
import { dayOf } from '../../platform/format';

let test: TestApp;
let creditor: { id: string; mandate: string };
let other: { id: string; mandate: string };
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path = '', body?: unknown) =>
  test.call(method, `/staff/cases${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const withMandate = async (id: string, startsOn = '2026-01-01') =>
  (
    await rows<{ id: string }>(
      `INSERT INTO mandates (creditor_id, starts_on, amicable_rate_bp, litigation_rate_bp, plan_months_without_consent, discount_max_bp, litigation_needs_consent, interest_mode, fixed_indemnity, reporting_day, scenario)
       VALUES ($1, $2, 800, 1200, 6, 500, true, 'NONE', true, 5, 'BUSINESS') RETURNING id`,
      [id, startsOn],
    )
  )[0]!.id;
const newCreditor = async (name: string) => (await rows<{ id: string }>('INSERT INTO creditors (name) VALUES ($1) RETURNING id', [name]))[0]!.id;
/** Valid numbers of companies that do not exist here. */
let drawn = 73_282_900;
const siren = (): string => {
  drawn += 1;
  return Array.from({ length: 10 }, (_, digit) => `${drawn}${digit}`).find((number) => isValidSiren(number))!;
};
/** Counted in days of the calendar: a day of 23 or 25 hours is one. */
const daysAgo = (days: number) => new Date(Date.parse(`${dayOf(new Date())}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
let invoiceNumber = 0;
const invoice = (some: Partial<CaseInvoice> = {}): CaseInvoice => ({
  number: `F-${(invoiceNumber += 1)}`,
  externalRef: '',
  issuedOn: '2026-08-28',
  dueOn: '2026-09-27',
  amount: 486_000,
  left: 486_000,
  ...some,
});
const opening = (some: Partial<NewCase> = {}): NewCase => {
  const invoices = some.invoices ?? [invoice()];
  return {
    creditorId: creditor.id,
    mandateId: creditor.mandate,
    externalReference: 'CLI-1',
    kind: 'COMPANY',
    number: siren(),
    name: 'Menuiserie Arnal',
    nameConfirmed: true,
    legalForm: '5499',
    address: '18 chemin des Scieurs',
    postalCode: '38500',
    city: 'Voiron',
    contactName: 'Gilles Arnal',
    contactTitle: 'Gérant',
    contacts: [
      { kind: 'PHONE', label: 'Standard', value: '04 76 00 00 21', primary: true },
      { kind: 'EMAIL', label: 'Comptabilité', value: 'Compta@exemple.test', primary: true },
    ],
    invoices,
    scenario: 'BUSINESS',
    toMe: true,
    expected: { principal: invoices.reduce((total, item) => total + item.left, 0), invoices: invoices.length },
    ...some,
  };
};
const open = async (as: string, some: Partial<NewCase> = {}) => {
  const answer = await call(as, 'POST', '', opening(some));
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return answer.body as { id: string; reference: string };
};
const detail = async (as: string, id: string) => caseDetail.parse((await call(as, 'GET', `/${id}`)).body);
const search = async (as: string, query = '', filters = '?creditor=all&status=all&officer=all') =>
  caseList.parse((await call(as, 'POST', `/search${filters}`, { query })).body);
const ids = async (as: string, query = '', filters?: string) => (await search(as, query, filters)).items.map((item) => item.id);
const officerOf = async (id: string) => (await rows<{ officer_id: string | null }>('SELECT officer_id FROM cases WHERE id = $1', [id]))[0]!.officer_id;

beforeAll(async () => {
  test = await startApp();
  const a = await newCreditor('Matériaux Delta');
  const b = await newCreditor('Énergies Rhône');
  // Beyond the references of the test set.
  await rows("INSERT INTO number_sequences (kind, year, last_value) VALUES ('CASE', extract(year FROM now() AT TIME ZONE 'Europe/Paris')::int, 1000)");
  creditor = { id: a, mandate: await withMandate(a) };
  other = { id: b, mandate: await withMandate(b) };
});
afterAll(() => test.stop());

describe('opening a case', () => {
  it('records the debtor, the invoices and the coordinates, under the mandate of the day', async () => {
    const { id, reference } = await open('manager', { toMe: true, number: '512 334 871 00088' });
    expect(reference).toMatch(/^LGR-\d{4}-\d{5}$/u);
    const seen = await detail('manager', id);
    expect(seen).toMatchObject({
      name: 'Menuiserie Arnal',
      identifier: 'SIRET 512 334 871 00088',
      creditorRef: 'CLI-1',
      status: 'NEW',
      statusLabel: 'Nouveau',
      principal: 486_000,
      fees: 4000,
      officer: 'Remi Test',
      canAct: true,
      firstLetter: null,
      nextAction: 'Envoyer le premier courrier',
      mainContact: {
        name: 'Gilles Arnal',
        title: 'Gérant',
        phone: '04 76 00 00 21',
        email: 'Compta@exemple.test',
        address: '18 chemin des Scieurs, 38500 Voiron',
      },
    });
    // From the creditor: nothing of it is verified, so that no code of access leaves for it.
    expect(seen.contacts.map((contact) => contact.verified)).toEqual([false, false]);
    expect(seen.history.map((entry) => [entry.title, entry.actor])).toEqual([['Dossier ouvert', 'Remi Test']]);
    // Those of the mockup, whatever else the mandate says.
    expect(seen.mandate.terms).toEqual([
      { label: 'Honoraires', value: '8 % HT du recouvré' },
      { label: 'Échéancier sans accord', value: '≤ 6 mois' },
      { label: 'Remise autorisée', value: '≤ 5 %' },
      { label: 'Contentieux', value: 'Sur accord écrit' },
    ]);
    expect(await rows('SELECT mandate_id, created_by FROM cases WHERE id = $1', [id])).toEqual([{ mandate_id: creditor.mandate, created_by: test.s.manager }]);
    expect(await rows('SELECT action FROM audit_log WHERE entity_id = $1', [id])).toEqual([{ action: 'CASE_OPENED' }]);
    expect(JSON.stringify(await rows('SELECT * FROM audit_log')) + test.logs.join('')).not.toMatch(/Arnal|51233487/u);
  });

  it('keeps its mandate after an amendment', async () => {
    const own = await newCreditor('Médiatel');
    const mandate = await withMandate(own, '2025-01-01');
    const { id } = await open('manager', { creditorId: own, mandateId: mandate });
    await rows('UPDATE mandates SET ends_on = current_date - 1 WHERE id = $1', [mandate]);
    const next = await withMandate(own, new Date().toISOString().slice(0, 10));
    await rows('UPDATE mandates SET amicable_rate_bp = 500 WHERE id = $1', [next]);
    expect((await detail('manager', id)).mandate.terms[0]!.value).toBe('8 % HT du recouvré');
  });

  it('belongs to whoever opens it, or to nobody, never to someone else', async () => {
    expect(await officerOf((await open('manager', { toMe: true })).id)).toBe(test.s.manager);
    expect(await officerOf((await open('managerAlone', { toMe: false })).id)).toBeNull();
    expect(await officerOf((await open('director', { toMe: true })).id)).toBe(test.s.director);
    expect(await officerOf((await open('director', { toMe: false })).id)).toBeNull();
    const db = test.app.get(Database);
    const manager = { kind: 'staff', userId: test.s.manager, role: 'COLLECTION_MANAGER', delegations: [] } as const;
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'X') RETURNING id");
    await expect(
      db.run(
        manager,
        (tx) =>
          tx.$executeRaw`INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, created_by) VALUES ('LGR-2026-99999', ${creditor.id}::uuid, ${debtor!.id}::uuid, ${test.s.officerA}::uuid, ${test.s.manager}::uuid)`,
      ),
    ).rejects.toThrow();
  });

  it('is opened by the Developer too, who has the rights of the Director, and acted on in his own name (19/12/2026)', async () => {
    expect((await call('developer', 'POST', '/check', { creditorId: creditor.id, number: siren() })).status).toBe(200);
    for (const toMe of [true, false]) {
      const answer = await call('developer', 'POST', '', opening({ toMe }));
      expect(answer.status, `toMe ${String(toMe)}`).toBe(200);
      expect((await detail('developer', (answer.body as { id: string }).id)).canAct, `toMe ${String(toMe)}`).toBe(true);
    }
  });

  it.each(['officerA', 'liar'])('is refused to %s, and nothing of it stays', async (as) => {
    const before = await rows('SELECT count(*) FROM debtors');
    expect((await call(as, 'POST', '', opening())).status).toBe(as === 'liar' ? 404 : 403);
    expect(await rows('SELECT count(*) FROM debtors')).toEqual(before);
    expect((await call(as, 'POST', '/check', { creditorId: creditor.id, number: siren() })).status).toBe(as === 'liar' ? 404 : 403);
  });

  it.each<[string, () => Partial<NewCase>]>([
    ['a wrong number', () => ({ number: '123 456 789' })],
    ['an individual with a number', () => ({ kind: 'INDIVIDUAL', legalForm: '' })],
    ['a name that nobody confirmed', () => ({ nameConfirmed: false as never })],
    ['no invoice', () => ({ invoices: [], expected: { principal: 0, invoices: 0 } })],
    ['an invoice of nothing', () => ({ invoices: [invoice({ amount: 0, left: 0 })] })],
    ['nothing left to pay', () => ({ invoices: [invoice({ left: 0 })] })],
    ['too many invoices', () => ({ invoices: Array.from({ length: 51 }, () => invoice()) })],
    ['another number of invoices than the one that was confirmed', () => ({ expected: { principal: 486_000, invoices: 2 } })],
    ['an individual with a legal form', () => ({ kind: 'INDIVIDUAL', number: '' })],
    [
      'too many coordinates',
      () => ({
        contacts: Array.from({ length: 21 }, (_, index) => ({ kind: 'PHONE' as const, label: 'x', value: `06 00 00 00 ${10 + index}`, primary: false })),
      }),
    ],
    ['a due date before its issue', () => ({ invoices: [invoice({ dueOn: '2026-08-01' })] })],
    ['more left than claimed', () => ({ invoices: [invoice({ left: 486_001 })] })],
    ['another total than the one that was confirmed', () => ({ expected: { principal: 1, invoices: 1 } })],
    ['a wrong telephone number', () => ({ contacts: [{ kind: 'PHONE' as const, label: 'x', value: '12', primary: true }] })],
    [
      'two main numbers',
      () => ({ contacts: ['04 76 00 00 21', '04 76 00 00 22'].map((value) => ({ kind: 'PHONE' as const, label: 'x', value, primary: true })) }),
    ],
  ])('is refused with %s', async (_what, some) => {
    const before = await rows('SELECT count(*) FROM cases');
    expect((await call('manager', 'POST', '', opening(some()))).status).toBe(422);
    expect(await rows('SELECT count(*) FROM cases')).toEqual(before);
  });

  it('needs a mandate in force, the one that was shown', async () => {
    const none = await newCreditor('Sans mandat');
    expect(await call('manager', 'POST', '', opening({ creditorId: none }))).toMatchObject({ status: 409, body: { code: 'NO_MANDATE' } });
    const future = await withMandate(none, '2099-01-01');
    expect(await call('manager', 'POST', '', opening({ creditorId: none, mandateId: future }))).toMatchObject({ status: 409, body: { code: 'NO_MANDATE' } });
    expect(await call('manager', 'POST', '', opening({ mandateId: other.mandate }))).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    expect((await call('manager', 'POST', '', opening({ creditorId: randomUUID() }))).status).toBe(404);
    expect(caseCheckResult.parse((await call('manager', 'POST', '/check', { creditorId: none, number: '' })).body)).toMatchObject({
      mandate: null,
      startsOn: '2099-01-01',
    });
  });

  it('is done once for a creditor and a debtor, even at the same time and for someone who does not see the other case', async () => {
    const number = siren();
    const answers = await Promise.all(['director', 'manager', 'manager'].map((as) => call(as, 'POST', '', opening({ number, toMe: as === 'director' }))));
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409, 409]);
    const hidden = siren();
    await open('director', { number: hidden, toMe: true });
    // The manager does not see the cases of the Director, and is told of nothing but the refusal.
    expect(caseCheckResult.parse((await call('manager', 'POST', '/check', { creditorId: creditor.id, number: hidden })).body)).toMatchObject({
      open: null,
      others: [],
    });
    const refused = await call('manager', 'POST', '', opening({ number: hidden }));
    expect(refused).toMatchObject({ status: 409 });
    expect(refused.body).toEqual({ code: 'CASE_EXISTS' });
  });

  it('gives a number without any gap, even at the same time', async () => {
    const opened = await Promise.all(Array.from({ length: 4 }, () => open('manager')));
    const numbers = opened.map(({ reference }) => Number(reference.slice(-5))).sort((a, b) => a - b);
    expect(numbers.at(-1)! - numbers[0]!).toBe(3);
    expect(new Set(numbers).size).toBe(4);
  });
});

describe('the same debtor', () => {
  it('is one for two creditors, under the name that was recorded first, with nothing else in common', async () => {
    const number = siren();
    const first = await open('manager', { number, name: 'Bâtiplus SAS' });
    const second = await open('manager', { creditorId: other.id, mandateId: other.mandate, number: `${number}`, name: 'BATIPLUS', contacts: [] });
    const debtors = await rows<{ debtor_id: string }>('SELECT DISTINCT debtor_id FROM cases WHERE id = ANY ($1::uuid[])', [[first.id, second.id]]);
    expect(debtors).toHaveLength(1);
    const seen = await detail('manager', second.id);
    expect(seen.name).toBe('Bâtiplus SAS');
    expect(seen.contacts).toEqual([]);
    expect(seen.otherClaims).toEqual([{ creditor: 'Matériaux Delta', invoices: 1, amount: 486_000 }]);
    expect(caseCheckResult.parse((await call('manager', 'POST', '/check', { creditorId: creditor.id, number })).body)).toMatchObject({
      open: { id: first.id, reference: first.reference, officer: 'Remi Test', canAct: true },
      others: [{ creditor: 'Énergies Rhône', invoices: 1 }],
    });
  });

  it('answers to the SIRET of its company, with its reference when the reader sees several, never for a sole trader (20/12/2026)', async () => {
    const number = siren();
    const siret = Array.from({ length: 100 }, (_, n) => `${number}${String(n).padStart(5, '0')}`).find((value) => isValidSiret(value))!;
    const siretOfOther = Array.from({ length: 100 }, (_, n) => `${siren()}${String(n).padStart(5, '0')}`).find((value) => isValidSiret(value))!;
    const first = await open('manager', { number, name: 'Scierie du Lac' });
    await rows('UPDATE cases SET debtor_siret = $2 WHERE id = $1', [first.id, siret]);
    expect(await detail('manager', siret)).toMatchObject({ id: first.id, path: siret });
    const second = await open('manager', { creditorId: other.id, mandateId: other.mandate, number, name: 'Scierie du Lac', contacts: [] });
    await rows('UPDATE cases SET debtor_siret = $2 WHERE id = $1', [second.id, siret]);
    for (const made of [first, second]) {
      const path = `${siret}-${made.reference}`;
      expect(await detail('manager', made.id)).toMatchObject({ id: made.id, path });
      expect(await detail('manager', path)).toMatchObject({ id: made.id, path });
    }
    // The case of a colleague by its SIRET: « Accès refusé », as by its identifier (20/12/2026); an unknown SIRET: not found.
    expect((await call('officerA', 'GET', `/${siret}`)).status).toBe(403);
    const unknown = await call('officerA', 'GET', `/${siretOfOther}`);
    expect(unknown.status, JSON.stringify(unknown.body)).toBe(404);
    await rows('UPDATE cases SET officer_id = $2 WHERE id = $1', [first.id, test.s.officerA]);
    expect(await detail('officerA', siret)).toMatchObject({ id: first.id, path: siret });
    expect((await call('officerA', 'GET', `/${siret}-${second.reference}`)).status).toBe(403);
    // By the SIRET alone, the open one rather than the closed one.
    await rows("UPDATE cases SET status = 'LOST', closed_on = current_date WHERE id = $1", [second.id]);
    expect((await detail('manager', siret)).id).toBe(first.id);
    await rows("UPDATE debtors SET kind = 'SOLE_TRADER' WHERE siren = $1", [number]);
    expect((await detail('manager', first.id)).path).toBe(first.id);
    await rows('UPDATE cases SET officer_id = NULL WHERE id = $1', [first.id]);
  });

  it('is opened once by two people at the same time, for two creditors', async () => {
    const number = siren();
    await Promise.all([open('manager', { number }), open('director', { creditorId: other.id, mandateId: other.mandate, number })]);
    expect(await rows('SELECT count(*)::int AS n FROM debtors WHERE siren = $1', [number])).toEqual([{ n: 1 }]);
  });

  it('is never the same when it is an individual', async () => {
    const individual = { kind: 'INDIVIDUAL' as const, number: '', legalForm: '', name: 'Julie Mercier', contacts: [] };
    const [first, second] = [await open('manager', individual), await open('manager', individual)];
    expect(await rows('SELECT count(DISTINCT debtor_id)::int AS n FROM cases WHERE id = ANY ($1::uuid[])', [[first.id, second.id]])).toEqual([{ n: 2 }]);
    // Neither 40 € nor a score.
    expect(await detail('manager', first.id)).toMatchObject({ fees: 0, risk: null, identifier: 'Particulier', isIndividual: true });
  });
});

describe('what is owed', () => {
  it('counts what is late from the oldest invoice, and no 40 € before the due date', async () => {
    const late = daysAgo;
    const { id } = await open('manager', {
      invoices: [
        invoice({ issuedOn: late(90), dueOn: late(40), amount: 1000, left: 400 }),
        invoice({ issuedOn: late(10), dueOn: late(-10), amount: 500, left: 500 }),
      ],
    });
    expect(await detail('manager', id)).toMatchObject({ principal: 900, fees: 4000, daysLate: 40, invoicesLabel: '2 factures' });
  });

  it('is not raised by 40 € when the mandate does not claim it', async () => {
    const own = await newCreditor('Sans indemnité');
    const mandate = await withMandate(own);
    await rows('UPDATE mandates SET fixed_indemnity = false WHERE id = $1', [mandate]);
    const { id } = await open('manager', { creditorId: own, mandateId: mandate });
    expect((await detail('manager', id)).fees).toBe(0);
  });

  it('grows with the invoices that are added, for the version that was read', async () => {
    const { id } = await open('manager');
    const more = (version: number, some = invoice()) => ({ version, invoices: [some], expected: { principal: some.left, invoices: 1 } });
    expect((await call('manager', 'POST', `/${id}/invoices`, more(1))).status).toBe(204);
    expect(await call('manager', 'POST', `/${id}/invoices`, more(1))).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    expect((await detail('manager', id)).principal).toBe(972_000);
    // Not what the confirmation showed.
    for (const expected of [
      { principal: 1, invoices: 1 },
      { principal: 486_000, invoices: 2 },
    ])
      expect((await call('manager', 'POST', `/${id}/invoices`, { ...more(2), expected })).status).toBe(422);
    // A number already there is kept as the reference of the creditor, and one is drawn (06/12/2026).
    const [known] = (await detail('manager', id)).invoices;
    expect((await call('manager', 'POST', `/${id}/invoices`, more(2, invoice({ number: known!.number.toLowerCase() })))).status).toBe(204);
    const { reference } = await detail('manager', id);
    expect(await rows('SELECT number, external_ref FROM case_invoices WHERE case_id = $1 AND external_ref IS NOT NULL', [id])).toEqual([
      { number: `${reference}-F1`, external_ref: known!.number.toLowerCase() },
    ]);
    // The Director reads it, and adds nothing to it; an officer has no right to it.
    expect((await call('director', 'POST', `/${id}/invoices`, more(3))).status).toBe(403);
    expect((await call('officerA', 'POST', `/${id}/invoices`, more(3))).status).toBe(403);
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = current_date WHERE id = $1", [id]);
    expect(await call('manager', 'POST', `/${id}/invoices`, more(2))).toMatchObject({ status: 409, body: { code: 'CASE_CLOSED' } });
  });
});

describe('who reads what', () => {
  it('follows the role: the Director and the Developer all, the manager those of the team and of nobody, an officer theirs (19/12/2026)', async () => {
    const { s } = test;
    expect(await ids('director')).toEqual(expect.arrayContaining(Object.values(s.cases)));
    const manager = await ids('manager');
    expect(manager).toEqual(expect.arrayContaining([s.cases.ofA, s.cases.ofB, s.cases.unassigned]));
    expect(manager).not.toContain(s.cases.ofDirector);
    expect(await ids('officerA')).toEqual([s.cases.ofA]);
    expect(await ids('liar')).toEqual([s.cases.ofA]);
    // The Developer reads every case as the Director, a Director's included, without any delegation (19/12/2026).
    for (const as of ['developer', 'developerAlone']) expect(await ids(as), as).toEqual(expect.arrayContaining(Object.values(s.cases)));
    // A case of someone else is refused, an unknown one is not found (question 141).
    for (const [as, id, status] of [
      ['manager', s.cases.ofDirector, 403],
      ['officerA', s.cases.ofB, 403],
      ['officerA', randomUUID(), 404],
      ['officerA', s.cases.ofA, 200],
      ['developerAlone', s.cases.ofA, 200],
      ['developer', s.cases.ofA, 200],
      ['developer', s.cases.ofDirector, 200],
      ['director', s.cases.ofB, 200],
    ] as const)
      expect((await call(as, 'GET', `/${id}`)).status, `${as} ${id}`).toBe(status);
  });

  it("lets the Developer act in his own name on a case of an officer, and on a Director's too (19/12/2026, « sans limite »)", async () => {
    expect((await detail('developer', test.s.cases.ofB)).canAct).toBe(true);
    expect((await call('developer', 'POST', `/${test.s.cases.ofB}/notes`, { text: 'Essai du Développeur' })).status).toBe(204);
    expect((await call('developerAlone', 'POST', `/${test.s.cases.ofB}/notes`, { text: 'Sans délégation' })).status).toBe(204);
    expect(
      await rows("SELECT on_behalf_of_id FROM case_events WHERE case_id = $1 AND actor_id = $2 AND kind = 'CASE_NOTE'", [test.s.cases.ofB, test.s.developer]),
    ).toEqual([{ on_behalf_of_id: null }, { on_behalf_of_id: null }]);
    // A case of a Director: acted on as well, in his own name.
    expect((await detail('developer', test.s.cases.ofDirector)).canAct).toBe(true);
    expect((await call('developer', 'POST', `/${test.s.cases.ofDirector}/notes`, { text: 'Essai' })).status).toBe(204);
    expect(
      await rows("SELECT on_behalf_of_id FROM case_events WHERE case_id = $1 AND actor_id = $2 AND kind = 'CASE_NOTE'", [
        test.s.cases.ofDirector,
        test.s.developer,
      ]),
    ).toEqual([{ on_behalf_of_id: null }]);
  });

  it('never shows an officer anything of another one, in a search either', async () => {
    const { items, counts, stats } = await search('officerA');
    expect(JSON.stringify([items, counts, stats])).not.toContain('BETA-MARK');
    expect(counts.all).toBe(1);
    expect(await ids('officerA', 'BETA')).toEqual([]);
    // The same debtor, for another creditor.
    expect((await detail('officerA', test.s.cases.ofA)).otherClaims).toEqual([]);
  });

  it('notes once an hour in the journal, never in the history, that the Director read a case of someone else (30/12/2026)', async () => {
    const viewed = (id: string) => rows("SELECT 1 FROM audit_log WHERE entity_id = $1 AND action = 'CASE_VIEWED'", [id]);
    const { id } = await open('manager');
    for (let i = 0; i < 3; i += 1) await detail('director', id);
    expect(await viewed(id)).toHaveLength(1);
    // A line of before stays in the table, and is shown no more.
    await rows(
      "INSERT INTO case_events (case_id, creditor_id, kind, title, actor_kind, actor_label) SELECT id, creditor_id, 'CASE_VIEWED', 'Dossier consulté', 'STAFF', 'Dora Test' FROM cases WHERE id = $1",
      [id],
    );
    expect((await detail('manager', id)).history).toMatchObject([{ title: 'Dossier ouvert', topic: 'CASE' }]);
    const own = await open('director');
    await detail('director', own.id);
    expect(await viewed(own.id)).toEqual([]);
    expect((await detail('director', own.id)).history.map((entry) => entry.title)).toEqual(['Dossier ouvert']);
    expect(await detail('director', id)).toMatchObject({ canAct: false });
  });

  it('finds by name without its accents, by reference, number of the company, invoice or creditor', async () => {
    const number = siren();
    const { id, reference } = await open('manager', { name: 'Hôtel Lagarde', number, invoices: [invoice({ number: 'ZZ-7781' })] });
    for (const query of ['hotel lag', reference, number, `${number.slice(0, 3)} ${number.slice(3, 6)}`, 'zz-778'])
      expect(await ids('manager', query), query).toContain(id);
    expect(await ids('manager', 'materiaux')).toContain(id);
    // Nothing of a query is a pattern.
    for (const query of ['%', '_', '\\', "'; DROP TABLE cases; --"]) expect(await ids('manager', query), query).not.toContain(id);
  });

  it('narrows by creditor, status, officer and age', async () => {
    const own = await newCreditor('Filtre');
    const mandate = await withMandate(own);
    const day = daysAgo;
    const of = (days: number, some: Partial<NewCase> = {}) =>
      open('manager', { creditorId: own, mandateId: mandate, invoices: [invoice({ issuedOn: day(200), dueOn: day(days) })], ...some });
    const [recent, old, unassigned] = [await of(10), await of(120), await of(40, { toMe: false })];
    const filtered = (filters: string) => ids('manager', '', `?creditor=${own}&${filters}`);
    expect(await filtered('age=0-30')).toEqual([recent.id]);
    expect(await filtered('age=90%2B')).toEqual([old.id]);
    expect(await filtered('status=unassigned')).toEqual([unassigned.id]);
    expect((await filtered(`officer=${test.s.manager}`)).sort()).toEqual([recent.id, old.id].sort());
    const { counts, stats } = await search('manager', '', `?creditor=${own}`);
    expect(counts).toMatchObject({ all: 3, unassigned: 1, settled: 0 });
    expect(stats).toMatchObject({ outstanding: 3 * 486_000, invoices: 3, overdue: 3, overdueAmount: 486_000, targetRatio: null });
    expect((await call('manager', 'POST', '/search?creditor=x', { query: '' })).status).toBe(404);
  });

  it('says what was recovered since the 1st of the month, a bounced cheque apart', async () => {
    const own = await newCreditor('Recouvré du mois');
    const mandate = await withMandate(own);
    const { id } = await open('manager', { creditorId: own, mandateId: mandate });
    const today = dayOf(new Date());
    const lastMonth = new Date(Date.parse(`${today.slice(0, 7)}-01T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    let cheque = 8_100_000;
    const pay = (cents: number, status: 'CASHED' | 'BOUNCED', on: string) =>
      rows(
        `WITH p AS (INSERT INTO payments (case_id, creditor_id, method, amount_cents, status, received_on, settled_at, bounced_at, cheque_number, bank, recorded_by)
           VALUES ($1, $2, 'CHEQUE', $3, $4::payment_status, $5::date, CASE WHEN $4 = 'CASHED' THEN now() END, CASE WHEN $4 = 'BOUNCED' THEN now() END,
             $6, 'BNP', $7) RETURNING id)
         , a AS (INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents) SELECT $1, $2, p.id, 'OVERPAYMENT', $3 FROM p
           RETURNING id, payment_id)
         INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents, reverses_id)
         SELECT $1, $2, a.payment_id, 'OVERPAYMENT', -$3, a.id FROM a WHERE $4 = 'BOUNCED'`,
        [id, own, cents, status, on, String((cheque += 1)), test.s.manager],
      );
    await pay(12_000, 'CASHED', today);
    await pay(5_000, 'BOUNCED', today);
    await pay(7_000, 'CASHED', lastMonth);
    expect((await search('manager', '', `?creditor=${own}`)).stats.recovered).toBe(12_000);
  });

  it('gives the form its choices', async () => {
    const choices = caseChoices.parse((await call('manager', 'GET', '/choices')).body);
    expect(choices.mayAssign).toBe(true);
    expect(choices.officers.map((officer) => officer.name)).not.toContain('Devon Test');
    expect(caseChoices.parse((await call('managerAlone', 'GET', '/choices')).body).mayAssign).toBe(false);
  });
});

describe('notes from a file (30/12/2026)', () => {
  const preview = async (lines: unknown) => notePlan.parse((await call('director', 'POST', '/notes/preview', { lines })).body);
  it('finds the case by its invoice, shows each note, writes it for the creditor on its day, and never twice', async () => {
    const [one, two] = [await open('manager'), await open('manager')];
    const [first, second] = [`NOTE-${randomUUID().slice(0, 8)}`, `NOTE-${randomUUID().slice(0, 8)}`];
    await rows('UPDATE case_invoices SET number = $2 WHERE case_id = $1', [one.id, first]);
    await rows('UPDATE case_invoices SET number = $2 WHERE case_id = $1', [two.id, second]);
    const lines = [
      { line: 2, invoice: ` ${first.toLowerCase()} `, on: '2026-02-03', text: 'Règlement promis, code d’accès ABCD' },
      { line: 3, invoice: 'NOTE-ABSENTE', on: '2026-02-03', text: 'Autre' },
      { line: 4, invoice: first, on: '2999-01-01', text: 'À venir' },
      { line: 5, invoice: first, on: '2026-02-30', text: 'Jour inconnu' },
      { line: 6, invoice: second, on: '2026-02-04', text: 'Litige levé' },
      { line: 7, invoice: second, on: '2026-02-04', text: 'Litige levé' },
      { line: 8, invoice: second, on: '2026-02-04', text: '' },
    ];
    const plan = await preview(lines);
    expect(plan.notes.map(({ line, caseId, text }) => [line, caseId, text])).toEqual([
      [2, one.id, 'Règlement promis, code d’accès ••••'],
      [6, two.id, 'Litige levé'],
    ]);
    expect(plan.already).toBe(1);
    expect(plan.problems.map(({ line, reason }) => [line, reason])).toEqual([
      [3, 'INVOICE_UNKNOWN'],
      [4, 'DAY_INVALID'],
      [5, 'DAY_INVALID'],
      [8, 'TEXT_MISSING'],
    ]);
    const notes = () =>
      rows<{ detail: string; day: string; visible: boolean }>(
        "SELECT detail, to_char(occurred_at AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD HH24:MI') AS day, visible_to_creditor AS visible FROM case_events WHERE kind = 'CASE_NOTE' AND case_id = ANY ($1::uuid[]) ORDER BY occurred_at",
        [[one.id, two.id]],
      );
    // Another number than the one confirmed: nothing is written.
    expect(await call('director', 'POST', '/notes/import', { lines, expected: 3 })).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    expect(await notes()).toEqual([]);
    expect(await call('director', 'POST', '/notes/import', { lines, expected: 2 })).toMatchObject({ status: 200, body: { imported: 2 } });
    expect(await notes()).toEqual([
      { detail: 'Règlement promis, code d’accès ••••', day: '2026-02-03 12:00', visible: true },
      { detail: 'Litige levé', day: '2026-02-04 12:00', visible: true },
    ]);
    expect(await preview(lines)).toMatchObject({ notes: [], already: 3 });
  });
});

describe('giving a case', () => {
  it('is the right of the Director and of the Developer, or of the manager on their behalf, and is written in its history', async () => {
    const { id } = await open('manager', { toMe: false });
    for (const as of ['managerAlone', 'officerA']) expect((await call(as, 'POST', '/assign', { ids: [id], officerId: test.s.officerA })).status, as).toBe(403);
    expect((await call('manager', 'POST', '/assign', { ids: [id], officerId: test.s.officerA })).status).toBe(204);
    expect(await officerOf(id)).toBe(test.s.officerA);
    expect((await detail('manager', id)).history[0]).toMatchObject({ title: 'Dossier attribué', actor: 'Remi Test', onBehalfOf: 'Dora Test' });
    expect(await ids('officerA')).toContain(id);
    expect((await call('director', 'POST', '/assign', { ids: [id], officerId: test.s.officerB })).status).toBe(204);
    expect(await ids('officerA')).not.toContain(id);
    // The Developer gives it in his own name, without any delegation (19/12/2026).
    expect((await call('developerAlone', 'POST', '/assign', { ids: [id], officerId: test.s.officerA })).status).toBe(204);
    expect(await officerOf(id)).toBe(test.s.officerA);
    expect((await detail('manager', id)).history[0]).toMatchObject({ title: 'Dossier attribué', actor: 'Devon Test', onBehalfOf: null });
  });

  it('never goes to whoever handles no case, nor touches one that is not seen', async () => {
    const { id } = await open('manager');
    for (const officerId of [test.s.developer, test.s.partnerA, randomUUID()])
      expect(await call('director', 'POST', '/assign', { ids: [id], officerId })).toMatchObject({ status: 422, body: { code: 'INVALID_OFFICER' } });
    const before = await officerOf(test.s.cases.ofDirector);
    expect((await call('manager', 'POST', '/assign', { ids: [id, test.s.cases.ofDirector], officerId: test.s.officerA })).status).toBe(403);
    expect(await officerOf(test.s.cases.ofDirector)).toBe(before);
    expect(await officerOf(id)).toBe(test.s.manager);
  });
});

describe('the coordinates', () => {
  const phone = (value: string, some: object = {}) => ({ kind: 'PHONE', label: 'Mobile', value, primary: false, replaces: null, source: 'CALL', ...some });
  const stored = (id: string) =>
    rows<{ id: string; value: string; status: string; is_primary: boolean; replaced_by_id: string | null }>(
      "SELECT id, value, status, is_primary, replaced_by_id FROM case_contacts WHERE case_id = $1 AND kind = 'PHONE' ORDER BY created_at",
      [id],
    );
  const add = (as: string, id: string, body: object) => call(as, 'POST', `/${id}/coordinates`, body);

  it('are added, replaced and made the main one, each noted without its value', async () => {
    const { id } = await open('manager');
    expect((await add('manager', id, phone('+33 6 12 00 00 34', { primary: true }))).status).toBe(204);
    const [first, second] = await stored(id);
    expect([first!.is_primary, second!.is_primary]).toEqual([false, true]);
    expect(second).toMatchObject({ value: '06 12 00 00 34', status: 'NEW' });
    expect((await add('manager', id, phone('04 76 00 00 99', { replaces: first!.id }))).status).toBe(204);
    const all = await stored(id);
    expect(all[0]).toMatchObject({ status: 'INVALID', is_primary: false, replaced_by_id: all[2]!.id });
    expect(await rows('SELECT what FROM case_contact_events WHERE case_id = $1 ORDER BY occurred_at, ctid', [id])).toEqual(
      ['ADDED', 'ADDED', 'ADDED', 'ADDED', 'REPLACED'].map((what) => ({ what })),
    );
    expect((await detail('manager', id)).contacts.map((contact) => contact.value)).not.toContain('04 76 00 00 21');
    expect(JSON.stringify([await rows('SELECT * FROM audit_log'), await rows('SELECT title, detail FROM case_events')]) + test.logs.join('')).not.toMatch(
      /06 12 00|04 76 00/u,
    );
  });

  it('are refused twice, written in another way too, and at the same time', async () => {
    const { id } = await open('manager');
    expect(await add('manager', id, phone('+33 4 76 00 00 21'))).toMatchObject({ status: 409, body: { code: 'COORDINATE_EXISTS' } });
    const answers = await Promise.all(['06 00 00 00 01', '06 00 00 00 02'].map((value) => add('manager', id, phone(value, { primary: true }))));
    expect(answers.map((answer) => answer.status)).toEqual([204, 204]);
    expect((await stored(id)).filter((contact) => contact.is_primary)).toHaveLength(1);
    expect((await add('manager', id, phone('12'))).status).toBe(422);
    expect((await add('manager', id, phone('06 00 00 00 03', { replaces: randomUUID() }))).status).toBe(409);
  });

  it('are verified or set aside by whoever acts on the case, the main one included', async () => {
    const { id } = await open('manager');
    const [contact] = await stored(id);
    const change = (as: string, body: object, of = contact!.id) => call(as, 'PUT', `/${id}/coordinates/${of}`, body);
    expect((await change('manager', { status: 'VERIFIED' })).status).toBe(204);
    expect((await detail('manager', id)).contacts.find((item) => item.id === contact!.id)!.verified).toBe(true);
    expect((await change('manager', { status: 'INVALID' })).status).toBe(204);
    expect((await stored(id))[0]).toMatchObject({ status: 'INVALID', is_primary: false });
    expect((await change('manager', { status: 'INVALID', primary: true })).status).toBe(422);
    for (const [as, status] of [
      ['director', 403],
      ['officerA', 404],
      // The delegated Developer acts on it for the Director (question 410).
      ['developer', 204],
    ] as const)
      expect((await change(as, { status: 'VERIFIED' })).status, as).toBe(status);
    // Of another case.
    const elsewhere = await open('manager');
    expect((await call('manager', 'PUT', `/${elsewhere.id}/coordinates/${contact!.id}`, { status: 'VERIFIED' })).status).toBe(404);
    expect((await add('director', id, phone('06 00 00 00 09'))).status).toBe(403);
  });

  it('are read neither by the creditor nor by the debtor', async () => {
    const db = test.app.get(Database);
    for (const actor of [
      { kind: 'partner', userId: test.s.partnerA, creditorId: test.s.creditorA },
      { kind: 'debtor', debtorId: test.s.debtorA },
    ] as const)
      await expect(db.run(actor, (tx) => tx.$queryRaw`SELECT value FROM case_contacts`)).rejects.toThrow();
  });
});

describe('what the portals may read of the invoices', () => {
  it('is that of their own cases, and the debtor only once announced', async () => {
    const { s } = test;
    const add = (caseId: string, creditorId: string, number: string) =>
      rows(
        "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, $3, '2026-01-01', '2026-02-01', 100, 100)",
        [caseId, creditorId, number],
      );
    await add(s.cases.ofA, s.creditorA, 'ALPHA');
    await add(s.cases.ofB, s.creditorB, 'BETA');
    await add(s.cases.ofDirector, s.creditorB, 'HIDDEN');
    const db = test.app.get(Database);
    const numbers = async (actor: Parameters<Database['run']>[0]) =>
      (await db.run(actor, (tx) => tx.caseInvoice.findMany({ select: { number: true }, orderBy: { number: 'asc' } }))).map((row) => row.number);
    expect(await numbers({ kind: 'partner', userId: s.partnerA, creditorId: s.creditorA })).toEqual(['ALPHA']);
    expect(await numbers({ kind: 'debtor', debtorId: s.debtorA })).toEqual(['ALPHA', 'BETA']);
    expect(await numbers({ kind: 'debtor', debtorId: s.debtorB })).toEqual([]);
  });

  it('never carries the creditor of another case', async () => {
    await expect(
      rows(
        "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'X', '2026-01-01', '2026-02-01', 100, 100)",
        [test.s.cases.ofA, test.s.creditorB],
      ),
    ).rejects.toThrow();
  });
});

describe('a company that is already known', () => {
  it('is the same debtor whatever the way its name is written', async () => {
    const number = siren();
    const first = await open('manager', { number, name: 'Bâtiplus SAS' });
    const second = await open('manager', { number, name: 'BATI-PLUS', creditorId: other.id, mandateId: other.mandate });
    const debtors = await rows<{ debtor_id: string }>('SELECT DISTINCT debtor_id FROM cases WHERE id = ANY ($1::uuid[])', [[first.id, second.id]]);
    expect(debtors).toHaveLength(1);
    expect((await detail('manager', second.id)).name).toBe('Bâtiplus SAS');
  });

  it.each([
    ['Martin S.A.R.L.', 'SARL Martin'],
    ['Dupont & Fils', 'DUPONT ET FILS SAS'],
    ['SA', 'sa'],
  ])('« %s » and « %s » are the same name', async (first, second) => {
    const number = siren();
    await open('manager', { number, name: first });
    await open('manager', { number, name: second, creditorId: other.id, mandateId: other.mandate });
  });
  it('« SA » and « SCI » are not', async () => {
    const number = siren();
    await open('manager', { number, name: 'SA' });
    expect(await call('manager', 'POST', '', opening({ number, name: 'SCI', creditorId: other.id, mandateId: other.mandate }))).toMatchObject({ status: 409 });
  });

  it('is sought with what can be written only', async () => {
    const number = siren();
    for (const some of [{ city: 'Lyon\u0000' }, { name: 'Nom\u0007' }, { address: '1 rue\nX' }])
      expect(await call('manager', 'POST', '', opening({ number, ...some }))).toMatchObject({ status: 422, body: { code: 'INVALID' } });
  });

  it.each([
    ['another name', { name: 'Plomberie Martin' }],
    ['another kind', { kind: 'SOLE_TRADER' as const }],
  ])('is not joined under %s: nothing is recorded', async (_what, some) => {
    const number = siren();
    await open('director', { number, toMe: true, name: 'Nom réservé' });
    const before = await rows('SELECT 1 FROM cases');
    const answer = await call('manager', 'POST', '', opening({ number, name: 'Nom réservé', creditorId: other.id, mandateId: other.mandate, ...some }));
    expect(answer).toMatchObject({ status: 409, body: { code: 'DEBTOR_MISMATCH' } });
    expect(JSON.stringify(answer.body)).not.toContain('réservé');
    expect(await rows('SELECT 1 FROM cases')).toHaveLength(before.length);
  });

  it('is named before the case is opened to whoever reads one of its cases, and to nobody else', async () => {
    const number = siren();
    await open('director', { number, toMe: true, name: 'Nom réservé' });
    const known = async (as: string) => caseCheckResult.parse((await call(as, 'POST', '/check', { creditorId: other.id, number })).body).known;
    expect(await known('director')).toEqual({ name: 'Nom réservé', kind: 'COMPANY' });
    expect(await known('manager')).toBeNull();
  });
});

describe('PostgreSQL itself', () => {
  it('records nothing as paid, verified, or in the name of someone else', async () => {
    const { id } = await open('manager', { toMe: true });
    const database = new Database(test.database.url('app'));
    const manager = { kind: 'staff', userId: test.s.manager, role: 'COLLECTION_MANAGER', delegations: [] } as const;
    try {
      const contact = (status: string, by: string) =>
        database.run(
          manager,
          (tx) => tx.$executeRaw`INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source, created_by)
            VALUES (${id}::uuid, ${creditor.id}::uuid, 'PHONE', 'x', ${`06 00 00 0${status.length} 99`}, ${`060000${status.length}99`}, ${status}::contact_status, 'CALL', ${by}::uuid)`,
        );
      await expect(contact('VERIFIED', test.s.manager)).rejects.toThrow(/42501|policy/u);
      await expect(contact('NEW', test.s.officerA)).rejects.toThrow(/42501|policy/u);
      expect(await contact('NEW', test.s.manager)).toBe(1);
      const bill = (paid: number, by: string) =>
        database.run(
          manager,
          (
            tx,
          ) => tx.$executeRaw`INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents, principal_paid_cents, created_by)
            VALUES (${id}::uuid, ${creditor.id}::uuid, ${`SQL-${paid}-${by}`}, '2026-08-01', '2026-09-01', 100, 100, ${paid}::int, ${by}::uuid)`,
        );
      await expect(bill(100, test.s.manager)).rejects.toThrow(/42501|policy/u);
      await expect(bill(0, test.s.officerA)).rejects.toThrow(/42501|policy/u);
      await expect(
        database.run(
          manager,
          (tx) => tx.$executeRaw`INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents, state, created_by)
            VALUES (${id}::uuid, ${creditor.id}::uuid, 'SQL-state', '2026-08-01', '2026-09-01', 100, 100, ${'SETTLED'}::invoice_state, ${test.s.manager}::uuid)`,
        ),
      ).rejects.toThrow(/42501|policy/u);
      expect(await bill(0, test.s.manager)).toBe(1);
    } finally {
      await database.close();
    }
  });
});

describe('an amendment of the mandate', () => {
  it('under way is waited for: no case is opened under a mandate that has just ended', async () => {
    const id = await newCreditor('Créancier en cours');
    const under = await withMandate(id);
    const database = new Database(test.database.url('app'));
    const manager = { kind: 'staff', userId: test.s.manager, role: 'COLLECTION_MANAGER', delegations: [] } as const;
    try {
      let opened: ReturnType<typeof call> | undefined;
      await database.run(manager, async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM creditors WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
        opened = call('manager', 'POST', '', opening({ creditorId: id, mandateId: under }));
        await new Promise((resolve) => setTimeout(resolve, 300));
        await tx.$executeRaw`UPDATE mandates SET ends_on = '2026-02-01' WHERE id = ${under}::uuid`;
      });
      expect(await opened).toMatchObject({ status: 409, body: { code: 'NO_MANDATE' } });
    } finally {
      await database.close();
    }
  });
});

describe('the journal of an assignment', () => {
  it('counts the cases that have changed, and says nothing when none has', async () => {
    const [left, right] = [await open('manager', { toMe: true }), await open('manager', { toMe: true })];
    const counts = async () =>
      (await rows<{ params: { count: number } }>("SELECT params FROM audit_log WHERE action = 'CASES_ASSIGNED' ORDER BY occurred_at, id")).map(
        (row) => row.params.count,
      );
    const before = (await counts()).length;
    await call('director', 'POST', '/assign', { ids: [left.id], officerId: test.s.officerA });
    await call('director', 'POST', '/assign', { ids: [left.id, right.id], officerId: test.s.officerA });
    await call('director', 'POST', '/assign', { ids: [left.id, right.id], officerId: test.s.officerA });
    expect((await counts()).slice(before)).toEqual([1, 1]);
  });
});

describe('what is left out', () => {
  const day = daysAgo;
  const alone = async () => {
    const id = await newCreditor('Seul');
    return { creditorId: id, mandateId: await withMandate(id), filter: (more = '') => `?creditor=${id}${more}` };
  };

  it('is a case of another tab', async () => {
    const { creditorId, mandateId, filter } = await alone();
    const opened: Record<string, string> = {};
    for (const status of ['NEW', 'OVERDUE', 'FORMAL_NOTICE', 'REMINDER', 'PROMISE', 'PLAN', 'DISPUTE', 'LITIGATION', 'SETTLED', 'LOST']) {
      opened[status] = (await open('manager', { creditorId, mandateId })).id;
      await rows("UPDATE cases SET status = $2::case_status, closed_on = CASE WHEN $2 IN ('SETTLED', 'LOST') THEN current_date END WHERE id = $1", [
        opened[status],
        status,
      ]);
    }
    const of = async (tab: string) => {
      const { items, total, counts } = await search('manager', '', filter(`&status=${tab}`));
      expect([total, counts[tab as 'all']]).toEqual([items.length, items.length]);
      return items.map((item) => Object.keys(opened).find((status) => opened[status] === item.id)).sort();
    };
    expect(await of('overdue')).toEqual(['FORMAL_NOTICE', 'OVERDUE']);
    expect(await of('reminder')).toEqual(['REMINDER']);
    expect(await of('promise')).toEqual(['PLAN', 'PROMISE']);
    expect(await of('dispute')).toEqual(['DISPUTE']);
    expect(await of('settled')).toEqual(['LOST', 'SETTLED']);
    expect(await of('all')).toHaveLength(10);
  });

  it('is a case of another age, to the day', async () => {
    const { creditorId, mandateId, filter } = await alone();
    const opened = new Map<number, string>();
    for (const days of [0, 1, 30, 31, 60, 61, 90, 91])
      opened.set(days, (await open('manager', { creditorId, mandateId, invoices: [invoice({ issuedOn: day(200), dueOn: day(days) })] })).id);
    const of = async (age: string) => {
      const found = await ids('manager', '', filter(`&age=${encodeURIComponent(age)}`));
      return [...opened].filter(([, id]) => found.includes(id)).map(([days]) => days);
    };
    expect(await of('0-30')).toEqual([1, 30]);
    expect(await of('31-60')).toEqual([31, 60]);
    expect(await of('61-90')).toEqual([61, 90]);
    expect(await of('90+')).toEqual([91]);
    expect((await search('manager', '', filter())).stats).toMatchObject({ overdue: 7, overdueAmount: 3 * 486_000 });
  });

  it('is what goes beyond five hundred, and it is counted', async () => {
    const { creditorId, filter } = await alone();
    await rows(
      `WITH d AS (INSERT INTO debtors (kind, name) SELECT 'INDIVIDUAL', 'Série' FROM generate_series(1, 501) RETURNING id)
       INSERT INTO cases (reference, creditor_id, debtor_id) SELECT 'LGR-2026-' || (30000 + row_number() OVER ()), $1, id FROM d`,
      [creditorId],
    );
    const { items, total } = await search('manager', '', filter());
    expect([items.length, total]).toEqual([500, 501]);
    await rows('DELETE FROM cases WHERE creditor_id = $1', [creditorId]);
  });

  it('is what was paid, and what is due today, of the 40 € and of the delay', async () => {
    const { id } = await open('manager', {
      invoices: [
        invoice({ number: 'PAID', issuedOn: day(90), dueOn: day(60) }),
        invoice({ number: 'LATE', issuedOn: day(90), dueOn: day(20) }),
        invoice({ number: 'TODAY', issuedOn: day(90), dueOn: day(0) }),
      ],
    });
    await rows("UPDATE case_invoices SET principal_paid_cents = principal_cents, state = 'SETTLED' WHERE case_id = $1 AND number = 'PAID'", [id]);
    // The 40 € of an invoice paid late stay owed once its principal is paid (L441-10): they come last in the allocation.
    expect(await detail('manager', id)).toMatchObject({ fees: 8000, daysLate: 20, invoicesLabel: '2 factures', principal: 972_000 });
  });

  it('is a closed case of the same debtor, and what another creditor claims under its own name', async () => {
    const number = siren();
    const closed = await open('manager', { number });
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = current_date WHERE id = $1", [closed.id]);
    const check = async () => caseCheckResult.parse((await call('manager', 'POST', '/check', { creditorId: creditor.id, number })).body);
    expect(await check()).toMatchObject({ open: null, others: [] });
    const elsewhere = await open('manager', { number, creditorId: other.id, mandateId: other.mandate });
    expect(await check()).toMatchObject({ open: null, others: [{ creditor: 'Énergies Rhône', invoices: 1 }] });
    expect((await detail('manager', elsewhere.id)).otherClaims).toEqual([]);
    const again = await open('manager', { number });
    expect((await detail('manager', again.id)).otherClaims).toEqual([{ creditor: 'Énergies Rhône', invoices: 1, amount: 486_000 }]);
    expect((await check()).others).toHaveLength(1);
  });

  it('is a creditor or a colleague who has left', async () => {
    const { creditorId, mandateId } = await alone();
    const { id } = await open('manager');
    await rows("UPDATE creditors SET status = 'ENDED' WHERE id = $1", [creditorId]);
    await rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE id = $1", [test.s.officerB]);
    try {
      const { creditors, officers } = caseChoices.parse((await call('manager', 'GET', '/choices')).body);
      expect(creditors.map((one) => one.id)).not.toContain(creditorId);
      expect(officers.map((officer) => officer.id)).toContain(test.s.officerA);
      for (const left of [test.s.officerB, test.s.manager]) expect(officers.map((officer) => officer.id)).not.toContain(left);
      expect((await call('manager', 'POST', '', opening({ creditorId, mandateId }))).status).toBe(404);
      expect(await call('director', 'POST', '/assign', { ids: [id], officerId: test.s.officerB })).toMatchObject({
        status: 422,
        body: { code: 'INVALID_OFFICER' },
      });
    } finally {
      await rows("UPDATE users SET status = 'ACTIVE', disabled_at = NULL WHERE id = $1", [test.s.officerB]);
    }
  });

  it('is a coordinate that nobody has verified', async () => {
    const { id } = await open('manager');
    await call('manager', 'POST', `/${id}/coordinates`, { kind: 'PHONE', label: 'x', value: '06 00 00 00 01', primary: false, replaces: null, source: 'CALL' });
    const { contacts } = await detail('manager', id);
    expect(contacts).toHaveLength(3);
    expect(contacts.some((contact) => contact.verified)).toBe(false);
  });
});

describe('what is written of a case', () => {
  const trace = async (id: string) => ({
    audit: (await rows<{ action: string }>('SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at, ctid', [id])).map((row) => row.action),
    history: (await rows<{ kind: string }>('SELECT kind FROM case_events WHERE case_id = $1 ORDER BY occurred_at, ctid', [id])).map((row) => row.kind),
  });
  const phone = (value: string, some: object = {}) => ({ kind: 'PHONE', label: 'Mobile', value, primary: false, replaces: null, source: 'CALL', ...some });
  const add = (id: string, body: object) => call('manager', 'POST', `/${id}/coordinates`, body);
  const contacts = (id: string) =>
    rows<{ id: string; kind: string; status: string; is_primary: boolean; invalidated_at: Date | null; value_normalized: string }>(
      'SELECT id, kind, status, is_primary, invalidated_at, value_normalized FROM case_contacts WHERE case_id = $1 ORDER BY created_at, kind',
      [id],
    );
  const last = async (id: string) =>
    (await rows<{ what: string }>('SELECT what FROM case_contact_events WHERE contact_id = $1 ORDER BY occurred_at DESC LIMIT 1', [id]))[0]!.what;

  it('opens it with its code, its legal form, its year and coordinates that are only said', async () => {
    const { id, reference } = await open('manager', { legalForm: '5710', externalReference: 'REF-ZZ-9' });
    expect(reference.slice(4, 8)).toBe(dayOf(new Date()).slice(0, 4));
    expect(
      await rows(
        'SELECT d.legal_form_code, d.legal_form_source, a.generated_by FROM cases c JOIN debtors d ON d.id = c.debtor_id JOIN debtor_access_codes a ON a.debtor_id = d.id WHERE c.id = $1',
        [id],
      ),
    ).toEqual([{ legal_form_code: '5710', legal_form_source: 'STAFF', generated_by: test.s.manager }]);
    expect((await contacts(id)).map(({ status, value_normalized }) => [status, value_normalized]).sort()).toEqual([
      ['UNVERIFIED', '0476000021'],
      ['UNVERIFIED', 'compta@exemple.test'],
    ]);
    expect(await ids('manager', 'ref-zz-9')).toEqual([id]);
    // Announced already: the first letter is no longer to be sent.
    expect((await detail('officerA', test.s.cases.ofA)).nextAction).toBe('—');
  });

  it('refuses a reference that is taken, without speaking of another case', async () => {
    const [drawn] = await rows<{ reference: string }>(
      "SELECT 'LGR-' || year || '-' || lpad((last_value + 1)::text, 5, '0') AS reference FROM number_sequences WHERE kind = 'CASE'",
    );
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'X') RETURNING id");
    await rows('INSERT INTO cases (reference, creditor_id, debtor_id) VALUES ($1, $2, $3)', [drawn!.reference, creditor.id, debtor!.id]);
    expect(await call('manager', 'POST', '', opening())).toMatchObject({ status: 409, body: { code: 'CONFLICT' } });
    await rows('DELETE FROM cases WHERE reference = $1', [drawn!.reference]);
  });

  it('adds invoices to it, never to one that is lost', async () => {
    const { id } = await open('manager', { invoices: [invoice({ number: 'ABC-1' })] });
    const more = (number: string, version: number) => ({ version, invoices: [invoice({ number })], expected: { principal: 486_000, invoices: 1 } });
    expect((await call('manager', 'POST', `/${id}/invoices`, more('ABC-1', 1))).status).toBe(204);
    expect((await call('manager', 'POST', `/${id}/invoices`, more('ABC-2', 2))).status).toBe(204);
    expect(await trace(id)).toEqual({
      audit: ['CASE_OPENED', 'CASE_INVOICES_ADDED', 'CASE_INVOICES_ADDED'],
      history: ['CASE_OPENED', 'INVOICES_RENUMBERED', 'INVOICES_ADDED', 'INVOICES_ADDED'],
    });
    await rows("UPDATE cases SET status = 'LOST', closed_on = current_date WHERE id = $1", [id]);
    expect(await call('manager', 'POST', `/${id}/invoices`, more('ABC-3', 3))).toMatchObject({ status: 409, body: { code: 'CASE_CLOSED' } });
  });

  it('draws the number of an invoice left empty, and of one this creditor already has in another case (06/12/2026)', async () => {
    const first = await open('manager', { invoices: [invoice({ number: 'DUP-1' })] });
    const second = await open('manager', {
      invoices: [invoice({ number: '' }), invoice({ number: 'dup-1', externalRef: 'CLI-9' }), invoice({ number: 'NEW-1' }), invoice({ number: 'new-1' })],
    });
    const { reference } = await detail('manager', second.id);
    const byNumber = (a: { number: string }, b: { number: string }) => (a.number < b.number ? -1 : 1);
    expect((await rows<{ number: string }>('SELECT number, external_ref FROM case_invoices WHERE case_id = $1', [second.id])).sort(byNumber)).toEqual(
      [
        { number: `${reference}-F1`, external_ref: null },
        { number: `${reference}-F2`, external_ref: 'CLI-9 · dup-1' },
        { number: `${reference}-F3`, external_ref: 'new-1' },
        { number: 'NEW-1', external_ref: null },
      ].sort(byNumber),
    );
    expect(await rows('SELECT number FROM case_invoices WHERE case_id = $1', [first.id])).toEqual([{ number: 'DUP-1' }]);
  });

  it('gives it once, however many times it is named', async () => {
    const { id } = await open('manager');
    expect((await call('director', 'POST', '/assign', { ids: [id, id], officerId: test.s.officerA })).status).toBe(204);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'CASES_ASSIGNED' ORDER BY occurred_at DESC LIMIT 1")).toEqual([
      { params: { count: 1, officer: test.s.officerA } },
    ]);
  });

  it('says what was done to a coordinate', async () => {
    const { id } = await open('manager', { contacts: [{ kind: 'PHONE', label: 'x', value: '04 76 00 00 21', primary: true }] });
    expect((await add(id, phone('04 76 00 00 22'))).status).toBe(204);
    const [first, second] = await contacts(id);
    const change = (body: object, of = second!.id) => call('manager', 'PUT', `/${id}/coordinates/${of}`, body);
    for (const [body, what] of [
      [{ status: 'VERIFIED' }, 'VERIFIED'],
      [{ status: 'INVALID' }, 'INVALIDATED'],
      // It was right after all: put right, not merely changed.
      [{ status: 'VERIFIED' }, 'RESTORED'],
      [{ status: 'VERIFIED' }, 'CHANGED'],
      [{ primary: true }, 'MADE_PRIMARY'],
      [{ primary: false }, 'CHANGED'],
    ] as const) {
      expect((await change(body)).status).toBe(204);
      expect(await last(second!.id), JSON.stringify(body)).toBe(what);
    }
    expect((await change({ primary: true }, first!.id)).status).toBe(204);
    expect((await change({ primary: true })).status).toBe(204);
    expect(await contacts(id)).toMatchObject([
      { is_primary: false, invalidated_at: null },
      { status: 'VERIFIED', is_primary: true, invalidated_at: null },
    ]);
    const { audit, history } = await trace(id);
    expect(history).toEqual(['CASE_OPENED', 'CONTACT_ADDED']);
    expect(audit).toEqual(['CASE_OPENED', 'CONTACT_ADDED', ...Array.from({ length: 8 }, () => 'CONTACT_CHANGED')]);
  });

  it('says that an address the application marked as wrong after a bounce is put right, in the history of the case too', async () => {
    const { id } = await open('manager');
    const address = (await contacts(id)).find((contact) => contact.kind === 'EMAIL')!;
    // As the worker does after a permanent bounce (question 224).
    await rows("UPDATE case_contacts SET status = 'INVALID', is_primary = false, invalidated_at = now() WHERE id = $1", [address.id]);
    await rows(
      "INSERT INTO case_contact_events (case_id, creditor_id, contact_id, actor_id, actor_label, what) SELECT case_id, creditor_id, id, NULL, 'Application', 'INVALIDATED' FROM case_contacts WHERE id = $1",
      [address.id],
    );
    expect((await call('manager', 'PUT', `/${id}/coordinates/${address.id}`, { status: 'VERIFIED' })).status).toBe(204);
    expect(await last(address.id)).toBe('RESTORED');
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'CONTACT_RESTORED'", [id])).toEqual([
      { title: 'Adresse e-mail rétablie', detail: null },
    ]);
    expect((await trace(id)).audit.at(-1)).toBe('CONTACT_CHANGED');
  });

  it('reads a coordinate only once a bounce that is marking it as wrong has ended, and says it is put right', async () => {
    const { id } = await open('manager');
    const address = (await contacts(id)).find((contact) => contact.kind === 'EMAIL')!;
    const database = new Database(test.database.url('app'));
    const manager = { kind: 'staff', userId: test.s.manager, role: 'COLLECTION_MANAGER', delegations: [] } as const;
    try {
      let changed: ReturnType<typeof call> | undefined;
      // As the worker holds it while it marks it as wrong: the coordinate only, not the case.
      await database.run(manager, async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM case_contacts WHERE id = ${address.id}::uuid FOR NO KEY UPDATE`;
        // Read as valid on the sheet just before: the colleague confirms it.
        changed = call('manager', 'PUT', `/${id}/coordinates/${address.id}`, { status: 'VERIFIED' });
        await vi.waitFor(
          async () =>
            expect(
              await rows(
                "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FROM case_contacts%'",
              ),
            ).toHaveLength(1),
          { timeout: 10_000, interval: 50 },
        );
        await tx.$executeRaw`UPDATE case_contacts SET status = 'INVALID', is_primary = false, invalidated_at = now() WHERE id = ${address.id}::uuid`;
      });
      expect((await changed)?.status).toBe(204);
    } finally {
      await database.close();
    }
    expect(await last(address.id)).toBe('RESTORED');
    expect((await contacts(id)).find((contact) => contact.id === address.id)).toMatchObject({ status: 'VERIFIED', invalidated_at: null });
  });

  it('keeps the main address when the main number changes', async () => {
    const { id } = await open('manager');
    const main = async (kind: string) =>
      (await contacts(id)).filter((contact) => contact.kind === kind && contact.is_primary).map((contact) => contact.value_normalized);
    expect((await add(id, phone('06 00 00 00 01', { primary: true }))).status).toBe(204);
    expect([await main('EMAIL'), await main('PHONE')]).toEqual([['compta@exemple.test'], ['0600000001']]);
    const former = (await contacts(id)).find((contact) => contact.value_normalized === '0476000021')!;
    expect((await call('manager', 'PUT', `/${id}/coordinates/${former.id}`, { primary: true })).status).toBe(204);
    expect([await main('EMAIL'), await main('PHONE')]).toEqual([['compta@exemple.test'], ['0476000021']]);
  });

  it('takes back a replaced coordinate as it was, replaced by nothing', async () => {
    const { id } = await open('manager');
    const number = (await contacts(id)).find((contact) => contact.kind === 'PHONE')!;
    expect((await add(id, phone('06 00 00 00 77', { replaces: number.id }))).status).toBe(204);
    const state = async () => rows('SELECT status, replaced_by_id IS NOT NULL AS replaced FROM case_contacts WHERE id = $1', [number.id]);
    expect(await state()).toEqual([{ status: 'INVALID', replaced: true }]);
    expect((await call('manager', 'PUT', `/${id}/coordinates/${number.id}`, { status: 'VERIFIED' })).status).toBe(204);
    expect(await state()).toEqual([{ status: 'VERIFIED', replaced: false }]);
    await expect(rows('UPDATE case_contacts SET replaced_by_id = id WHERE id = $1', [number.id])).rejects.toThrow(/case_contacts_replaced/u);
  });

  it('replaces a coordinate by one of its kind, and takes back one that was set aside', async () => {
    const { id } = await open('manager');
    const email = (value: string) => ({ ...phone(value), kind: 'EMAIL' });
    expect(await add(id, email('COMPTA@exemple.test'))).toMatchObject({ status: 409, body: { code: 'COORDINATE_EXISTS' } });
    const [address, number] = (await contacts(id)).sort((left, right) => left.kind.localeCompare(right.kind));
    expect(address!.kind).toBe('EMAIL');
    expect(await add(id, phone('06 00 00 00 01', { replaces: address!.id }))).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    // The same number, under another label.
    expect((await add(id, phone('04 76 00 00 21', { replaces: number!.id, label: 'Atelier' }))).status).toBe(204);
    const current = (await contacts(id)).find((contact) => contact.value_normalized === '0476000021' && contact.status === 'NEW')!;
    expect((await call('manager', 'PUT', `/${id}/coordinates/${current.id}`, { status: 'INVALID' })).status).toBe(204);
    expect((await add(id, phone('04 76 00 00 21'))).status).toBe(204);
    // Two of the same value are never valid together.
    expect((await call('manager', 'PUT', `/${id}/coordinates/${current.id}`, { status: 'VERIFIED' })).status).toBe(409);
  });
});

describe('PostgreSQL itself', () => {
  type Work = (tx: Transaction) => Promise<unknown>;
  const ROLES = {
    director: 'DIRECTOR',
    manager: 'COLLECTION_MANAGER',
    officerA: 'CLAIMS_OFFICER',
    officerB: 'CLAIMS_OFFICER',
    developer: 'DEVELOPER',
  } as const;
  type As = keyof typeof ROLES;
  /** What it answers, or the code of its refusal. */
  const answer = (as: As, work: Work) =>
    test.pool
      .run({ kind: 'staff', userId: test.s[as], role: ROLES[as], delegations: [] }, work)
      .catch((error: unknown) => databaseCode(error) ?? String(error));
  let reference = 70_000;
  const insert = async (as: As, some: { officerId?: string | null; status?: string; createdBy?: string } = {}) => {
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'X') RETURNING id");
    const { officerId = test.s[as], status = 'NEW', createdBy = test.s[as] } = some;
    return answer(
      as,
      (tx) => tx.$executeRaw`INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status, created_by)
        VALUES (${`LGR-2026-${(reference += 1)}`}, ${creditor.id}::uuid, ${debtor!.id}::uuid, ${officerId}::uuid, ${status}::case_status, ${createdBy}::uuid)`,
    );
  };

  it('lets the Director, the Developer and the manager open a new case, for themselves or for nobody', async () => {
    const { director, officerA } = test.s;
    for (const as of ['director', 'developer', 'manager'] as const) {
      expect(await insert(as), as).toBe(1);
      expect(await insert(as, { officerId: officerA }), as).toBe('42501');
      expect(await insert(as, { status: 'REMINDER' }), as).toBe('42501');
      expect(await insert(as, { createdBy: officerA }), as).toBe('42501');
    }
    expect(await insert('director', { officerId: null })).toBe('42501');
    expect(await insert('manager', { officerId: null })).toBe(1);
    expect(await insert('manager', { officerId: director })).toBe('42501');
    expect(await insert('officerA'), 'officerA').toBe('42501');
  });

  it('names no debtor for anyone else, and never an individual with a number', async () => {
    const debtor =
      (kind: string, number: string | null): Work =>
      (tx) =>
        tx.$queryRaw`SELECT app.open_debtor(${kind}::debtor_kind, 'X', ${number}, NULL)`;
    expect(await answer('officerA', debtor('COMPANY', siren()))).toBe('42501');
    // The Developer, as the Director (19/12/2026).
    expect(await answer('developer', debtor('COMPANY', siren()))).toHaveLength(1);
    for (const [kind, number] of [
      ['INDIVIDUAL', siren()],
      ['COMPANY', null],
    ] as const)
      expect(await answer('manager', debtor(kind, number)), kind).toBe('42501');
    expect(await answer('manager', debtor('INDIVIDUAL', null))).toHaveLength(1);
  });

  it('writes and shows the history of a coordinate to whoever acts on its case, or reads it', async () => {
    const { id } = await open('manager');
    const [contact] = await rows<{ id: string }>('SELECT id FROM case_contacts WHERE case_id = $1', [id]);
    const note: Work = (tx) => tx.$executeRaw`SELECT app.note_contact(${contact!.id}::uuid, 'VERIFIED')`;
    for (const as of ['director', 'officerA'] as const) expect(await answer(as, note), as).toBe('42501');
    const seen: Work = (tx) => tx.caseContactEvent.count({ where: { caseId: id } });
    expect([await answer('director', seen), await answer('manager', seen), await answer('officerA', seen), await answer('developer', seen)]).toEqual([
      2, 2, 0, 2,
    ]);
    // The Developer acts on the manager's case in his own name (19/12/2026).
    expect(await answer('developer', note)).toBe(1);
    for (const statement of ["UPDATE case_contact_events SET what = 'CHANGED'", 'DELETE FROM case_contact_events'])
      await expect(rows(statement)).rejects.toThrow();
  });

  it('adds nothing to the case of someone else', async () => {
    const { id } = await open('manager');
    for (const as of ['director', 'officerA', 'developer'] as const) {
      expect(
        await answer(as, (tx) =>
          tx.caseInvoice.create({
            data: { caseId: id, creditorId: creditor.id, number: 'X', issuedOn: new Date(), dueOn: new Date(), claimedCents: 1, principalCents: 1 },
            select: { id: true },
          }),
        ),
        as,
      ).toBe('42501');
      expect(
        await answer(as, (tx) =>
          tx.caseContact.create({
            data: { caseId: id, creditorId: creditor.id, kind: 'PHONE', label: 'x', value: '06 00 00 00 01', valueNormalized: '0600000001', source: 'CALL' },
            select: { id: true },
          }),
        ),
        as,
      ).toBe('42501');
    }
  });

  const INVOICE =
    'INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents, principal_paid_cents) VALUES ($1, $2,';
  const CONTACT =
    'INSERT INTO case_contacts (case_id, creditor_id, kind, label, source, value, value_normalized, status, is_primary, invalidated_at) VALUES ($1, $2,';
  it.each([
    ['an invoice due before its issue', `${INVOICE} 'X', '2026-02-01', '2026-01-31', 100, 100, 0)`, 'case_invoices_dates'],
    ['more left than claimed', `${INVOICE} 'X', '2026-01-01', '2026-02-01', 100, 101, 0)`, 'case_invoices_principal'],
    ['an invoice of nothing', `${INVOICE} 'X', '2026-01-01', '2026-02-01', 100, 0, 0)`, 'case_invoices_principal'],
    ['more paid than left', `${INVOICE} 'X', '2026-01-01', '2026-02-01', 100, 100, 101)`, 'case_invoices_paid'],
    [
      'the same invoice twice',
      `${INVOICE} 'X', '2026-01-01', '2026-02-01', 1, 1, 0), ($1, $2, 'X', '2026-01-01', '2026-02-01', 1, 1, 0)`,
      'case_invoices_case_id_number_key',
    ],
    ['a wrong coordinate without its day', `${CONTACT} 'PHONE', 'x', 'CALL', '0600000001', '0600000001', 'INVALID', false, NULL)`, 'case_contacts_invalid'],
    [
      'a wrong coordinate that is the main one',
      `${CONTACT} 'PHONE', 'x', 'CALL', '0600000001', '0600000001', 'INVALID', true, now())`,
      'case_contacts_invalid',
    ],
    [
      'two main numbers',
      `${CONTACT} 'PHONE', 'x', 'CALL', '0600000001', '0600000001', 'NEW', true, NULL), ($1, $2, 'PHONE', 'x', 'CALL', '0600000002', '0600000002', 'NEW', true, NULL)`,
      'case_contacts_primary',
    ],
    [
      'the same number twice',
      `${CONTACT} 'PHONE', 'x', 'CALL', '06 00 00 00 01', '0600000001', 'NEW', false, NULL), ($1, $2, 'PHONE', 'x', 'CALL', '0600000001', '0600000001', 'NEW', false, NULL)`,
      'case_contacts_value',
    ],
    [
      'the mandate of another creditor',
      'UPDATE cases SET mandate_id = (SELECT id FROM mandates WHERE creditor_id <> $2 LIMIT 1) WHERE id = $1',
      'cases_mandate_id_creditor_id_fkey',
    ],
    [
      'a coordinate replaced by that of another case',
      // Wrong, as a replaced one is: what is left to refuse is the case.
      "UPDATE case_contacts SET replaced_by_id = (SELECT id FROM case_contacts WHERE case_id <> $1 LIMIT 1), status = 'INVALID', invalidated_at = now(), is_primary = false WHERE case_id = $1 AND creditor_id = $2",
      'case_contacts_replaced_by_id_case_id_fkey',
    ],
  ])('holds no such line: %s', async (what, statement, constraint) => {
    const elsewhere = await open('manager');
    expect(elsewhere.id).toBeTruthy();
    const { id } = await open('manager', { contacts: what.includes('replaced') ? opening().contacts : [] });
    await expect(rows(statement, [id, creditor.id])).rejects.toThrow(constraint);
  });
});

describe('the debtor, corrected (question 138)', () => {
  it('by the Director and the manager, in all its cases, noted and audited; never by an officer', async () => {
    const number = siren();
    const elsewhere = async () => {
      const creditorId = await newCreditor('Créancier Arnol');
      return { creditorId, mandateId: await withMandate(creditorId) };
    };
    const mine = await open('manager', { number, name: 'Menuiserie Arnol' });
    // Another case of the same debtor, for another creditor, held by an officer.
    const theirs = await open('manager', { number, name: 'Menuiserie Arnol', toMe: false, ...(await elsewhere()) });
    await rows('UPDATE cases SET officer_id = $2 WHERE id = $1', [theirs.id, test.s.officerA]);
    const correct = (as: string, id: string, body: object) => call(as, 'PUT', `/${id}/debtor`, body);
    expect((await detail('manager', mine.id)).correctable).toMatchObject({ name: 'Menuiserie Arnol', kind: 'COMPANY', hasSiren: true });
    expect((await detail('officerA', theirs.id)).correctable).toBeNull();
    // The Developer corrects it too, in his own name (19/12/2026: below).
    for (const as of ['officerA']) expect((await correct(as, theirs.id, { kind: 'COMPANY', name: 'X', seen: 'Menuiserie Arnol' })).status, as).toBe(403);
    // A debtor with a SIREN is never an individual; the name shown must be the one known.
    expect((await correct('manager', mine.id, { kind: 'INDIVIDUAL', name: 'Menuiserie Arnal', seen: 'Menuiserie Arnol' })).status).toBe(422);
    expect((await correct('manager', mine.id, { kind: 'COMPANY', name: 'Menuiserie Arnal', seen: 'Autre nom' })).body).toEqual({ code: 'CHANGED' });
    expect((await correct('manager', mine.id, { kind: 'SOLE_TRADER', name: ' Menuiserie Arnal ', seen: 'Menuiserie Arnol' })).status).toBe(204);
    expect(await rows('SELECT d.name, d.kind FROM cases c JOIN debtors d ON d.id = c.debtor_id WHERE c.id = ANY($1::uuid[])', [[mine.id, theirs.id]])).toEqual([
      { name: 'Menuiserie Arnal', kind: 'SOLE_TRADER' },
      { name: 'Menuiserie Arnal', kind: 'SOLE_TRADER' },
    ]);
    // Noted in every case of the debtor, kept from the creditor: by its author where it was done, by « Legarec » elsewhere.
    const noted = await rows<{ case_id: string; detail: string; visible_to_creditor: boolean; actor_label: string }>(
      "SELECT case_id, detail, visible_to_creditor, actor_label FROM case_events WHERE kind = 'DEBTOR_CORRECTED' AND case_id = ANY($1::uuid[])",
      [[mine.id, theirs.id]],
    );
    expect(noted).toHaveLength(2);
    expect(noted.every((row) => row.detail === 'Ancien nom : Menuiserie Arnol' && !row.visible_to_creditor)).toBe(true);
    expect(noted.find((row) => row.case_id === theirs.id)!.actor_label).toBe('Legarec');
    // Audited on the debtor, without its name.
    const [{ debtor_id: debtorId }] = (await rows<{ debtor_id: string }>('SELECT debtor_id FROM cases WHERE id = $1', [mine.id])) as [{ debtor_id: string }];
    expect(await rows("SELECT entity_type, params FROM audit_log WHERE action = 'DEBTOR_CORRECTED' AND entity_id = $1", [debtorId])).toEqual([
      { entity_type: 'debtor', params: {} },
    ]);
    // The next opening with that name is no longer refused.
    await open('manager', { number, name: 'Menuiserie Arnal', kind: 'SOLE_TRADER', ...(await elsewhere()) });
    // The Director changes nothing from a case of someone else; from one of theirs, yes.
    expect((await detail('director', theirs.id)).correctable).toBeNull();
    expect((await correct('director', theirs.id, { kind: 'SOLE_TRADER', name: 'Menuiserie Arnal Fils', seen: 'Menuiserie Arnal' })).status).toBe(403);
    await rows('UPDATE cases SET officer_id = $2 WHERE id = $1', [theirs.id, test.s.director]);
    expect((await correct('director', theirs.id, { kind: 'SOLE_TRADER', name: 'Menuiserie Arnal Fils', seen: 'Menuiserie Arnal' })).status).toBe(204);
    // Never from a forgotten case.
    await rows('UPDATE cases SET anonymized_at = now() WHERE id = $1', [mine.id]);
    expect((await detail('manager', mine.id)).correctable).toBeNull();
    expect((await correct('manager', mine.id, { kind: 'SOLE_TRADER', name: 'X', seen: 'Menuiserie Arnal Fils' })).status).toBe(403);
  });

  it('from a case one reads only, and holds by PostgreSQL itself', async () => {
    const { s } = test;
    expect((await call('manager', 'PUT', `/${s.cases.ofDirector}/debtor`, { kind: 'COMPANY', name: 'X', seen: 'X' })).status).toBe(404);
    const database = new Database(test.database.url('app'));
    const officer = { kind: 'staff', userId: s.officerA, role: 'CLAIMS_OFFICER', delegations: [] } as const;
    try {
      await expect(
        database.run(officer, (tx) => tx.$queryRaw`SELECT app.correct_debtor(${s.cases.ofA}::uuid, 'COMPANY'::debtor_kind, 'X', 'X')`),
      ).rejects.toThrow(/42501|refused/u);
      await expect(database.run(officer, (tx) => tx.$executeRaw`UPDATE debtors SET name = 'X'`)).rejects.toThrow(/permission denied/u);
    } finally {
      await database.close();
    }
  });

  it('changes the SIRET, the address and the person to speak to of the case, audited; a SIRET of another company is refused (06/12/2026)', async () => {
    const number = siren();
    const mine = await open('manager', { number, name: 'Menuiserie Siret' });
    const siret = Array.from({ length: 100 }, (_, n) => `${number}${String(n).padStart(5, '0')}`).find((value) => isValidSiret(value))!;
    const change = (as: string, body: object) => call(as, 'PUT', `/${mine.id}/debtor-details`, body);
    const body = { siret, address: '3 quai Perrache', postalCode: '69002', city: 'Lyon', contactName: 'Paul Ferrand', contactTitle: 'Gérant' };
    expect((await change('manager', body)).status).toBe(204);
    expect((await detail('manager', mine.id)).correctable?.details).toEqual({ ...body });
    expect((await detail('manager', mine.id)).mainContact).toMatchObject({ name: 'Paul Ferrand', address: '3 quai Perrache, 69002 Lyon' });
    expect(await rows("SELECT 1 FROM audit_log WHERE action = 'DEBTOR_DETAILS_CHANGED' AND entity_id = $1", [mine.id])).toHaveLength(1);
    // The SIRET of another company: refused, nothing changes.
    const other = siren();
    const foreign = Array.from({ length: 100 }, (_, n) => `${other}${String(n).padStart(5, '0')}`).find((value) => isValidSiret(value))!;
    expect((await change('manager', { ...body, siret: foreign, city: 'Paris' })).body).toEqual({ code: 'INVALID', fields: ['siret'] });
    expect((await detail('manager', mine.id)).correctable?.details.city).toBe('Lyon');
    // Never by an officer, nor by the Director from a case of someone else.
    expect((await change('officerA', body)).status).toBe(403);
    expect((await change('director', body)).status).toBe(403);
  });
});

describe('the debtor corrected by the Developer in his own name (question 410, 19/12/2026)', () => {
  /** The Developer straight in the database, as the API runs him: without any delegation. */
  const asDeveloper = <T>(work: (tx: Transaction) => Promise<T>) =>
    test.pool
      .run({ kind: 'staff', userId: test.s.developer, role: 'DEVELOPER', delegations: [] }, work)
      .catch((error: unknown) => databaseCode(error) ?? String(error));
  const siretOf = (number: string) => Array.from({ length: 100 }, (_, n) => `${number}${String(n).padStart(5, '0')}`).find((value) => isValidSiret(value))!;
  const details = (siret: string, city = 'Lyon') => ({ siret, address: '3 quai Perrache', postalCode: '69002', city, contactName: '', contactTitle: '' });
  /** A case of `officer`, whose last letter came back: its address is to check. */
  const held = async (officer: string, name: string) => {
    const number = siren();
    const made = await open('manager', { number, name, toMe: false });
    const returned = randomUUID();
    await rows('UPDATE cases SET officer_id = $2, address_check_since = now(), address_check_sending = $3 WHERE id = $1', [made.id, officer, returned]);
    return { id: made.id, number, returned };
  };
  /** « Modifier le débiteur » (name, then details) and « Confirmer l'adresse »; a new address would lift the check by itself. */
  const tries = async (as: string, made: { id: string; number: string; returned: string }, name: string) => [
    (await call(as, 'PUT', `/${made.id}/debtor`, { kind: 'COMPANY', name: `${name} SAS`, seen: name })).status,
    (await call(as, 'POST', `/${made.id}/address/confirm`, { sending: made.returned })).status,
    (await call(as, 'PUT', `/${made.id}/debtor-details`, details(siretOf(made.number), 'Paris'))).status,
  ];

  it('corrects it, changes its details and confirms its address, on a case of an officer and of the manager, in his own name', async () => {
    for (const [officer, reader] of [
      [test.s.officerA, 'officerA'],
      [test.s.manager, 'manager'],
    ] as const) {
      const name = reader === 'officerA' ? 'Charpentes Morin' : 'Charpentes Roux';
      const made = await held(officer, name);
      expect((await detail('developer', made.id)).correctable).toMatchObject({ name, kind: 'COMPANY', hasSiren: true });
      expect(await tries('developer', made, name)).toEqual([204, 204, 204]);
      expect(
        await rows('SELECT d.name, c.debtor_city, c.address_check_since FROM cases c JOIN debtors d ON d.id = c.debtor_id WHERE c.id = $1', [made.id]),
      ).toEqual([{ name: `${name} SAS`, debtor_city: 'Paris', address_check_since: null }]);
      const done = ['DEBTOR_CORRECTED', 'ADDRESS_CONFIRMED', 'DEBTOR_DETAILS_CHANGED'];
      expect(
        await rows('SELECT kind, actor_id, on_behalf_of_id FROM case_events WHERE case_id = $1 AND kind = ANY($2::text[]) ORDER BY occurred_at, id', [
          made.id,
          done,
        ]),
      ).toEqual(done.map((kind) => ({ kind, actor_id: test.s.developer, on_behalf_of_id: null })));
      const [{ debtor_id: debtorId }] = (await rows<{ debtor_id: string }>('SELECT debtor_id FROM cases WHERE id = $1', [made.id])) as [{ debtor_id: string }];
      expect(
        await rows('SELECT action, on_behalf_of_id FROM audit_log WHERE entity_id = ANY($1::uuid[]) AND actor_id = $2 ORDER BY occurred_at, id', [
          [made.id, debtorId],
          test.s.developer,
        ]),
      ).toEqual(['DEBTOR_CORRECTED', 'DEBTOR_ADDRESS_CONFIRMED', 'DEBTOR_DETAILS_CHANGED'].map((action) => ({ action, on_behalf_of_id: null })));
      // The history of the case shows his name alone.
      expect((await detail(reader, made.id)).history.map((entry) => [entry.title, entry.actor, entry.onBehalfOf])).toEqual(
        expect.arrayContaining([
          ['Débiteur corrigé', 'Devon Test', null],
          ['Coordonnées du débiteur modifiées', 'Devon Test', null],
          ['Adresse confirmée', 'Devon Test', null],
        ]),
      );
    }
  });

  it('needs no delegation, and corrects a case of a Director too, by the API and by PostgreSQL (19/12/2026, « sans limite »)', async () => {
    const name = 'Charpentes Vidal';
    const made = await held(test.s.officerA, name);
    // Without any delegation, the Developer reads it and may correct it (19/12/2026).
    expect((await detail('developerAlone', made.id)).correctable).toMatchObject({ name, kind: 'COMPANY', hasSiren: true });
    // A case of a Director: corrected as well, in his own name.
    const theirs = await held(test.s.director, 'Charpentes Lagarde');
    expect((await detail('developer', theirs.id)).correctable).toMatchObject({ name: 'Charpentes Lagarde', kind: 'COMPANY', hasSiren: true });
    expect(await tries('developer', theirs, 'Charpentes Lagarde')).toEqual([204, 204, 204]);
    // PostgreSQL lets him too.
    const other = await held(test.s.director, 'Charpentes Bouvier');
    expect(await asDeveloper((tx) => tx.$queryRaw`SELECT app.confirm_debtor_address(${other.id}::uuid, ${other.returned}::uuid) AS done`)).toEqual([
      { done: 'DONE' },
    ]);
    // On the officer's case, without any delegation: done.
    expect(await tries('developerAlone', made, name)).toEqual([204, 204, 204]);
    expect(
      await rows(
        'SELECT d.name, c.debtor_city, c.address_check_since IS NOT NULL AS to_check FROM cases c JOIN debtors d ON d.id = c.debtor_id WHERE c.id = ANY($1::uuid[]) ORDER BY d.name',
        [[made.id, theirs.id, other.id]],
      ),
    ).toEqual([
      { name: 'Charpentes Bouvier', debtor_city: 'Voiron', to_check: false },
      { name: 'Charpentes Lagarde SAS', debtor_city: 'Paris', to_check: false },
      { name: 'Charpentes Vidal SAS', debtor_city: 'Paris', to_check: false },
    ]);
    expect(
      await rows(
        "SELECT DISTINCT actor_id, on_behalf_of_id FROM case_events WHERE case_id = ANY($1::uuid[]) AND kind IN ('DEBTOR_CORRECTED', 'DEBTOR_DETAILS_CHANGED', 'ADDRESS_CONFIRMED')",
        [[made.id, theirs.id, other.id]],
      ),
    ).toEqual([{ actor_id: test.s.developer, on_behalf_of_id: null }]);
  });
});

describe('a note of the team', () => {
  it('is written by whoever acts on the case, kept from the creditor, audited without its text', async () => {
    const { s } = test;
    expect((await call('officerA', 'POST', `/${s.cases.ofA}/notes`, { text: 'Rappeler après le 5.' })).status).toBe(204);
    expect(await rows("SELECT title, detail, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'CASE_NOTE'", [s.cases.ofA])).toEqual([
      { title: 'Note', detail: 'Rappeler après le 5.', visible_to_creditor: false },
    ]);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'CASE_NOTE_ADDED' AND entity_id = $1", [s.cases.ofA])).toEqual([{ params: {} }]);
    expect((await call('officerB', 'POST', `/${s.cases.ofA}/notes`, { text: 'x' })).status).toBe(404);
    expect((await call('director', 'POST', `/${s.cases.ofA}/notes`, { text: 'x' })).status).toBe(403);
    expect((await call('officerA', 'POST', `/${s.cases.ofA}/notes`, { text: ' ' })).status).toBe(422);
    expect((await call('officerA', 'POST', `/${s.cases.ofA}/notes`, { text: 'x'.repeat(5001) })).status).toBe(422);
  });

  it('is written for the creditor too when it is said so, without the access code of the debtor (21/12/2026)', async () => {
    const { s } = test;
    const { code } = (await call('officerA', 'GET', `/${s.cases.ofA}/access-code`)).body as { code: string };
    const text = `Règlement annoncé sous huit jours. ${code}`;
    expect((await call('officerA', 'POST', `/${s.cases.ofA}/notes`, { text, visibleToCreditor: true })).status).toBe(204);
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'CASE_NOTE' AND visible_to_creditor", [s.cases.ofA])).toEqual([
      { title: 'Note visible du créancier', detail: 'Règlement annoncé sous huit jours. ••••' },
    ]);
    // In the space of its creditor, under the name of the firm; the note kept in the team is not there.
    const portal = await test.call('GET', '/partner/portal/cases', { as: 'partnerA' });
    expect(portal.status, JSON.stringify(portal.body)).toBe(200);
    const seen = JSON.stringify(portal.body);
    expect(seen).toContain('"title":"Note du cabinet"');
    expect(seen).toContain('Règlement annoncé sous huit jours. ••••');
    expect(seen).not.toContain('Rappeler après le 5.');
    expect(JSON.stringify((await test.call('GET', '/partner/portal/cases', { as: 'partnerB' })).body)).not.toContain('Règlement annoncé');
  });
});

describe('what Resend said of a case (question 226)', () => {
  it('shows the addresses the application marked as wrong, and where each e-mail reminder stands', async () => {
    const { id } = await open('manager');
    const email = async (value: string) =>
      (
        await rows<{ id: string }>(
          "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, is_primary) SELECT id, creditor_id, 'EMAIL', 'Dirigeant', $2, $2, 'CREDITOR', 'VERIFIED', false FROM cases WHERE id = $1 RETURNING id",
          [id, value],
        )
      )[0]!.id;
    /** A reminder of the level, as the worker leaves it, then what Resend said of it. */
    const sent = async (contact: string, level: number, day: number, status: string, facts = '') => {
      const [made] = await rows<{ id: string }>(
        `INSERT INTO sendings (case_id, creditor_id, channel, template, level, contact_id, created_by, created_at)
         SELECT c.id, c.creditor_id, 'EMAIL', 'FRIENDLY', $3, $2, $4, '2026-11-${day}T07:00:00Z' FROM cases c WHERE c.id = $1 RETURNING id`,
        [id, contact, level, test.s.manager],
      );
      if (status === 'QUEUED') return;
      if (status === 'FAILED') {
        await rows("UPDATE sendings SET status = 'FAILED', failure = 'REFUSED' WHERE id = $1", [made!.id]);
        return;
      }
      await rows("UPDATE sendings SET status = 'UNCERTAIN' WHERE id = $1", [made!.id]);
      if (status === 'SENT')
        await rows(
          `UPDATE sendings SET status = 'SENT', sent_at = created_at + interval '1 second', confirmed_at = created_at + interval '1 second'${facts ? `, ${facts}` : ''} WHERE id = $1`,
          [made!.id],
        );
    };
    const bounced = await email('dirigeant@rebonds.test');
    const touched = await email('direction@rebonds.test');
    const valid = await email('compta@rebonds.test');
    await sent(bounced, 1, 11, 'SENT', "undelivered_at = '2026-11-11T07:03:00Z', undelivered_reason = 'HARD_BOUNCE'");
    await sent(touched, 2, 12, 'SENT', "delivered_at = '2026-11-12T07:01:00Z', complained_at = '2026-11-13T08:00:00Z'");
    await sent(valid, 3, 13, 'SENT', "delivered_at = '2026-11-13T07:05:00Z'");
    await sent(valid, 3, 14, 'UNCERTAIN');
    await sent(valid, 3, 15, 'FAILED');
    // Marked as wrong by the application (question 224); the second one by a colleague afterwards.
    for (const [contact, by, label] of [
      [bounced, null, 'Application'],
      [touched, test.s.manager, 'Remi Test'],
    ] as const) {
      await rows("UPDATE case_contacts SET status = 'INVALID', is_primary = false, invalidated_at = '2026-11-14T08:00:00Z' WHERE id = $1", [contact]);
      await rows(
        "INSERT INTO case_contact_events (case_id, creditor_id, contact_id, actor_id, actor_label, what) SELECT case_id, creditor_id, id, $2, $3, 'INVALIDATED' FROM case_contacts WHERE id = $1",
        [contact, by, label],
      );
    }
    const seen = await detail('manager', id);
    expect(seen.invalidEmails).toEqual([{ id: bounced, value: 'dirigeant@rebonds.test', note: 'rebond Resend le 11/11', cause: 'BOUNCE' }]);
    expect(seen.contacts.map((contact) => contact.id)).not.toContain(bounced);
    const reminders = seen.exchanges.filter((item) => item.id.startsWith('sending-'));
    expect(reminders.map(({ title, text, delivery }) => ({ title, text, delivery }))).toEqual([
      { title: 'Relance n°3 par e-mail', text: 'Niveau 3 · Non envoyée', delivery: 'FAILED' },
      { title: 'Relance n°3 par e-mail', text: expect.stringContaining('Niveau 3 · Sans réponse de Resend') as string, delivery: 'UNCERTAIN' },
      { title: 'Relance n°3 par e-mail', text: 'Niveau 3 · distribuée le 13/11', delivery: 'DELIVERED' },
      { title: 'Relance n°2 par e-mail', text: 'Niveau 2 · signalée comme indésirable le 13/11', delivery: 'COMPLAINED' },
      { title: 'Relance n°1 par e-mail', text: 'Niveau 1 · adresse rejetée le 11/11', delivery: 'UNDELIVERED' },
    ]);
    // Neither the address nor the message on the line of a reminder.
    expect(JSON.stringify(reminders)).not.toMatch(/rebonds\.test|REFUSED/u);
    // Nobody else sees any of it.
    expect((await call('officerA', 'GET', `/${id}`)).status).toBe(403);
  });
});

describe('Hunter.io, removed (19/12/2026)', () => {
  it('erases its key, its settings and what waited for it, and keeps aside the addresses it had set aside', async () => {
    const { s } = test;
    const { id } = await open('manager');
    const [aside] = await rows<{ id: string }>(
      `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, email_check, email_checked_at, invalidated_at)
       SELECT id, creditor_id, 'EMAIL', 'Dirigeant', 'ancien@verifie.test', 'ancien@verifie.test', 'CREDITOR', 'INVALID', 'INVALID', '2026-12-14T08:00:00Z', '2026-12-14T08:00:00Z'
       FROM cases WHERE id = $1 RETURNING id`,
      [id],
    );
    await rows(
      "INSERT INTO case_contact_events (case_id, creditor_id, contact_id, actor_label, what) SELECT case_id, creditor_id, id, 'Application', 'INVALIDATED' FROM case_contacts WHERE id = $1",
      [aside!.id],
    );
    // What the release before leaves behind, beside what others keep.
    await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES (gen_random_uuid(), 'HUNTER_API_KEY', 'x')");
    for (const key of ['technical.verification.mode', 'technical.verification.monthly', 'technical.verification.new', 'technical.bodacc.enabled'])
      await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING', [key, 'true', s.director]);
    for (const [name, done] of [
      ['verify-email', false],
      ['verify-emails', false],
      ['verify-email', true],
      ['bodacc-debtor', false],
    ] as const)
      await rows("INSERT INTO outbox (queue, name, payload, actor_kind, done_at) VALUES ('checks', $1, '{\"hunter\": true}', 'SYSTEM', $2)", [
        name,
        done ? new Date() : null,
      ]);
    await rows(readFileSync(new URL('../../../prisma/migrations/20261219120000_drop_hunter/migration.sql', import.meta.url), 'utf8'));
    expect(await rows("SELECT 1 FROM vault_secrets WHERE name = 'HUNTER_API_KEY'")).toEqual([]);
    expect(await rows("SELECT key FROM settings WHERE key LIKE 'technical.verification.%' OR key = 'technical.bodacc.enabled'")).toEqual([
      { key: 'technical.bodacc.enabled' },
    ]);
    expect(await rows("SELECT name, done_at IS NOT NULL AS done FROM outbox WHERE payload ? 'hunter' ORDER BY name")).toEqual([
      { name: 'bodacc-debtor', done: false },
      { name: 'verify-email', done: true },
    ]);
    // Still forced on the owner of the tables.
    expect(await rows("SELECT relname FROM pg_class WHERE relname IN ('settings', 'vault_secrets', 'outbox') AND NOT relforcerowsecurity")).toEqual([]);
    await rows("DELETE FROM outbox WHERE payload ? 'hunter'");
    await rows("DELETE FROM settings WHERE key = 'technical.bodacc.enabled'");
    const seen = await detail('manager', id);
    expect(seen.invalidEmails).toEqual([{ id: aside!.id, value: 'ancien@verifie.test', note: 'vérification Hunter.io le 14/12', cause: 'CHECK' }]);
    expect(seen.contacts.map((contact) => contact.id)).not.toContain(aside!.id);
    // « Utiliser quand même ».
    expect((await call('manager', 'PUT', `/${id}/coordinates/${aside!.id}`, { status: 'UNVERIFIED' })).status).toBe(204);
    const restored = await detail('manager', id);
    expect(restored.invalidEmails).toEqual([]);
    expect(restored.contacts).toContainEqual(expect.objectContaining({ id: aside!.id, kind: 'EMAIL', value: 'ancien@verifie.test', verified: false }));
  });
});

describe('the letters of a case (06/12/2026)', () => {
  it('are lines of the exchanges, with the number of a registered letter and what MySendingBox and La Poste said of it', async () => {
    const { id } = await open('manager');
    /** A letter as the worker leaves it, then what MySendingBox and La Poste said of it. */
    const letter = async (channel: 'LETTER' | 'REGISTERED_LETTER', template: string, day: number, status: string, facts = '') => {
      const [made] = await rows<{ id: string }>(
        `INSERT INTO sendings (case_id, creditor_id, channel, template, created_by, created_at)
         SELECT c.id, c.creditor_id, $2::sending_channel, $3, $4, '2026-11-${day}T07:00:00Z' FROM cases c WHERE c.id = $1 RETURNING id`,
        [id, channel, template, test.s.manager],
      );
      if (status === 'QUEUED') return;
      if (status === 'FAILED') {
        await rows("UPDATE sendings SET status = 'FAILED', failure = 'REFUSED' WHERE id = $1", [made!.id]);
        return;
      }
      await rows("UPDATE sendings SET status = 'UNCERTAIN' WHERE id = $1", [made!.id]);
      if (status === 'SENT')
        await rows(
          `UPDATE sendings SET status = 'SENT', sent_at = created_at + interval '1 second', confirmed_at = created_at + interval '1 day'${facts ? `, ${facts}` : ''} WHERE id = $1`,
          [made!.id],
        );
    };
    await letter(
      'REGISTERED_LETTER',
      'FORMAL_NOTICE',
      10,
      'SENT',
      "tracking_number = '1A01234567890', presented_at = '2026-11-12T09:00:00Z', delivered_at = '2026-11-13T09:00:00Z'",
    );
    await letter('REGISTERED_LETTER', 'FIRM', 11, 'SENT', "tracking_number = '1A01234567891', presented_at = '2026-11-13T09:00:00Z'");
    await letter(
      'REGISTERED_LETTER',
      'FIRM',
      12,
      'SENT',
      "presented_at = '2026-11-14T09:00:00Z', undelivered_at = '2026-11-28T09:00:00Z', undelivered_reason = 'RETURNED'",
    );
    await letter('LETTER', 'FRIENDLY', 13, 'SENT');
    await letter('REGISTERED_LETTER', 'FRIENDLY', 14, 'UNCERTAIN');
    await letter('LETTER', 'FRIENDLY', 15, 'FAILED');
    await letter('REGISTERED_LETTER', 'FIRM', 16, 'QUEUED');
    const seen = await detail('manager', id);
    const letters = seen.exchanges.filter((item) => item.channel === 'LETTER' || item.channel === 'REGISTERED_LETTER');
    expect(letters.map(({ channel, title, text, delivery }) => ({ channel, title, text, delivery }))).toEqual([
      { channel: 'REGISTERED_LETTER', title: 'Courrier recommandé · relance ferme', text: 'En cours d’envoi', delivery: 'QUEUED' },
      { channel: 'LETTER', title: 'Courrier · relance amiable', text: 'Non envoyé', delivery: 'FAILED' },
      {
        channel: 'REGISTERED_LETTER',
        title: 'Courrier recommandé · relance amiable',
        text: 'Sans réponse de MySendingBox : à trancher dans Relances, encart « Envois incertains »',
        delivery: 'UNCERTAIN',
      },
      { channel: 'LETTER', title: 'Courrier · relance amiable', text: '', delivery: 'SENT' },
      { channel: 'REGISTERED_LETTER', title: 'Courrier recommandé · relance ferme', text: 'retourné à l’expéditeur le 28/11', delivery: 'UNDELIVERED' },
      {
        channel: 'REGISTERED_LETTER',
        title: 'Courrier recommandé · relance ferme',
        text: 'N° 1A01234567891 · avisé le 13/11, en instance au bureau de poste',
        delivery: 'SENT',
      },
      { channel: 'REGISTERED_LETTER', title: 'Courrier recommandé · mise en demeure', text: 'N° 1A01234567890 · distribué le 13/11', delivery: 'DELIVERED' },
    ]);
    // Each one is a proof of sending (filter « Preuves d’envoi »), and nobody else sees any of it.
    expect(letters.every((item) => item.delivery !== null && item.acknowledgmentId === null)).toBe(true);
    expect((await call('officerA', 'GET', `/${id}`)).status).toBe(403);
  });
});

describe('the score of risk (questions 102 and 360)', () => {
  /** A promise of payment noted on a call 20 days ago, for a day `dueAgo` days ago (negative: still to come). */
  const promise = (id: string, cents: number, dueAgo: number) =>
    rows(
      `INSERT INTO calls (case_id, creditor_id, direction, taken_by, started_at, ended_at, outcome, tcx_code, promise_cents, promise_on, promise_method, qualified_at)
       SELECT id, creditor_id, 'OUTBOUND', $2, now() - interval '20 days', now() - interval '20 days', 'PROMISE_TO_PAY', 'PROMESSE', $3, $4::date,
         'TRANSFER', now() - interval '20 days' FROM cases WHERE id = $1`,
      [id, test.s.manager, cents, daysAgo(dueAgo)],
    );
  let cheque = 9_100_000;
  /** A cheque received `ago` days ago; a bounced one is reversed by its own line. */
  const pay = (id: string, cents: number, ago: number, status: 'CASHED' | 'BOUNCED' = 'CASHED') =>
    rows(
      `WITH p AS (INSERT INTO payments (case_id, creditor_id, method, amount_cents, status, received_on, settled_at, bounced_at, cheque_number, bank, recorded_by)
         SELECT id, creditor_id, 'CHEQUE', $2, $3::payment_status, $4::date, CASE WHEN $3 = 'CASHED' THEN now() END, CASE WHEN $3 = 'BOUNCED' THEN now() END,
           $5, 'BNP', $6 FROM cases WHERE id = $1 RETURNING id, case_id, creditor_id)
       , a AS (INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents) SELECT p.case_id, p.creditor_id, p.id, 'OVERPAYMENT', $2 FROM p
         RETURNING id, payment_id, case_id, creditor_id)
       INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents, reverses_id)
       SELECT a.case_id, a.creditor_id, a.payment_id, 'OVERPAYMENT', -$2, a.id FROM a WHERE $3 = 'BOUNCED'`,
      [id, cents, status, daysAgo(ago), String((cheque += 1)), test.s.manager],
    );
  const small = () => [invoice({ issuedOn: daysAgo(40), dueOn: daysAgo(10), amount: 50_000, left: 50_000 })];

  it('counts the promises not kept on the case: their day has passed without what was promised, a bounced cheque apart', async () => {
    const { id } = await open('manager', { invoices: small() });
    expect((await detail('manager', id)).risk).toEqual({ level: 'LOW', label: 'Faible', reason: 'Retard de 10 jours, aucune promesse non tenue' });
    await promise(id, 20_000, 5);
    // A promise whose day is still to come is no promise not kept.
    await promise(id, 20_000, -3);
    expect((await detail('manager', id)).risk).toEqual({ level: 'MEDIUM', label: 'Moyen', reason: 'Une promesse non tenue' });
    await promise(id, 20_000, 2);
    expect((await detail('manager', id)).risk).toEqual({ level: 'HIGH', label: 'Élevé', reason: '2 promesses non tenues' });
    // A cheque returned unpaid keeps nothing; one received before the second day keeps that one, too late for the first.
    await pay(id, 20_000, 3, 'BOUNCED');
    expect((await detail('manager', id)).risk?.level).toBe('HIGH');
    await pay(id, 20_000, 3);
    expect((await detail('manager', id)).risk).toEqual({ level: 'MEDIUM', label: 'Moyen', reason: 'Une promesse non tenue' });
  });

  it('weighs a long delay with a large amount, and a collective procedure published at the BODACC', async () => {
    const late = await open('manager', { invoices: [invoice({ issuedOn: daysAgo(150), dueOn: daysAgo(120), amount: 1_500_000, left: 1_200_000 })] });
    expect((await detail('manager', late.id)).risk).toMatchObject({ level: 'HIGH', reason: expect.stringMatching(/^Retard de 120 jours et 12\s000\s€ dus$/u) });
    const number = siren();
    const { id } = await open('manager', { number, invoices: small() });
    await rows(
      `INSERT INTO insolvency_notices (siren, bodacc_id, kind, published_on, family, nature, judged_on, court, url)
       VALUES ($1, 'B202699000001', 'ANNOUNCEMENT', '2026-12-04', 'OPENING', 'OPENING_RECOVERY', '2026-12-01', 'Tribunal de commerce de Lyon',
         'https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:B202699000001')`,
      [number],
    );
    expect((await detail('manager', id)).risk).toEqual({ level: 'HIGH', label: 'Élevé', reason: 'Procédure collective publiée au BODACC' });
  });

  it('is never given to an individual, a sole trader or a company whose legal form is unknown', async () => {
    const individual = await open('manager', { kind: 'INDIVIDUAL', number: '', legalForm: '', name: 'Julie Mercier', contacts: [], invoices: small() });
    const soleTrader = await open('manager', { kind: 'SOLE_TRADER', legalForm: '1000', invoices: small() });
    const unknown = await open('manager', { legalForm: '', invoices: small() });
    for (const { id } of [individual, soleTrader, unknown]) expect((await detail('manager', id)).risk).toBeNull();
  });
});

describe('the scenario of a new case (13/12/2026)', () => {
  const scenario = async (name: string, hidden = false) =>
    (
      await rows<{ id: string }>("INSERT INTO reminder_scenarios (audience, name, steps, hidden) VALUES ('CONSUMER', $1, $2::jsonb, $3) RETURNING id", [
        name,
        JSON.stringify([{ day: 10, channel: 'SMS', title: 'Relance SMS', active: true }]),
        hidden,
      ])
    )[0]!.id;

  it('one of the firm is chosen at opening, with its clientele; a hidden one is refused, unless the mandate follows it', async () => {
    const chosen = await scenario('Particuliers, SMS d’abord');
    const opened = await open('manager', { scenario: 'BUSINESS', scenarioId: chosen });
    expect(await detail('manager', opened.id)).toMatchObject({ scenarioName: 'Particuliers, SMS d’abord' });
    expect(await rows('SELECT scenario::text, scenario_id FROM cases WHERE id = $1', [opened.id])).toEqual([{ scenario: 'CONSUMER', scenario_id: chosen }]);
    // One of the catalogue is named by its code alone.
    const business = (await rows<{ id: string }>("SELECT id FROM reminder_scenarios WHERE code = 'BUSINESS'"))[0]!.id;
    const plain = await open('manager', { scenario: 'CONSUMER', scenarioId: business });
    expect(await rows('SELECT scenario::text, scenario_id FROM cases WHERE id = $1', [plain.id])).toEqual([{ scenario: 'BUSINESS', scenario_id: null }]);
    expect(await detail('manager', plain.id)).toMatchObject({ scenarioName: 'Professionnels (B2B), standard' });
    const hidden = await scenario('Ancien scénario', true);
    const refused = await call('manager', 'POST', '', opening({ scenarioId: hidden }));
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({ code: 'SCENARIO_UNKNOWN' });
    expect((await call('manager', 'POST', '', opening({ scenarioId: randomUUID() }))).body).toMatchObject({ code: 'SCENARIO_UNKNOWN' });
    // Followed by the mandate: still offered to its cases.
    const followed = { id: await newCreditor('Créancier du scénario'), mandate: '' };
    followed.mandate = await withMandate(followed.id);
    await rows('UPDATE mandates SET scenario = $1, scenario_id = $2 WHERE id = $3', ['CONSUMER', hidden, followed.mandate]);
    const kept = await open('manager', { creditorId: followed.id, mandateId: followed.mandate, scenario: 'CONSUMER', scenarioId: hidden });
    expect(await detail('manager', kept.id)).toMatchObject({ scenarioName: 'Ancien scénario' });
  });
});
