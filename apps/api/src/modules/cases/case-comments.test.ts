import { caseComments } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const path = (id = test.s.cases.ofA) => `/staff/cases/${id}/comments`;
const add = (as: string, body: Record<string, unknown>, id = test.s.cases.ofA) =>
  test.call('POST', path(id), { as, body: { invoiceId: null, ...body }, headers: { 'idempotency-key': randomUUID() } });
const list = async (as = 'officerA', id = test.s.cases.ofA) => {
  const answer = await test.call('GET', path(id), { as });
  expect(answer.status).toBe(200);
  return caseComments.parse(answer.body);
};
const change = (as: string, comment: string, text: string, id = test.s.cases.ofA) => test.call('PUT', `${path(id)}/${comment}`, { as, body: { text } });
const remove = (as: string, comment: string, deleted = true, id = test.s.cases.ofA) =>
  test.call('PUT', `${path(id)}/${comment}/deleted`, { as, body: { deleted } });
let invoiceOfA = '';
let invoiceOfB = '';

beforeAll(async () => {
  test = await startApp();
  const invoice = async (caseId: string, creditorId: string, number: string) =>
    (
      await rows<{ id: string }>(
        "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, $3, '2026-09-01', '2026-10-01', 10000, 10000) RETURNING id",
        [caseId, creditorId, number],
      )
    )[0]!.id;
  invoiceOfA = await invoice(test.s.cases.ofA, test.s.creditorA, 'F-COM-1');
  invoiceOfB = await invoice(test.s.cases.ofB, test.s.creditorB, 'F-COM-2');
});
afterAll(() => test.stop());

describe('the comments of a case', () => {
  it('are written on the debtor or on an invoice of the case, noted in the history without their text, kept from the creditor', async () => {
    expect((await list()).items).toEqual([]);
    expect((await add('officerA', { text: 'Préférer le téléphone le matin.' })).status).toBe(201);
    const made = await add('officerA', { invoiceId: invoiceOfA, text: 'Avoir partiel annoncé :\ndemander la copie.' });
    expect(made.status).toBe(201);
    const shown = await list();
    expect(shown.canWrite).toBe(true);
    expect(shown.invoices).toEqual([{ id: invoiceOfA, number: 'F-COM-1' }]);
    expect(shown.items.map((item) => [item.invoiceNumber, item.text, item.author, item.onBehalfOf, item.mine, item.editedAt])).toEqual([
      ['F-COM-1', 'Avoir partiel annoncé :\ndemander la copie.', 'Alba Test', null, true, null],
      [null, 'Préférer le téléphone le matin.', 'Alba Test', null, true, null],
    ]);
    expect(shown.items[0]!.id).toBe((made.body as { id: string }).id);
    expect(
      await rows("SELECT title, detail, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'CASE_COMMENT' ORDER BY occurred_at", [
        test.s.cases.ofA,
      ]),
    ).toEqual([
      { title: 'Commentaire interne', detail: 'Sur le débiteur', visible_to_creditor: false },
      { title: 'Commentaire interne', detail: 'Sur la facture F-COM-1', visible_to_creditor: false },
    ]);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'CASE_COMMENT_ADDED' AND entity_id = $1", [test.s.cases.ofA])).toEqual([
      { params: {} },
      { params: {} },
    ]);
    // Nothing of the case's own text reaches its creditor, nor the other creditor, nor the debtor: no route, no right.
    for (const as of ['partnerA', 'partnerB', 'debtorA']) expect((await test.call('GET', path(), { as })).status, as).toBe(403);
    const answer = await test.call('GET', '/partner/portal/cases', { as: 'partnerA' });
    expect(JSON.stringify(answer.body)).not.toContain('Préférer le téléphone');
  });

  it('refuse an invoice of another case, markup and a text too long', async () => {
    expect((await add('officerA', { invoiceId: invoiceOfB, text: 'Ailleurs' })).body).toEqual({ code: 'CHANGED' });
    expect((await add('officerA', { invoiceId: randomUUID(), text: 'Inconnue' })).body).toEqual({ code: 'CHANGED' });
    expect((await add('officerA', { text: '<script>alert(1)</script>' })).status).toBe(422);
    expect((await add('officerA', { text: 'x'.repeat(2001) })).status).toBe(422);
    expect((await add('officerA', { text: 'x'.repeat(2000) })).status).toBe(201);
    expect((await add('officerA', { text: '   ' })).status).toBe(422);
  });

  it('reach each role on its cases only: the Director reads without writing, the other officer sees nothing', async () => {
    const read = await list('director');
    expect(read.canWrite).toBe(false);
    expect(read.items.length).toBeGreaterThan(0);
    expect(read.items.every((item) => !item.mine)).toBe(true);
    expect((await add('director', { text: 'Du Directeur' })).status).toBe(403);
    expect((await test.call('GET', path(), { as: 'officerB' })).status).toBe(404);
    expect((await add('officerB', { text: 'Intrus' })).status).toBe(404);
    // Without the administrative delegation, the Developer reads no case; never a case of a Director, even with it.
    expect((await test.call('GET', path(), { as: 'developerAlone' })).status).toBe(403);
    expect((await test.call('GET', path(test.s.cases.ofDirector), { as: 'developer' })).status).toBe(404);
    expect((await test.call('GET', path(test.s.cases.ofDirector), { as: 'manager' })).status).toBe(404);
    expect((await test.call('GET', path(test.s.cases.ofDirector), { as: 'director' })).status).toBe(200);
  });

  it('noted for the Director when the delegated Developer writes it (question 410)', async () => {
    expect((await add('developer', { text: 'Pour le Directeur' }, test.s.cases.ofB)).status).toBe(201);
    const [item] = (await list('developer', test.s.cases.ofB)).items;
    expect([item!.author, item!.onBehalfOf, item!.mine]).toEqual(['Devon Test', 'Dora Test', true]);
  });

  it('are changed and deleted by their author alone, a deletion undone by « Annuler »', async () => {
    const made = await add('officerA', { text: 'À reformuler' });
    const id = (made.body as { id: string }).id;
    // Neither the manager, who acts on the case, nor the Director, nor the officer of another case.
    expect((await change('manager', id, 'Par le Responsable')).status).toBe(403);
    expect((await remove('manager', id)).status).toBe(403);
    expect((await change('director', id, 'Par le Directeur')).status).toBe(403);
    expect((await remove('director', id)).body).toEqual({ code: 'FORBIDDEN' });
    expect((await change('officerB', id, 'Intrus')).status).toBe(404);
    expect((await change('officerA', id, 'x'.repeat(2001))).status).toBe(422);
    expect((await change('officerA', id, 'Reformulé')).status).toBe(204);
    const changed = (await list()).items.find((item) => item.id === id)!;
    expect([changed.text, changed.editedAt !== null]).toEqual(['Reformulé', true]);
    expect((await remove('officerA', id)).status).toBe(204);
    expect((await list()).items.some((item) => item.id === id)).toBe(false);
    expect((await remove('officerA', id)).body).toEqual({ code: 'CHANGED' });
    expect((await change('officerA', id, 'Supprimé')).body).toEqual({ code: 'CHANGED' });
    expect((await remove('officerA', id, false)).status).toBe(204);
    expect((await list()).items.find((item) => item.id === id)?.text).toBe('Reformulé');
    expect(
      (
        await rows<{ action: string }>(
          "SELECT action FROM audit_log WHERE action LIKE 'CASE_COMMENT_%' AND action <> 'CASE_COMMENT_ADDED' ORDER BY occurred_at",
        )
      ).map((row) => row.action),
    ).toEqual(['CASE_COMMENT_CHANGED', 'CASE_COMMENT_DELETED', 'CASE_COMMENT_RESTORED']);
  });

  it('are refused by PostgreSQL itself to whoever is not their author, and never given to the creditor or the debtor', async () => {
    expect(
      await rows<{ role: string }>(
        "SELECT r.rolname AS role FROM pg_roles r WHERE r.rolname IN ('legarec_partner', 'legarec_debtor', 'legarec_public') AND has_table_privilege(r.oid, 'case_comments', 'SELECT')",
      ),
    ).toEqual([]);
  });

  it('go with their case once it is forgotten', async () => {
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'Débiteur OUBLI') RETURNING id");
    const [made] = await rows<{ id: string }>(
      "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ('LGR-2026-09101', $1, $2, $3) RETURNING id",
      [test.s.creditorA, debtor!.id, test.s.officerA],
    );
    expect((await add('officerA', { text: 'À oublier' }, made!.id)).status).toBe(201);
    await rows('SELECT app.forget_case($1)', [made!.id]);
    expect(await rows('SELECT 1 FROM case_comments WHERE case_id = $1', [made!.id])).toEqual([]);
  });
});

