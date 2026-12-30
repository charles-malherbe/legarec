import { agenda, CENTS_SEPARATOR_OPTIONS, notificationItem, searchHit, shellData } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
let creditor: string;
let mine: string;
let theirs: string;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const search = async (as: string, query: string) => {
  const answer = await call(as, 'POST', '/search', { query });
  expect(answer.status).toBe(200);
  return z.array(searchHit).parse(answer.body);
};
const shell = async (as: string) => shellData.parse((await call(as, 'GET', '/shell')).body);
const list = async (as: string) => z.array(notificationItem).parse((await call(as, 'GET', '/notifications')).body);
const assign = (as: string, ids: string[], officerId: string) => call(as, 'POST', '/cases/assign', { ids, officerId });
let number = 90_000;
const newCase = async (name: string, siren: string, officer: string | null, invoice: string) => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name, siren) VALUES ('COMPANY', $1, $2) RETURNING id", [name, siren]);
  const [made] = await rows<{ id: string }>('INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ($1, $2, $3, $4) RETURNING id', [
    `LGR-2026-${(number += 1)}`,
    creditor,
    debtor!.id,
    officer,
  ]);
  // Letters only: the reference drawn by PostgreSQL holds « 55 » about once in 140, and a search of « 55 » rightly finds it.
  const reference = `LGR-${[...String(number).padStart(8, '0')].map((digit) => 'ABCDEFGHJK'[Number(digit)]).join('')}`;
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, external_ref, reference, issued_on, due_on, claimed_cents, principal_cents, created_by) VALUES ($1, $2, $3, $4, $5, '2026-08-01', '2026-09-01', 120050, 120050, $6)",
    [made!.id, creditor, invoice, `REF-${invoice}`, reference, test.s.manager],
  );
  return made!.id;
};

beforeAll(async () => {
  test = await startApp();
  creditor = (await rows<{ id: string }>("INSERT INTO creditors (name, siren) VALUES ('Électricité Zéphyr', '732829320') RETURNING id"))[0]!.id;
  mine = await newCase('Ébénisterie 100 % chêne', '552100554', test.s.officerA, 'ZQ_7');
  theirs = await newCase('Ébénisterie cachée', '552081317', test.s.officerB, 'ZQ_8');
});
beforeEach(async () => void (await rows('DELETE FROM notifications')));
afterAll(() => test.stop());

