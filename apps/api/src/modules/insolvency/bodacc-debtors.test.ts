import { caseDetail, caseList, type NotificationItem } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setServices, startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { SIMULATED_DEBTORS } from '../../insolvency/bodacc.debtors.sample';
import { procedureInProgress, sweepBodaccDebtors } from './bodacc-debtors.jobs';
import type { AnnouncementRead } from '../../insolvency/bodacc';

/**
 * The BODACC read for each company debtor (17/12/2026), with the simulated DILA: 900100001 in receivership, 900100002
 * removed from the register, 900100003 in good health. Nothing reaches the network.
 */
let test: TestApp;
let worker: MailWorker;
let reference = 82_000;
const TODAY = '2026-12-17';
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, ...(body === undefined ? {} : { body }), headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const detail = async (caseId: string, as = 'officerA') => caseDetail.parse((await call(as, 'GET', `/cases/${caseId}`)).body);

/** A case of the first officer (or of nobody), its debtor a company with this SIREN unless said otherwise. */
const caseOf = async (siren: string | null, { kind = 'COMPANY', officer = test.s.officerA }: { kind?: string; officer?: string | null } = {}) => {
  reference += 1;
  // A SIREN belongs to one debtor: a test reuses the debtor that holds it.
  const [known] = siren ? await rows<{ id: string }>('SELECT id FROM debtors WHERE siren = $1', [siren]) : [];
  const debtor =
    known?.id ??
    (
      await rows<{ id: string }>("INSERT INTO debtors (kind, name, siren, legal_form_code) VALUES ($1::debtor_kind, $2, $3, '5710') RETURNING id", [
        kind,
        `Société ${reference}`,
        siren,
      ])
    )[0]!.id;
  // One open case per creditor and debtor: a debtor met again keeps its case, given to the officer asked.
  const [open] = await rows<{ id: string }>('UPDATE cases SET officer_id = $3 WHERE creditor_id = $1 AND debtor_id = $2 AND closed_on IS NULL RETURNING id', [
    test.s.creditorA,
    debtor,
    officer,
  ]);
  if (open) return { id: open.id, debtor };
  const [made] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ($1, $2, $3, $4, 'REMINDER') RETURNING id",
    [`LGR-2026-${reference}`, test.s.creditorA, debtor, officer],
  );
  return { id: made!.id, debtor };
};
const sweep = () => sweepBodaccDebtors(worker.asWorker, () => ({ active: true, real: false }));

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test, { bodacc: { http: () => Promise.reject(new Error('a test never reaches a provider')), today: () => TODAY } });
});
beforeEach(async () => {
  // Each test starts from debtors never read, and from no task waiting.
  await rows("UPDATE outbox SET done_at = now() WHERE name = 'bodacc-debtor' AND done_at IS NULL AND failed_at IS NULL");
  await rows('DELETE FROM debtor_announcements');
  await rows('DELETE FROM debtor_bodacc');
  await setServices(test.database, test.s.director, { BODACC_ENABLED: 'true' });
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the BODACC of a company debtor', () => {
  it('is read once its case is open, with its SIREN alone, and gives a score with the detail of its factors', async () => {
    const made = await caseOf('900100003');
    expect((await detail(made.id)).bodacc).toMatchObject({ status: 'PENDING', score: null, canRefresh: true });
    expect(await sweep()).toBeGreaterThanOrEqual(1);
    expect(
      await rows("SELECT payload, actor_kind::text AS author FROM outbox WHERE name = 'bodacc-debtor' AND payload ->> 'debtor' = $1", [made.debtor]),
    ).toEqual([{ payload: { debtor: made.debtor }, author: 'SYSTEM' }]);
    // Queued once: a reading that waits is not queued again.
    await sweep();
    expect(await rows("SELECT 1 FROM outbox WHERE name = 'bodacc-debtor' AND payload ->> 'debtor' = $1", [made.debtor])).toHaveLength(1);
    await worker.run();
    const seen = (await detail(made.id)).bodacc;
    expect(seen).toMatchObject({ status: 'SCORED', score: 0, level: 'LOW', announcementCount: 3 });
    expect(seen.factors.map((factor) => factor.factor)).toEqual(['PROCEDURE', 'REMOVAL', 'DISSOLUTION', 'SALE', 'ACCOUNTS', 'CHANGES', 'AGE']);
    expect(seen.announcements.map((one) => one.family)).toEqual(['ACCOUNTS', 'ACCOUNTS', 'CREATION']);
    // Read this week: the next sweep leaves it.
    await sweep();
    expect(await rows("SELECT 1 FROM outbox WHERE name = 'bodacc-debtor' AND payload ->> 'debtor' = $1", [made.debtor])).toHaveLength(1);
  });

  it('is critical for a company removed from the register, and shows in the list Débiteurs with its filter', async () => {
    const made = await caseOf('900100002');
    await sweep();
    await worker.run();
    expect((await detail(made.id)).bodacc).toMatchObject({ status: 'SCORED', level: 'CRITICAL' });
    const listed = async (score: string) =>
      caseList.parse((await call('officerA', 'POST', `/cases/search?creditor=all&status=all&officer=all&score=${score}`, { query: '' })).body).items;
    expect((await listed('CRITICAL')).find((item) => item.id === made.id)).toMatchObject({ bodaccLevel: 'CRITICAL' });
    expect((await listed('LOW')).some((item) => item.id === made.id)).toBe(false);
    expect((await listed('NONE')).some((item) => item.id === made.id)).toBe(false);
  });

  it('holds the cases of a debtor in collective procedure, and tells their officer and the manager', async () => {
    const made = await caseOf('900100001');
    await sweep();
    await worker.run();
    const seen = await detail(made.id);
    expect(seen.bodacc).toMatchObject({ status: 'SCORED', level: 'HIGH' });
    expect(seen.insolvency).toMatchObject({
      nature: 'OPENING_RECOVERY',
      publishedOn: '2026-12-04',
      claimDeadline: '2027-02-04',
      administrator: 'SELARL Exemple Mandataires en la personne de Maître Claire Exemple',
    });
    expect(seen.history.some((line) => line.title === 'Procédure collective publiée au BODACC')).toBe(true);
    for (const user of [test.s.officerA, test.s.manager])
      expect(await rows("SELECT 1 FROM notifications WHERE user_id = $1 AND case_id = $2 AND kind::text = 'DEBTOR_INSOLVENT'", [user, made.id])).toHaveLength(
        1,
      );
    const told = (await call('officerA', 'GET', '/notifications')).body as NotificationItem[];
    expect(told.find((item) => item.href === `/debiteurs/${made.id}`)?.text).toContain('Déclarer la créance au mandataire judiciaire dans les 2 mois');
  });

  it('is not read for an individual, a sole trader, a company without SIREN, nor while « BODACC » is off', async () => {
    const individual = await caseOf(null, { kind: 'INDIVIDUAL' });
    const trader = await caseOf('900100008', { kind: 'SOLE_TRADER' });
    const unknown = await caseOf(null);
    expect((await detail(individual.id)).bodacc.status).toBe('INDIVIDUAL');
    expect((await detail(trader.id)).bodacc.status).toBe('SOLE_TRADER');
    expect((await detail(unknown.id)).bodacc.status).toBe('NO_SIREN');
    await sweep();
    expect(
      await rows("SELECT 1 FROM outbox WHERE name = 'bodacc-debtor' AND payload ->> 'debtor' = ANY ($1::text[])", [
        [individual.debtor, trader.debtor, unknown.debtor],
      ]),
    ).toEqual([]);
    for (const one of [individual, trader, unknown])
      expect((await call('officerA', 'POST', `/cases/${one.id}/bodacc-refresh`)).body).toEqual({ code: 'BODACC_NOT_APPLICABLE' });
    await setServices(test.database, test.s.director, { BODACC_ENABLED: 'false' });
    const off = await caseOf('900100003');
    expect((await detail(off.id)).bodacc.status).toBe('OFF');
    expect((await call('officerA', 'POST', `/cases/${off.id}/bodacc-refresh`)).body).toEqual({ code: 'BODACC_OFF' });
  });

  it('forgets what it read once the SIREN changes, and reads the new one', async () => {
    const made = await caseOf('900100003');
    await sweep();
    await worker.run();
    expect(await rows('SELECT 1 FROM debtor_announcements WHERE debtor_id = $1', [made.debtor])).toHaveLength(3);
    await rows("UPDATE debtors SET siren = '900100007' WHERE id = $1", [made.debtor]);
    expect(await rows('SELECT 1 FROM debtor_announcements WHERE debtor_id = $1', [made.debtor])).toEqual([]);
    expect(await rows('SELECT 1 FROM debtor_bodacc WHERE debtor_id = $1', [made.debtor])).toEqual([]);
    expect((await detail(made.id)).bodacc.status).toBe('PENDING');
  });
});

