import { caseComments, creditorFileAsked, creditorFileState, documentList } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const key = () => ({ 'idempotency-key': randomUUID() });
const caseId = () => test.s.cases.ofA;
interface Chosen {
  id: string;
  editedAt: string | null;
}
const ask = (as: string, comments: Chosen[] = [], id = caseId()) =>
  test.call('POST', `/staff/cases/${id}/creditor-files`, { as, body: { comments }, headers: key() });
const idOf = (answer: { status: number; body: unknown }) => {
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return creditorFileAsked.parse(answer.body).id;
};
const stateOf = async (file: string, as = 'officerA') =>
  creditorFileState.parse((await test.call('GET', `/staff/cases/${caseId()}/creditor-files/${file}`, { as })).body);
const comment = async (text: string, as = 'officerA', invoiceId: string | null = null): Promise<Chosen> => {
  const made = await test.call('POST', `/staff/cases/${caseId()}/comments`, { as, body: { invoiceId, text }, headers: key() });
  expect(made.status).toBe(201);
  return { id: (made.body as { id: string }).id, editedAt: null };
};
const documents = async (as = 'officerA') =>
  documentList.parse((await test.call('POST', `/staff/documents/search?case=${caseId()}`, { as, body: { query: '' } })).body).items;
const share = (as: string, id: string) => test.call('POST', `/staff/documents/${id}/share`, { as, headers: key() });
const setFirm = (field: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
    `firm.cabinet.${field}`,
    value,
    test.s.director,
  ]);