describe('the search', () => {
  it('finds debtors, creditors and invoices, whatever the accents', async () => {
    expect((await search('officerA', 'ebenisterie')).map((hit) => hit.id)).toEqual([`d:${mine}`]);
    expect((await search('manager', 'EBÉNISTERIE')).map((hit) => hit.id).sort()).toEqual([`d:${mine}`, `d:${theirs}`].sort());
    expect(await search('manager', 'zephyr')).toEqual(
      expect.arrayContaining([
        {
          id: `c:${creditor}`,
          kind: 'CREDITOR',
          title: 'Électricité Zéphyr',
          sub: 'SIREN 732 829 320 · 2 débiteurs',
          href: `/creanciers/${creditor}`,
          initials: 'ÉZ',
        },
      ]),
    );
    const [invoice] = (await search('officerA', 'zq_7')).filter((hit) => hit.kind === 'INVOICE');
    expect(invoice).toMatchObject({ title: 'ZQ_7', href: `/debiteurs/${mine}?onglet=factures` });
    // Its Legarec reference first (17/12/2026), found as well.
    expect(invoice!.sub).toMatch(/^LGR-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4} · Ébénisterie 100 % chêne · Électricité Zéphyr · 1\s200\.50\s€$/u);
    expect((await search('officerA', invoice!.sub.slice(0, 13))).map((hit) => hit.id)).toContain(invoice!.id);
    expect((await search('officerA', 'ref-zq_7')).map((hit) => hit.kind)).toContain('INVOICE');
  });

  it('finds every word, in any order and any field, and a number typed in groups (19/12/2026)', async () => {
    const found = async (as: string, query: string) => (await search(as, query)).filter((hit) => hit.kind === 'DEBTOR').map((hit) => hit.id);
    expect(await found('manager', 'chêne ebenisterie')).toEqual([`d:${mine}`]);
    expect(await found('manager', 'zephyr cachee')).toEqual([`d:${theirs}`]);
    expect(await found('manager', 'ebenisterie introuvable')).toEqual([]);
    expect(await found('manager', '552 100 554')).toEqual([`d:${mine}`]);
    expect((await search('manager', 'zephyr electricite')).map((hit) => hit.id)).toContain(`c:${creditor}`);
    expect((await search('manager', '732 829 320')).map((hit) => hit.id)).toContain(`c:${creditor}`);
    // The name that holds what was typed comes first, before a later case whose reference or SIREN holds the number.
    const named = await newCase('Rang 4', '900300100', test.s.officerA, 'RANG-A');
    await newCase('Rang neuf', '900300444', test.s.officerA, 'RANG-B');
    expect((await found('manager', 'rang 4'))[0]).toBe(`d:${named}`);
    expect((await found('manager', '4 rang'))[0]).toBe(`d:${named}`);
    // A case of somebody else stays unseen, whatever is typed.
    expect(await found('officerA', 'zephyr cachee')).toEqual([]);
  });

  it('finds who is calling by a whole phone number, however it is written (26/12/2026)', async () => {
    const found = async (as: string, query: string) => (await search(as, query)).filter((hit) => hit.kind === 'DEBTOR').map((hit) => hit.id);
    const add = (caseId: string, value: string, normalized: string, status: string) =>
      rows(
        "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source, invalidated_at) VALUES ($1, $2, 'PHONE', 'Mobile', $3, $4, $5::text::contact_status, 'IMPORT', CASE WHEN $5::text = 'INVALID' THEN now() END)",
        [caseId, creditor, value, normalized, status],
      );
    await add(mine, '06 41 52 63 74', '0641526374', 'VERIFIED');
    await add(mine, '06 41 52 63 75', '0641526375', 'INVALID');
    await add(theirs, '+32 2 555 12 12', '3225551212', 'UNVERIFIED');
    for (const written of ['0641526374', '06 41 52 63 74', '06.41.52.63.74', '+33641526374', '+33 6 41 52 63 74', '0033 6 41 52 63 74', '+33 (0)6 41 52 63 74'])
      expect(await found('officerA', written), written).toEqual([`d:${mine}`]);
    expect(await found('manager', '+32 2 555 12 12')).toEqual([`d:${theirs}`]);
    // Somebody else's case, a part of a number, one set aside, one of nobody.
    expect(await found('officerB', '06 41 52 63 74')).toEqual([]);
    for (const other of ['06 41 52 63', '41526374', '06 41 52 63 75', '06 41 52 63 76']) expect(await found('manager', other), other).toEqual([]);
    const listed = await call('officerA', 'POST', '/cases/search?creditor=all&status=all&officer=all', { query: '06 41 52 63 74' });
    expect((listed.body as { items: { id: string }[] }).items.map((item) => item.id)).toEqual([mine]);
  });

  it('writes the amounts with the separator chosen by the firm (14/12/2026), and tells it to the screen', async () => {
    const answer = await call('officerA', 'POST', '/search', { query: 'zq_7' });
    expect(answer.headers.get('x-cents-separator')).toBe('point');
    await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3)', [
      'firm.cabinet.cents',
      CENTS_SEPARATOR_OPTIONS[1],
      test.s.director,
    ]);
    try {
      const comma = await call('officerA', 'POST', '/search', { query: 'zq_7' });
      expect(comma.headers.get('x-cents-separator')).toBe('comma');
      const [invoice] = z
        .array(searchHit)
        .parse(comma.body)
        .filter((hit) => hit.kind === 'INVOICE');
      expect(invoice!.sub).toMatch(/· 1\s200,50\s€$/u);
    } finally {
      await rows("DELETE FROM settings WHERE key = 'firm.cabinet.cents'");
    }
    const [back] = (await search('officerA', 'zq_7')).filter((hit) => hit.kind === 'INVOICE');
    expect(back!.sub).toMatch(/· 1\s200\.50\s€$/u);
  });

  it('finds a number with or without spaces', async () => {
    // Too short to be one.
    expect((await search('manager', '55')).map((hit) => hit.id)).not.toContain(`d:${mine}`);
    expect((await search('manager', '73')).map((hit) => hit.id)).not.toContain(`c:${creditor}`);
    for (const query of ['552 100 554', '552100', '55210055400012'])
      expect(
        (await search('manager', query)).map((hit) => hit.id),
        query,
      ).toContain(`d:${mine}`);
    expect((await search('manager', '732 829 320')).map((hit) => hit.id)).toContain(`c:${creditor}`);
  });

  it('takes a sign of SQL for itself', async () => {
    expect((await search('manager', '100 %')).map((hit) => hit.id)).toEqual([`d:${mine}`]);
    expect(await search('manager', 'zq%7')).toEqual([]);
    expect((await search('manager', 'zq_7')).filter((hit) => hit.kind === 'INVOICE')).toHaveLength(1);
    expect(await search('manager', "'; DROP TABLE cases; --")).toEqual([]);
    expect(await search('manager', '\\')).toEqual([]);
  });

  it('shows nothing that the person may not read', async () => {
    for (const query of ['cachée', 'zq_8', '552081317']) expect(await search('officerA', query), query).toEqual([]);
    // The Developer reads as the Director (19/12/2026).
    expect(await search('developer', 'ebenisterie')).toEqual(await search('director', 'ebenisterie'));
    expect(await search('manager', '  ')).toEqual([]);
  });

  it('gives eight of each kind at most', async () => {
    for (let index = 0; index < 9; index += 1) await newCase(`Série ${index}`, `9000000${10 + index}`, test.s.officerA, `SERIE-${index}`);
    const found = await search('officerA', 'série');
    expect(found.filter((hit) => hit.kind === 'DEBTOR')).toHaveLength(8);
    expect((await search('officerA', 'serie-')).filter((hit) => hit.kind === 'INVOICE')).toHaveLength(8);
  });

  it('is not written anywhere', async () => {
    await search('manager', 'recherche-fictive-kxpm');
    expect(test.logs.join('')).not.toContain('recherche-fictive-kxpm');
    expect(JSON.stringify(await rows('SELECT * FROM audit_log'))).not.toContain('recherche-fictive-kxpm');
  });
});

