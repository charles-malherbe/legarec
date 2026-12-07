import { firmGroups } from '@legarec/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { databaseCode } from '../../platform/database/codes';
import type { Actor } from '../../platform/database/actor';
import { dayOf } from '../../platform/format';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import { reportNoticeData } from './report-notices.jobs';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const pad = (value: number) => String(value).padStart(2, '0');
// Days of the current month, whenever the tests run: the month reported is always the one before.
const thisMonth = dayOf(new Date()).slice(0, 7);
const previous = (() => {
  const [year, month] = thisMonth.split('-').map(Number) as [number, number];
  return month === 1 ? `${year - 1}-12` : `${year}-${pad(month - 1)}`;
})();
const at = (day: number, time = '09:00') => `${thisMonth}-${pad(day)} ${time} Europe/Paris`;
/** The clock of the worker, at a chosen time. */
const clock = async (when: string) =>
  (await worker.asWorker((tx) => tx.$queryRaw<{ queued: number }[]>`SELECT app.queue_report_notices(${when}::timestamptz) AS queued`))[0]!.queued;
const tasks = () =>
  rows<{ actor_kind: string; actor_id: string; payload: Record<string, string>; failure: string | null }>(
    "SELECT actor_kind::text, actor_id, payload, failure FROM outbox WHERE name = 'report-notice' ORDER BY actor_id",
  );
const mandate = (creditor: string, startsOn: string, day: number) =>
  rows(
    `INSERT INTO mandates (creditor_id, starts_on, amicable_rate_bp, litigation_rate_bp, plan_months_without_consent, discount_max_bp, litigation_needs_consent, interest_mode, fixed_indemnity, reporting_day, scenario)
     VALUES ($1, $2, 800, 1200, 6, 500, true, 'NONE', true, $3, 'BUSINESS')`,
    [creditor, startsOn, day],
  );