/** The text of a page, without its style nor its embedded images. */
const wordsOf = (page: string) => page.slice(page.indexOf('<body>')).replace(/<[^>]+>/gu, ' ');
/** Written by the worker: the page before its PDF, and the document it became. */
const written = async (comments: Chosen[] = [], as = 'officerA') => {
  const file = idOf(await ask(as, comments));
  await worker.run();
  const state = await stateOf(file);
  expect(state).toMatchObject({ status: 'READY', failure: null });
  return { file, page: wordsOf(worker.creditorFilePages.at(-1)!), documentId: state.documentId! };
};

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
  await setFirm('address', '10 rue de la Paix, 75002 Paris');
  await setFirm('siren', '732829007');
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-DC-1', '2026-09-01', '2026-10-01', 123456, 123456)",
    [caseId(), test.s.creditorA],
  );
});
beforeEach(() => rows('DELETE FROM case_comments'));
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('« Dossier remis au créancier » (question 485)', () => {
  it('leaves every internal comment out by default, and says nowhere in it that there are some', async () => {
    await comment('Gérant injoignable le vendredi.');
    const { page, documentId, file } = await written();
    expect(page).toContain('F-DC-1');
    expect(page).not.toContain('injoignable');
    expect(page).not.toMatch(/commentaire/iu);
    const item = (await documents()).find((entry) => entry.id === documentId)!;
    expect(item).toMatchObject({ creditorFile: { comments: 0 }, author: 'Alba Test', sharedOn: null, visibleToDebtor: false, state: 'RECEIVED' });
    // Neither the history nor the audit says more than a count; nothing is shown to the creditor.
    expect(await rows("SELECT detail, visible_to_creditor FROM case_events WHERE kind = 'CREDITOR_FILE_ASKED' ORDER BY occurred_at DESC LIMIT 1")).toEqual([
      { detail: 'Sans commentaire interne', visible_to_creditor: false },
    ]);
    expect(await rows("SELECT params, entity_id FROM audit_log WHERE action = 'CREDITOR_FILE_ASKED' ORDER BY occurred_at DESC LIMIT 1")).toEqual([
      { params: { count: 0 }, entity_id: caseId() },
    ]);
    expect(await rows('SELECT comment_ids FROM creditor_files WHERE id = $1', [file])).toEqual([{ comment_ids: [] }]);
  });

  it('prints the comments chosen one by one and no other, without their author nor the access code of the debtor', async () => {
    const [invoice] = await rows<{ id: string }>("SELECT id FROM case_invoices WHERE number = 'F-DC-1'");
    const chosen = await comment('Avoir annoncé.\nLe code ABCD a été donné.', 'officerA', invoice!.id);
    const ofManager = await comment('Choisi, écrit par le Responsable', 'manager');
    await comment('Propos à garder pour nous');
    const { page, documentId } = await written([chosen, ofManager]);
    expect(page).toContain('Commentaires du cabinet');
    expect(page).toContain('Facture F-DC-1');
    expect(page).toContain('Avoir annoncé.');
    expect(page).toContain('Choisi, écrit par le Responsable');
    expect(page).not.toContain('Propos à garder');
    expect(page).not.toContain('ABCD');
    expect(page).not.toContain('Alba');
    expect((await documents()).find((entry) => entry.id === documentId)).toMatchObject({ creditorFile: { comments: 2 } });
    expect(await rows("SELECT params::text FROM audit_log WHERE action = 'CREDITOR_FILE_ASKED' ORDER BY occurred_at DESC LIMIT 1")).toEqual([
      { params: '{"count": 2}' },
    ]);
  });

  it('reaches the creditor only once it is shared, and the debtor never', async () => {
    const { documentId } = await written([await comment('Pour le créancier')]);
    const portal = () => test.call('GET', `/partner/portal/documents/${documentId}/file`, { as: 'partnerA' });
    expect((await portal()).status).toBe(404);
    expect((await test.call('POST', `/staff/documents/${documentId}/send`, { as: 'officerA', headers: key() })).body).toEqual({ code: 'CREDITOR_FILE' });
    expect((await share('director', documentId)).status).toBe(403);
    expect((await share('officerA', documentId)).status).toBe(204);
    const read = await portal();
    expect(read.status).toBe(200);
    expect(
      Buffer.from(read.body as Uint8Array)
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
    expect((await test.call('GET', `/partner/portal/documents/${documentId}/file`, { as: 'partnerB' })).status).toBe(404);
    // Shared, still never posted to the debtor; and the comments themselves stay closed to the creditor.
    expect((await test.call('POST', `/staff/documents/${documentId}/send`, { as: 'officerA', headers: key() })).body).toEqual({ code: 'CREDITOR_FILE' });
    expect((await test.call('GET', `/staff/cases/${caseId()}/comments`, { as: 'partnerA' })).status).toBe(403);
    expect(
      await rows(
        "SELECT r.rolname FROM pg_roles r WHERE r.rolname IN ('legarec_partner', 'legarec_debtor', 'legarec_public') AND (has_any_column_privilege(r.oid, 'case_comments', 'SELECT') OR has_any_column_privilege(r.oid, 'creditor_files', 'SELECT'))",
      ),
    ).toEqual([]);
  });

  it('refuses a comment changed, deleted or of another case, before the worker and after', async () => {
    const chosen = await comment('À relire');
    const path = `/staff/cases/${caseId()}/comments/${chosen.id}`;
    const foreign = (
      await test.call('POST', `/staff/cases/${test.s.cases.ofB}/comments`, { as: 'officerB', body: { invoiceId: null, text: 'Autre' }, headers: key() })
    ).body as { id: string };
    expect((await ask('officerA', [{ id: foreign.id, editedAt: null }])).body).toEqual({ code: 'CHANGED' });
    // Asked, then changed before the worker: nothing is written.
    const before = (await documents()).length;
    const file = idOf(await ask('officerA', [chosen]));
    expect((await test.call('PUT', path, { as: 'officerA', body: { text: 'Relu et changé' } })).status).toBe(204);
    await worker.run();
    expect(await stateOf(file)).toEqual({ status: 'FAILED', failure: 'CHANGED', documentId: null });
    expect((await documents()).length).toBe(before);
    // The version of before is refused at once; the one now on the screen is taken.
    expect((await ask('officerA', [chosen])).body).toEqual({ code: 'CHANGED' });
    const now = caseComments.parse((await test.call('GET', `/staff/cases/${caseId()}/comments`, { as: 'officerA' })).body).items[0]!;
    const again = idOf(await ask('officerA', [{ id: now.id, editedAt: now.editedAt }]));
    expect((await test.call('PUT', `${path}/deleted`, { as: 'officerA', body: { deleted: true } })).status).toBe(204);
    await worker.run();
    expect(await stateOf(again)).toMatchObject({ status: 'FAILED', failure: 'CHANGED' });
    expect((await ask('officerA', [{ id: now.id, editedAt: now.editedAt }])).body).toEqual({ code: 'CHANGED' });
  });

  it('is prepared by whoever acts on the case only, the Developer on every case', async () => {
    expect((await ask('director')).status).toBe(403);
    expect((await ask('officerB')).status).toBe(404);
    for (const as of ['partnerA', 'debtorA']) expect((await ask(as)).status, as).toBe(403);
    // The Developer prepares it in his own name on an officer's case, and on a Director's too (19/12/2026, « sans limite »).
    idOf(await ask('developer', [], test.s.cases.ofDirector));
    idOf(await ask('developerAlone'));
    const file = idOf(await ask('manager'));
    expect((await test.call('GET', `/staff/cases/${caseId()}/creditor-files/${file}`, { as: 'officerB' })).status).toBe(404);
    expect((await test.call('GET', `/staff/cases/${test.s.cases.ofB}/creditor-files/${file}`, { as: 'manager' })).status).toBe(404);
    await worker.run();
  });

  it('waits for the values of the firm: none between brackets', async () => {
    await setFirm('siren', '[SIREN]');
    try {
      const file = idOf(await ask('officerA'));
      await worker.run();
      expect(await stateOf(file)).toEqual({ status: 'FAILED', failure: 'FIRM_INCOMPLETE', documentId: null });
    } finally {
      await setFirm('siren', '732829007');
    }
  });

  it('goes with its case once it is forgotten', async () => {
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'Débiteur DOSSIER') RETURNING id");
    const [made] = await rows<{ id: string }>(
      "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ('LGR-2026-09102', $1, $2, $3) RETURNING id",
      [test.s.creditorA, debtor!.id, test.s.officerA],
    );
    idOf(await ask('officerA', [], made!.id));
    await worker.run();
    await rows('SELECT app.forget_case($1)', [made!.id]);
    expect(await rows('SELECT 1 FROM creditor_files WHERE case_id = $1', [made!.id])).toEqual([]);
    expect(await rows('SELECT 1 FROM documents WHERE case_id = $1 AND purged_at IS NULL', [made!.id])).toEqual([]);
    expect((await ask('officerA', [], made!.id)).status).toBe(409);
  });
});