describe('« Actualiser »', () => {
  it('asks the worker, by whoever acts on the case, not twice in ten minutes, and says it in the audit', async () => {
    const made = await caseOf('900100003');
    expect((await call('officerA', 'POST', `/cases/${made.id}/bodacc-refresh`)).status).toBe(204);
    expect(await rows("SELECT actor_kind::text AS author FROM outbox WHERE name = 'bodacc-debtor' AND payload ->> 'debtor' = $1", [made.debtor])).toEqual([
      { author: 'STAFF' },
    ]);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'BODACC_REFRESH_ASKED' AND entity_id = $1", [made.id])).toEqual([{ params: {} }]);
    await worker.run();
    expect((await detail(made.id)).bodacc.status).toBe('SCORED');
    expect((await call('officerA', 'POST', `/cases/${made.id}/bodacc-refresh`)).body).toEqual({ code: 'BODACC_RECENT' });
    // The Director reads the case of someone else: nothing to ask from it.
    expect((await detail(made.id, 'director')).bodacc.canRefresh).toBe(false);
    expect((await call('director', 'POST', `/cases/${made.id}/bodacc-refresh`)).status).toBe(403);
  });
});

describe('« Annuler » after « Lever la suspension »', () => {
  it('holds the case again, by whoever lifted it, as many notices as the toast says', async () => {
    const made = await caseOf('900100001', { officer: null });
    await sweep();
    await worker.run();
    const shown = (await detail(made.id, 'manager')).insolvency!;
    expect(shown.canLift).toBe(true);
    const lifted = await call('manager', 'POST', `/cases/${made.id}/insolvency-lift`, {
      notice: shown.notice,
      count: shown.count,
      reason: 'Accord écrit du mandataire judiciaire',
    });
    expect(lifted.status).toBe(204);
    expect((await detail(made.id, 'manager')).insolvency).toBeNull();
    expect((await call('manager', 'POST', `/cases/${made.id}/insolvency-restore`, { count: shown.count + 1 })).status).toBe(409);
    expect((await call('manager', 'POST', `/cases/${made.id}/insolvency-restore`, { count: shown.count })).status).toBe(204);
    const again = await detail(made.id, 'manager');
    expect(again.insolvency).toMatchObject({ notice: shown.notice, count: shown.count });
    expect(again.history[0]).toMatchObject({ title: 'Suspension rétablie (procédure collective)' });
    expect(await rows("SELECT params FROM audit_log WHERE action = 'INSOLVENCY_SUSPENSION_RESTORED' AND entity_id = $1", [made.id])).toEqual([
      { params: { count: shown.count } },
    ]);
    // Nothing more to restore.
    expect((await call('manager', 'POST', `/cases/${made.id}/insolvency-restore`, { count: shown.count })).status).toBe(409);
  });
});