describe('the frame of the screens', () => {
  it('counts the debtors of the creditors that the person reads', async () => {
    const { creditors } = await shell('officerB');
    expect(creditors[0]).toMatchObject({ id: 'all', name: 'Tous les créanciers' });
    expect(creditors.find((item) => item.id === creditor)).toMatchObject({ count: 1, initials: 'ÉZ' });
    expect(creditors[0]!.count).toBe(creditors.slice(1).reduce((total, item) => total + item.count, 0));
  });
  it('shows the Developer the creditors and figures of the Director (19/12/2026)', async () => {
    const [developer, director] = [await shell('developer'), await shell('director')];
    expect(developer.creditors).toEqual(director.creditors);
    expect(developer.creditors.length).toBeGreaterThan(1);
  });
  it('counts who was there in the last five minutes', async () => {
    await rows('UPDATE users SET last_seen_at = NULL');
    expect((await shell('manager')).counts.teamOnline).toBe(0);
    await rows("UPDATE users SET last_seen_at = now() - interval '4 minutes' WHERE id IN ($1, $2)", [test.s.officerA, test.s.developer]);
    await rows("UPDATE users SET last_seen_at = now() - interval '6 minutes' WHERE id = $1", [test.s.officerB]);
    expect((await shell('manager')).counts.teamOnline).toBe(1);
  });
  it('counts the reminders of the day still to do, as the page « Relances » does (25/12/2026)', async () => {
    const counted = async (as: string) => (await shell(as)).counts.remindersToday;
    const before = { officerA: await counted('officerA'), officerB: await counted('officerB') };
    for (const [days, done] of [
      [0, false],
      [0, false],
      [0, true],
      [-1, false],
      [1, false],
    ] as const)
      await rows(
        `INSERT INTO planned_reminders (case_id, creditor_id, kind, due_on, title, created_by, done_at)
         VALUES ($1, $2, 'CALL', (now() AT TIME ZONE 'Europe/Paris')::date + $3::int, 'Rappeler', $4, CASE WHEN $5 THEN now() END)`,
        [mine, creditor, days, test.s.manager, done],
      );
    expect(await counted('officerA')).toBe(before.officerA + 2);
    // Not on the cases of this person.
    expect(await counted('officerB')).toBe(before.officerB);
    const { items, today } = agenda.parse((await call('officerA', 'GET', '/reminders')).body);
    expect(items.filter((item) => item.date === today && !item.done && !item.automatic)).toHaveLength(await counted('officerA'));
  });
  it('rings for what is not read, and no longer once it is', async () => {
    await assign('director', [mine], test.s.officerB);
    const { notifications } = await shell('officerB');
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ unread: true, href: `/debiteurs/${mine}` });
    await call('officerB', 'POST', '/notifications/read', { ids: [notifications[0]!.id] });
    expect((await shell('officerB')).notifications[0]!.unread).toBe(false);
    await assign('director', [mine], test.s.officerA);
  });
});