/** Only the creditor under test waits for its notice: every other one is noted as told. */
const only = async (creditor: string) => {
  await rows("UPDATE creditors SET report_notice_month = '2999-01-01' WHERE id <> $1", [creditor]);
  await rows('UPDATE creditors SET report_notice_month = NULL WHERE id = $1', [creditor]);
  await rows("DELETE FROM outbox WHERE name = 'report-notice'");
  worker.simulated.splice(0);
};

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
  await mandate(test.s.creditorA, '2020-01-01', 5);
  // Nothing between brackets in the message: the values of the firm are given.
  const fields = firmGroups()
    .flatMap((group) => group.items)
    .find((item) => item.id === 'cabinet')!
    .blocks.flatMap((block) => block.fields);
  for (const field of fields.filter((item) => PLACEHOLDER.test(item.value ?? '')))
    await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
      `firm.cabinet.${field.id}`,
      ({ siren: '732829007', iban: 'FR7630001007941234567890185', bic: 'BDFEFRPP' } as Record<string, string>)[field.id] ?? 'Valeur du cabinet',
      test.s.director,
    ]);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the notice « Votre rapport mensuel est disponible » (proposition 13)', () => {
  it('leaves on the reporting day of the mandate, from 8:00, once, to each active account of the creditor', async () => {
    await only(test.s.creditorA);
    // An account invited, not yet active: nothing for it.
    await rows(
      "INSERT INTO users (role, status, first_name, last_name, email, creditor_id) VALUES ('CREDITOR', 'INVITED', 'Ines', 'Test', 'ines@exemple.test', $1)",
      [test.s.creditorA],
    );
    expect(await clock(at(4))).toBe(0);
    expect(await clock(at(5, '07:59'))).toBe(0);
    expect(await clock(at(5))).toBe(1);
    expect(await clock(at(5, '16:00'))).toBe(0);
    expect(await clock(at(9))).toBe(0);
    // In the name of its recipient, with the month only.
    expect(await tasks()).toEqual([{ actor_kind: 'CREDITOR', actor_id: test.s.partnerA, payload: { month: `${previous}-01` }, failure: null }]);
    expect(await rows('SELECT report_notice_month::text AS month FROM creditors WHERE id = $1', [test.s.creditorA])).toEqual([{ month: `${previous}-01` }]);

    await worker.run();
    expect((await tasks()).map((task) => task.failure)).toEqual([null]);
    const sent = worker.simulated.splice(0);
    expect(sent).toHaveLength(1);
    const { report } = reportNoticeData(previous, 'Paula', test.config.PARTNER_PORTAL_URL);
    expect(sent[0]).toMatchObject({ to: 'paula@exemple.test', subject: `Votre rapport mensuel est disponible : ${report.month_label}` });
    const html = sent[0]!.html;
    expect(html).toContain('Bonjour Paula,');
    expect(html).toContain(report.period_label);
    expect(html).toContain(`href="${test.config.PARTNER_PORTAL_URL}/releves"`);
    expect(html).not.toMatch(/\{\{|undefined|\[object/u);
    // Nothing of a debtor: the report waits in the space.
    expect(html).not.toContain('Débiteur UN');
  });

  it('catches up a day the clock missed, never twice for the same month', async () => {
    await only(test.s.creditorA);
    expect(await clock(at(12))).toBe(1);
    expect(await clock(at(13))).toBe(0);
    await worker.run();
    expect(worker.simulated.splice(0).map((message) => message.to)).toEqual(['paula@exemple.test']);
  });

  it('is not sent without a mandate in force, for a month before the first mandate, nor to a closed space', async () => {
    // Creditor B has no mandate yet: nothing, and nothing noted.
    await only(test.s.creditorB);
    expect(await clock(at(5))).toBe(0);
    expect(await rows('SELECT report_notice_month FROM creditors WHERE id = $1', [test.s.creditorB])).toEqual([{ report_notice_month: null }]);
    // Its first mandate starts this month: the month before has no report. Noted, never told.
    await mandate(test.s.creditorB, `${thisMonth}-01`, 1);
    expect(await clock(at(5))).toBe(0);
    expect(await rows('SELECT report_notice_month::text AS month FROM creditors WHERE id = $1', [test.s.creditorB])).toEqual([{ month: `${previous}-01` }]);
    // A space closed by the firm.
    await only(test.s.creditorA);
    await rows('UPDATE creditors SET portal_enabled = false WHERE id = $1', [test.s.creditorA]);
    try {
      expect(await clock(at(5))).toBe(0);
    } finally {
      await rows('UPDATE creditors SET portal_enabled = true WHERE id = $1', [test.s.creditorA]);
    }
    expect(await tasks()).toEqual([]);
  });

  it('is queued by the clock alone, and leaves nothing for an account disabled since', async () => {
    const queue = (actor: Actor) =>
      test.pool.run(actor, (tx) => tx.$queryRaw`SELECT app.queue_report_notices()`).catch((error: unknown) => databaseCode(error) ?? String(error));
    expect(await queue({ kind: 'partner', userId: test.s.partnerA, creditorId: test.s.creditorA })).toBe('42501');
    expect(await queue({ kind: 'staff', userId: test.s.director, role: 'DIRECTOR', delegations: [] })).toBe('42501');
    expect(await queue({ kind: 'anonymous' })).toBe('42501');

    await only(test.s.creditorA);
    expect(await clock(at(5))).toBe(1);
    await rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE id = $1", [test.s.partnerA]);
    try {
      await worker.run();
      expect(worker.simulated.splice(0)).toEqual([]);
      expect((await tasks()).map((task) => task.failure)).toEqual(['AUTHOR_GONE']);
    } finally {
      await rows("UPDATE users SET status = 'ACTIVE', disabled_at = NULL WHERE id = $1", [test.s.partnerA]);
    }
  });

  it('names the month and its dates', () => {
    expect(reportNoticeData('2026-11', 'Paula', 'https://partenaires.legarec.fr')).toEqual({
      action_url: 'https://partenaires.legarec.fr/releves',
      recipient: { first_name: 'Paula' },
      report: { month_label: 'novembre 2026', period_label: 'du 01/11/2026 au 30/11/2026' },
    });
    expect(reportNoticeData('2028-02', '', 'https://partenaires.legarec.fr').report.period_label).toBe('du 01/02/2028 au 29/02/2028');
    expect(reportNoticeData('2027-12', 'X', 'https://p').report.month_label).toBe('décembre 2027');
  });
});