describe('the procedure in progress', () => {
  const line = (publishedOn: string, nature: AnnouncementRead['nature'], kind: AnnouncementRead['kind'] = 'ANNOUNCEMENT') =>
    ({ family: 'COLLECTIVE', publishedOn, nature, kind }) as AnnouncementRead;
  it('goes back to the judgment that ended the last one, within ten years', () => {
    expect(procedureInProgress([line('2026-12-04', 'OPENING_RECOVERY')], TODAY)).toHaveLength(1);
    expect(procedureInProgress([line('2026-12-04', 'END_OF_PROCEDURE'), line('2025-12-04', 'OPENING_RECOVERY')], TODAY)).toEqual([]);
    expect(procedureInProgress([line('2026-12-04', 'CLOSURE_NO_ASSETS'), line('2025-12-04', 'OPENING_LIQUIDATION')], TODAY)).toHaveLength(2);
    expect(
      procedureInProgress([line('2026-12-04', 'OPENING_SAFEGUARD'), line('2020-01-04', 'CLOSURE_PAID'), line('2019-01-04', 'OPENING_RECOVERY')], TODAY),
    ).toHaveLength(1);
    expect(procedureInProgress([line('2014-12-04', 'PLAN_RECOVERY')], TODAY)).toEqual([]);
    expect(procedureInProgress([line('2026-12-04', 'CLAIMS_FILED')], TODAY)).toEqual([]);
    expect(procedureInProgress([line('2026-12-04', 'OPENING_RECOVERY', 'CANCELLATION')], TODAY)).toEqual([]);
    expect(Object.keys(SIMULATED_DEBTORS)).toEqual(['900100001', '900100002', '900100003']);
  });
});