describe('the last cases opened', () => {
  const open = async (as: string, id: string) => expect((await call(as, 'GET', `/cases/${id}`)).status, id).toBe(200);
  const recent = async (as: string) => (await shell(as)).recentCases.map((hit) => hit.id);
  const stored = async (id: string) => (await rows<{ ids: string }>('SELECT recent_case_ids::text AS ids FROM users WHERE id = $1', [id]))[0]!.ids;
  beforeEach(async () => void (await rows("UPDATE users SET recent_case_ids = '{}'")));

  it('come under the search box, the latest first, five at most and each once', async () => {
    const made: string[] = [];
    for (let index = 0; index < 6; index += 1) made.push(await newCase(`Récent ${index}`, `90020010${index}`, test.s.officerA, `REC-${index}`));
    for (const id of made) await open('officerA', id);
    await open('officerA', made[3]!);
    await open('officerA', made[3]!);
    expect(await recent('officerA')).toEqual([3, 5, 4, 2, 1].map((index) => `d:${made[index]}`));
    // As the search shows the case.
    expect((await shell('officerA')).recentCases[0]).toEqual((await search('officerA', 'récent 3')).find((hit) => hit.kind === 'DEBTOR'));
  });

  it('belong to the person, and nobody else reads them', async () => {
    await open('officerA', mine);
    expect(await recent('officerA')).toEqual([`d:${mine}`]);
    expect(await recent('manager')).toEqual([]);
    // The team reads the accounts of the others (the team page), never this column; nor writes it.
    for (const right of ['SELECT', 'UPDATE'])
      expect(await rows("SELECT has_column_privilege('legarec_staff', 'users', 'recent_case_ids', $1) AS granted", [right]), right).toEqual([
        { granted: false },
      ]);
  });

  it('keep nothing of a case refused, and leave out one the person no longer reads', async () => {
    await open('officerA', mine);
    // Refused (question 141): not noted.
    expect((await call('officerA', 'GET', `/cases/${theirs}`)).status).toBe(403);
    expect(await stored(test.s.officerA)).toBe(`{${mine}}`);
    await assign('director', [mine], test.s.officerB);
    expect(await recent('officerA')).toEqual([]);
    await assign('director', [mine], test.s.officerA);
    expect(await recent('officerA')).toEqual([`d:${mine}`]);
  });

  it('leave out an anonymized case, and never note one', async () => {
    const [kept, forgotten] = [
      await newCase('Récent gardé', '900200200', test.s.officerA, 'REC-G'),
      await newCase('Récent oublié', '900200201', test.s.officerA, 'REC-O'),
    ];
    await open('officerA', kept);
    await open('officerA', forgotten);
    await rows('UPDATE cases SET anonymized_at = now() WHERE id = $1', [forgotten]);
    expect(await recent('officerA')).toEqual([`d:${kept}`]);
    await rows("UPDATE users SET recent_case_ids = '{}'");
    await open('officerA', forgotten);
    expect(await stored(test.s.officerA)).toBe('{}');
  });

  it('are those of the Director too, on the cases of the others that the Director reads', async () => {
    await open('director', theirs);
    expect(await recent('director')).toEqual([`d:${theirs}`]);
  });
});

describe('a notification of cases', () => {
  it('always says how many, by PostgreSQL itself', async () => {
    for (const kind of ['CASE_ASSIGNED', 'SUBSTITUTE_NOTICE'])
      await expect(
        rows('INSERT INTO notifications (user_id, kind, actor_id, target_id) VALUES ($1, $2::notification_kind, $3, $1)', [
          test.s.officerA,
          kind,
          test.s.director,
        ]),
        kind,
      ).rejects.toThrow(/notifications_facts/u);
  });
});