describe('the colleagues cited in a comment (19/12/2026)', () => {
  const notices = async (userId: string) =>
    rows<{ actor_id: string; case_id: string }>("SELECT actor_id, case_id FROM notifications WHERE kind = 'COMMENT_MENTION' AND user_id = $1", [userId]);

  it('offers who reads the case, oneself apart, and nobody to who does not act on it', async () => {
    const names = (await list()).colleagues.map((colleague) => colleague.name);
    expect(names).toEqual(expect.arrayContaining(['Dora Test', 'Remi Test']));
    for (const absent of ['Alba Test', 'Beno Test', 'Devon Test']) expect(names).not.toContain(absent);
    // The Director reads the case of another without acting on it: no list.
    expect((await list('director')).colleagues).toEqual([]);
  });

  it('tells those cited by their name, once, and nobody who may not be cited', async () => {
    const text = 'Voir avec @Remi Test avant la relance.';
    const made = await add('officerA', { text, mentions: [test.s.manager, test.s.officerB, test.s.officerA] });
    expect(made.status).toBe(201);
    expect(await notices(test.s.manager)).toEqual([{ actor_id: test.s.officerA, case_id: test.s.cases.ofA }]);
    expect(await notices(test.s.officerB)).toEqual([]);
    expect(await notices(test.s.officerA)).toEqual([]);
    const id = (made.body as { id: string }).id;
    // A change tells only who is newly cited.
    const changed = await test.call('PUT', `${path()}/${id}`, {
      as: 'officerA',
      body: { text: `${text} Copie à @Dora Test.`, mentions: [test.s.manager, test.s.director] },
    });
    expect(changed.status).toBe(204);
    expect(await notices(test.s.manager)).toHaveLength(1);
    expect(await notices(test.s.director)).toEqual([{ actor_id: test.s.officerA, case_id: test.s.cases.ofA }]);
    // An id without its name in the text tells nobody.
    expect((await add('officerA', { text: 'Sans citation.', mentions: [test.s.director] })).status).toBe(201);
    expect(await notices(test.s.director)).toHaveLength(1);
    const told = await test.call('GET', '/staff/notifications', { as: 'director' });
    expect(JSON.stringify(told.body)).toContain('vous a cité dans un commentaire du dossier de Débiteur UN');
    expect(JSON.stringify(told.body)).not.toContain('Copie à');
  });

  it('refuses more colleagues than a comment cites', async () => {
    const many = Array.from({ length: 21 }, () => randomUUID());
    expect((await add('officerA', { text: 'Trop.', mentions: many })).status).toBe(422);
  });
});
