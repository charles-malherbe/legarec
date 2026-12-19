import { creditorAgreement, portalAgreement } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const text = (value: string) => new TextEncoder().encode(value);
const PDF = (extra = '') => text(`%PDF-1.4\n1 0 obj << /Type /Catalog ${extra}>> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`);
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const put = (as: string, creditor: string, file: Uint8Array, type = 'application/pdf') =>
  test.call('POST', `/staff/creditors/${creditor}/agreement`, { as, file, headers: { 'content-type': type, 'idempotency-key': randomUUID() } });
const staffView = async (as: string, creditor: string) => {
  const answer = await test.call('GET', `/staff/creditors/${creditor}/agreement`, { as });
  expect(answer.status).toBe(200);
  return creditorAgreement.parse(answer.body);
};
const portalView = async (as: string) => portalAgreement.parse((await test.call('GET', '/partner/portal/agreement', { as })).body);
const audited = async (action: string, creditor: string) =>
  Number((await rows<{ n: string }>('SELECT count(*) AS n FROM audit_log WHERE action = $1 AND entity_id = $2', [action, creditor]))[0]!.n);

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the signed mandate agreement (question 198)', () => {
  it('is put by the Director or the manager as a PDF, waits for ClamAV, then is shown to its creditor alone', async () => {
    const creditor = test.s.creditorA;
    expect((await portalView('partnerA')).agreement).toBeNull();
    expect((await put('officerA', creditor, PDF())).status).toBe(403);
    // Not a PDF, or one that carries code: refused.
    expect((await put('manager', creditor, text('MZ\u0090 programme'))).status).toBe(415);
    expect((await put('manager', creditor, PDF('/OpenAction << /S /JavaScript /JS (x) >> '))).status).toBe(415);
    expect((await put('manager', creditor, new Uint8Array(0))).status).toBe(422);

    expect((await put('manager', creditor, PDF())).status).toBe(204);
    expect(await staffView('officerA', creditor)).toMatchObject({ shown: null, latest: { status: 'PENDING' } });
    expect((await portalView('partnerA')).agreement).toBeNull();
    expect((await test.call('GET', '/partner/portal/agreement/file', { as: 'partnerA' })).status).toBe(404);
    expect(await audited('CREDITOR_AGREEMENT_UPLOADED', creditor)).toBe(1);

    await worker.run();
    const seen = await staffView('director', creditor);
    expect(seen.latest).toBeNull();
    expect(seen.shown).toMatchObject({ size: expect.stringMatching(/Ko$/u) });
    expect((await portalView('partnerA')).agreement).toEqual(seen.shown);
    // Never that of another creditor.
    expect((await portalView('partnerB')).agreement).toBeNull();
    expect((await test.call('GET', '/partner/portal/agreement/file', { as: 'partnerB' })).status).toBe(404);

    const file = await test.call('GET', '/partner/portal/agreement/file', { as: 'partnerA' });
    expect(file.status).toBe(200);
    expect(file.headers.get('content-disposition')).toBe('attachment; filename="convention-de-mandat.pdf"');
    expect(new TextDecoder().decode(file.body as Uint8Array)).toContain('%PDF-1.4');
    expect((await test.call('GET', `/staff/creditors/${creditor}/agreement/file`, { as: 'officerA' })).status).toBe(200);
    expect(await audited('CREDITOR_AGREEMENT_DOWNLOADED', creditor)).toBe(2);
  });

  it('replaced, keeps the former one shown until the new one is clean; an infected one is erased and never shown', async () => {
    const [made] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Convention Delta') RETURNING id");
    const creditor = made!.id;
    expect(await staffView('director', creditor)).toEqual({ shown: null, latest: null });
    expect((await put('director', creditor, PDF())).status).toBe(204);
    await worker.run();
    const first = (await staffView('director', creditor)).shown;
    expect(first).not.toBeNull();

    expect((await put('manager', creditor, text(`%PDF-1.4\n${EICAR}\n%%EOF`))).status).toBe(204);
    expect(await staffView('manager', creditor)).toMatchObject({ shown: first, latest: { status: 'PENDING' } });
    await worker.run();
    expect(await staffView('manager', creditor)).toMatchObject({ shown: first, latest: { status: 'INFECTED' } });
    expect(await rows('SELECT scan_status FROM creditor_agreements WHERE creditor_id = $1 ORDER BY created_at', [creditor])).toEqual([
      { scan_status: 'CLEAN' },
      { scan_status: 'INFECTED' },
    ]);

    expect((await put('manager', creditor, PDF('/Title (v2) '))).status).toBe(204);
    await worker.run();
    const last = await staffView('manager', creditor);
    expect(last.latest).toBeNull();
    expect(last.shown).not.toBeNull();
    // Every version stays, what was signed stays provable.
    expect(await rows('SELECT count(*)::int AS n FROM creditor_agreements WHERE creditor_id = $1', [creditor])).toEqual([{ n: 3 }]);
  });

  it('is never written by the team around the API: the policy keeps the Director, the Developer (19/12/2026) and the manager, in their own name, unscanned', async () => {
    const [made] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Convention Epsilon') RETURNING id");
    // Unknown to an officer who has no case of it.
    expect((await put('officerB', made!.id, PDF())).status).toBe(403);
    expect((await test.call('GET', `/staff/creditors/${made!.id}/agreement`, { as: 'officerB' })).status).toBe(404);
    // The Developer has every right of the Director, in his own name (19/12/2026): he reads it and writes it.
    expect((await test.call('GET', `/staff/creditors/${made!.id}/agreement`, { as: 'developerAlone' })).status).toBe(200);
    expect((await put('developer', made!.id, PDF())).status).toBe(204);
    expect(await rows('SELECT u.role FROM creditor_agreements a JOIN users u ON u.id = a.uploaded_by WHERE a.creditor_id = $1', [made!.id])).toEqual([
      { role: 'DEVELOPER' },
    ]);
  });
});