describe('an assignment', () => {
  it('is told to whoever receives the case', async () => {
    expect((await assign('director', [theirs], test.s.officerA)).status).toBe(204);
    const [told] = await list('officerA');
    expect(told).toMatchObject({ kind: 'SYSTEM', unread: true, href: `/debiteurs/${theirs}`, cta: 'Ouvrir le dossier' });
    expect(told!.text).toMatch(/\(Directeur\) vous a attribué le dossier de Ébénisterie cachée$/u);
    // The company by its SIRET or SIREN, never the number of the case (30/12/2026).
    expect(told!.meta).toBe('SIREN 552 081 317');
    expect(await list('officerB')).toEqual([]);
    // Given back: whoever no longer reads it no longer learns its name.
    await assign('director', [theirs], test.s.officerB);
    const [after] = await list('officerA');
    expect(after).toMatchObject({ href: '/debiteurs', text: expect.stringMatching(/vous a attribué un dossier$/u) as string });
    expect(JSON.stringify(after)).not.toContain('cachée');
  });

  it('of several cases is told once', async () => {
    const [left, right] = [await newCase('Lot un', '900100100', null, 'L1'), await newCase('Lot deux', '900100101', null, 'L2')];
    await assign('director', [left, right], test.s.officerB);
    expect((await list('officerB')).map((item) => item.text)).toEqual([expect.stringMatching(/vous a attribué 2 dossiers$/u)]);
    // Nothing has changed: nothing is told.
    await assign('director', [left, right], test.s.officerB);
    expect(await list('officerB')).toHaveLength(1);
  });

  it('to oneself is not told', async () => {
    await assign('director', [mine], test.s.director);
    expect(await list('director')).toEqual([]);
    await assign('director', [mine], test.s.officerA);
  });

  it('by the manager says who did it', async () => {
    await assign('manager', [mine], test.s.officerB);
    expect((await list('officerB'))[0]!.text).toMatch(/\(Responsable du recouvrement\) vous a attribué/u);
    await assign('director', [mine], test.s.officerA);
  });

  describe('to someone who is away', () => {
    const away = (from: string, until: string, substitute: string) =>
      rows(
        "UPDATE users SET substitute_id = $2, absent_from = (now() AT TIME ZONE 'Europe/Paris')::date + $3::int, absent_until = (now() AT TIME ZONE 'Europe/Paris')::date + $4::int WHERE id = $1",
        [test.s.officerA, substitute, Number(from), Number(until)],
      );
    afterAll(() =>
      rows('UPDATE users SET substitute_id = NULL, absent_from = NULL, absent_until = NULL WHERE id = $1', [test.s.officerA]).then(() => undefined),
    );

    it('is also told to the substitute, who learns nothing of the case nor reads it', async () => {
      await away('0', '0', test.s.officerB);
      await assign('director', [theirs], test.s.officerA);
      expect(await list('officerA')).toHaveLength(1);
      const [told] = await list('officerB');
      expect(told).toMatchObject({ href: '/notifications', meta: 'Remplacement' });
      expect(JSON.stringify(told)).not.toMatch(/Ébénisterie|LGR|debiteurs|€/u);
      // Refused, as any case of someone else (question 141).
      expect((await call('officerB', 'GET', `/cases/${theirs}`)).status).toBe(403);
      expect(await rows("SELECT case_id FROM notifications WHERE kind = 'SUBSTITUTE_NOTICE'")).toEqual([{ case_id: null }]);
      await assign('director', [theirs], test.s.officerB);
    });
    it.each([
      ['1', '3'],
      ['-3', '-1'],
    ])('only during the absence (%s to %s days)', async (from, until) => {
      await away(from, until, test.s.officerB);
      await assign('director', [theirs], test.s.officerA);
      expect(await list('officerB')).toEqual([]);
      await assign('director', [theirs], test.s.officerB);
    });
    it('never to the Developer nor to whoever assigns', async () => {
      for (const substitute of [test.s.developer, test.s.director]) {
        await away('0', '0', substitute);
        await assign('director', [theirs], test.s.officerA);
        await assign('director', [theirs], test.s.officerB);
      }
      expect(await rows("SELECT 1 FROM notifications WHERE kind = 'SUBSTITUTE_NOTICE'")).toEqual([]);
    });
    it('never to a substitute who has left', async () => {
      const [left] = await rows<{ id: string }>(
        "INSERT INTO users (role, status, first_name, last_name, email, disabled_at) VALUES ('CLAIMS_OFFICER', 'DISABLED', 'Nora', 'Test', 'nora.partie@exemple.test', now()) RETURNING id",
      );
      await away('0', '0', left!.id);
      await assign('director', [theirs], test.s.officerA);
      expect(await rows("SELECT 1 FROM notifications WHERE kind = 'SUBSTITUTE_NOTICE'")).toEqual([]);
      await assign('director', [theirs], test.s.officerB);
    });
  });
});

describe('the news of the cases of someone who is away', () => {
  const away = (substitute: string, from = 0, until = 0) =>
    rows(
      "UPDATE users SET substitute_id = $2, absent_from = (now() AT TIME ZONE 'Europe/Paris')::date + $3::int, absent_until = (now() AT TIME ZONE 'Europe/Paris')::date + $4::int WHERE id = $1",
      [test.s.officerA, substitute, from, until],
    );
  afterEach(async () => void (await rows('UPDATE users SET substitute_id = NULL, absent_from = NULL, absent_until = NULL WHERE id = $1', [test.s.officerA])));
  // As their functions write them: the access of a debtor blocked, on each of its cases at once; the notice that other
  // reminders have not left, which names no case.
  const blocked = (cases: string[]) =>
    rows(
      "INSERT INTO notifications (user_id, kind, actor_id, target_id, case_id, creditor_id, case_count) SELECT $1, 'DEBTOR_BLOCKED', $1, $1, c.id, c.creditor_id, 1 FROM cases c WHERE c.id = ANY ($2::uuid[])",
      [test.s.officerA, cases],
    );
  const failed = () => rows("INSERT INTO notifications (user_id, kind, actor_id, target_id) VALUES ($1, 'SENDING_FAILED', $1, $1)", [test.s.officerA]);
  const notices = () => rows("SELECT user_id, case_id FROM notifications WHERE kind = 'SUBSTITUTE_NOTICE'");

  it('is told to the substitute, who learns nothing of the cases, once until it is read', async () => {
    await away(test.s.officerB);
    await blocked([mine, await newCase('Ébénisterie absente', '900100119', test.s.officerA, 'ZQ_9')]);
    expect(await notices()).toEqual([{ user_id: test.s.officerB, case_id: null }]);
    const [told] = await list('officerB');
    expect(told).toMatchObject({ unread: true, href: '/notifications', meta: 'Remplacement' });
    expect(told!.text).toMatch(/^Absence de .+ \(Gestionnaire de créances\) : ses dossiers ont reçu une nouveauté$/u);
    expect(JSON.stringify(told)).not.toMatch(/Ébénisterie|LGR|debiteurs/u);
    await failed();
    expect(await list('officerB')).toHaveLength(1);
    // Read: the next news is told again. The colleague away keeps each of theirs.
    expect((await call('officerB', 'POST', '/notifications/read', { ids: [told!.id] })).status).toBe(204);
    await failed();
    expect((await list('officerB')).map((item) => item.unread)).toEqual([true, false]);
    expect(await list('officerA')).toHaveLength(4);
  });

  it('is not told twice for an assignment, which tells it itself', async () => {
    await away(test.s.officerB);
    await assign('director', [theirs], test.s.officerA);
    expect(await notices()).toHaveLength(1);
    await assign('director', [theirs], test.s.officerB);
  });

  it('only during the absence, never to the Developer nor to a substitute who has left', async () => {
    const [left] = await rows<{ id: string }>(
      "INSERT INTO users (role, status, first_name, last_name, email, disabled_at) VALUES ('CLAIMS_OFFICER', 'DISABLED', 'Léon', 'Test', 'leon.parti@exemple.test', now()) RETURNING id",
    );
    for (const [substitute, from, until] of [
      [test.s.officerB, 1, 3],
      [test.s.officerB, -3, -1],
      [test.s.developer, 0, 0],
      [left!.id, 0, 0],
    ] as const) {
      await away(substitute, from, until);
      await blocked([mine]);
      await failed();
    }
    expect(await notices()).toEqual([]);
  });
});

describe('what is stored of a notification', () => {
  const FACTS = 'INSERT INTO notifications (user_id, kind, actor_id, target_id, case_id, creditor_id, case_count) VALUES ($1, ';
  it.each([
    ['a count of nothing', `${FACTS} 'CASE_ASSIGNED', $1, NULL, NULL, NULL, 0)`, 'notifications_facts'],
    ['one case that is not said', `${FACTS} 'CASE_ASSIGNED', $1, NULL, NULL, NULL, 1)`, 'notifications_facts'],
    ['one case out of several', `${FACTS} 'CASE_ASSIGNED', $1, NULL, $2, $3, 2)`, 'notifications_facts'],
    ['an absence of nobody', `${FACTS} 'SUBSTITUTE_NOTICE', $1, NULL, NULL, NULL, 1)`, 'notifications_facts'],
    ['an absence about a case', `${FACTS} 'SUBSTITUTE_NOTICE', $1, $1, $2, $3, 1)`, 'notifications_case'],
    ['a case without its creditor', `${FACTS} 'CASE_ASSIGNED', $1, NULL, $2, NULL, 1)`, 'notifications_case'],
  ])('is never %s', async (_what, statement, constraint) => {
    await expect(rows(statement.replaceAll('$2', `'${mine}'`).replaceAll('$3', `'${creditor}'`), [test.s.officerB])).rejects.toThrow(constraint);
  });
});

describe('the bell', () => {
  const notify = (minutes: number, read: boolean) =>
    rows(
      "INSERT INTO notifications (user_id, kind, actor_id, case_count, created_at, read_at) VALUES ($1, 'CASE_ASSIGNED', $2, 2, now() - make_interval(mins => $3), CASE WHEN $4 THEN now() END)",
      [test.s.officerB, test.s.director, minutes, read],
    );
  it('shows seven, what is not read before what is, the latest first', async () => {
    for (let minutes = 1; minutes <= 7; minutes += 1) await notify(minutes, true);
    for (const minutes of [50, 60]) await notify(minutes, false);
    const { notifications } = await shell('officerB');
    expect(notifications.map((item) => item.unread)).toEqual([false, false, false, false, false, true, true]);
    for (let minutes = 1; minutes <= 8; minutes += 1) await notify(minutes, false);
    expect((await shell('officerB')).notifications.map((item) => item.unread)).toEqual(Array.from({ length: 7 }, () => true));
  });

  it('marks what is named, for its reader alone, and keeps when it was read first', async () => {
    await notify(1, false);
    await notify(2, false);
    const [first, second] = await list('officerB');
    await call('officerA', 'POST', '/notifications/read', { ids: [first!.id] });
    expect((await list('officerB')).map((item) => item.unread)).toEqual([true, true]);
    await call('officerB', 'PUT', '/notifications', { ids: [first!.id], unread: false });
    expect((await list('officerB')).map((item) => item.unread)).toEqual([false, true]);
    await rows("UPDATE notifications SET read_at = '2026-01-01' WHERE id = $1", [first!.id]);
    await call('officerB', 'POST', '/notifications/read', { ids: [first!.id] });
    expect(await rows("SELECT read_at = '2026-01-01' AS kept FROM notifications WHERE id = $1", [first!.id])).toEqual([{ kept: true }]);
    await call('officerB', 'PUT', '/notifications', { ids: [first!.id, second!.id], unread: true });
    expect((await list('officerB')).map((item) => item.unread)).toEqual([true, true]);
  });
});

describe('an assignment that changes nothing', () => {
  it('writes and tells nothing, and each change moves the version of the case', async () => {
    const id = await newCase('Lot trois', '900100102', null, 'L3');
    const state = async () =>
      (
        await rows(
          "SELECT version, (SELECT count(*)::int FROM case_events e WHERE e.case_id = c.id AND e.kind = 'CASE_ASSIGNED') AS told FROM cases c WHERE id = $1",
          [id],
        )
      )[0];
    for (let turn = 0; turn < 2; turn += 1) {
      expect((await assign('director', [id], test.s.officerB)).status).toBe(204);
      expect(await state()).toEqual({ version: 2, told: 1 });
    }
    expect(await list('officerB')).toHaveLength(1);
  });
});

describe('who has left', () => {
  it('is neither found nor counted', async () => {
    const [gone] = await rows<{ id: string }>("INSERT INTO creditors (name, siren, status) VALUES ('Zéphyr parti', '732829353', 'ENDED') RETURNING id");
    expect((await search('manager', 'zephyr')).map((hit) => hit.id)).not.toContain(`c:${gone!.id}`);
    expect((await search('manager', '732829353')).map((hit) => hit.id)).toEqual([]);
    expect((await shell('manager')).creditors.map((item) => item.id)).not.toContain(gone!.id);
    await rows('UPDATE users SET last_seen_at = CASE WHEN id = $1 THEN now() END', [test.s.officerB]);
    expect((await shell('manager')).counts.teamOnline).toBe(1);
    await rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE id = $1", [test.s.officerB]);
    expect((await shell('manager')).counts.teamOnline).toBe(0);
    await rows("UPDATE users SET status = 'ACTIVE', disabled_at = NULL WHERE id = $1", [test.s.officerB]);
  });
});
