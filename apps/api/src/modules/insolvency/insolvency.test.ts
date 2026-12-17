import { callsData, firmGroups, publicHolidays } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { BodaccClient, type BodaccFetch } from '../../insolvency/bodacc';
import { Clock } from '../../platform/clock';
import { dayOf } from '../../platform/format';
import { createLogger } from '../../platform/logging/logger';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import { TryLater } from '../../platform/queue/errors';
import { daysToRead, queueBodaccRead, readBodacc } from './bodacc.jobs';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });

/** A day of the BODACC, recorded then made fictitious: its SIREN fail the key of Luhn, so that no company holds them. */
const SAMPLE_DAY = '2026-12-04';
const SAMPLE = readFileSync(new URL('../../insolvency/bodacc.sample.json', import.meta.url), 'utf8');
const SAMPLE_ANSWER = (day: string) => ({ status: 200, text: day === SAMPLE_DAY ? SAMPLE : '[]' });

/** What the BODACC was asked, and what it publishes: the sample on its day, nothing on the others, unless a test says otherwise. */
const asked: string[] = [];
let published: (day: string) => { status: number; text: string } = SAMPLE_ANSWER;
const http: BodaccFetch = (url) => {
  asked.push(url);
  const day = /date'(\d{4}-\d{2}-\d{2})'/u.exec(new URL(url).searchParams.get('where') ?? '')?.[1] ?? '';
  const { status, text } = published(day);
  return Promise.resolve({ status, body: new Response(text).body });
};
/** The day it is in Paris for the watch. */
let today = SAMPLE_DAY;
/** What the readings run by a test wrote in their log. */
const said: string[] = [];
const logger = createLogger('debug', new Writable({ write: (chunk: Buffer, _encoding, done) => (said.push(chunk.toString()), done()) }));
/** A reading of the BODACC, with the rights of the application, as the task runs it. */
const read = () => readBodacc(worker.asWorker, { bodacc: new BodaccClient(http), logger, today: () => today });

/** A working day of this week of Paris (not of UTC, still Sunday on Monday night): what PostgreSQL dates today falls in it. */
const WORKING = (() => {
  const noon = Date.parse(`${dayOf(new Date())}T12:00:00Z`);
  const monday = noon - ((new Date(noon).getUTCDay() + 6) % 7) * 86_400_000;
  for (let index = 0; index < 6; index += 1) {
    const iso = new Date(monday + index * 86_400_000).toISOString().slice(0, 10);
    if (!publicHolidays(Number(iso.slice(0, 4))).has(iso)) return iso;
  }
  throw new Error('no working day this week');
})();
/** That day at this hour in Paris, whatever the season. */
const at = (day: string, time: string) => {
  const guess = Date.parse(`${day}T${time}:00Z`);
  // The date too: late in the evening, Paris is already on the next day of the guess.
  const shown = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }).format(guess);
  return new Date(2 * guess - Date.parse(`${shown.replace(' ', 'T')}:00Z`));
};
const NOW = at(WORKING, '10:30');

/** Everything of the firm that is still between brackets: a reminder may then leave. */
const fillFirm = async () => {
  const fields = firmGroups()
    .flatMap((group) => group.items)
    .find((item) => item.id === 'cabinet')!
    .blocks.flatMap((block) => block.fields);
  const samples: Record<string, string> = { siren: '732829007', iban: 'FR7630001007941234567890185', bic: 'BDFEFRPP' };
  for (const field of fields.filter((item) => PLACEHOLDER.test(item.value ?? '')))
    await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3)', [
      `firm.cabinet.${field.id}`,
      samples[field.id] ?? 'Valeur du cabinet',
      test.s.director,
    ]);
};

let reference = 90_000;
let sirens = 900_000_100;
interface Made {
  id: string;
  debtor: string;
  siren: string | null;
  email: string;
  mobile: string;
}
/**
 * A case of creditor A held by officer A unless said otherwise: its first letter sent, a postal address, a confirmed
 * e-mail and mobile, an invoice; its debtor a new company, unless one is given.
 */
const caseOf = async (
  options: {
    officer?: string | null;
    creditor?: string;
    debtor?: string;
    kind?: 'COMPANY' | 'SOLE_TRADER' | 'INDIVIDUAL';
    name?: string;
    siren?: string | null;
    closed?: boolean;
  } = {},
): Promise<Made> => {
  const { officer = test.s.officerA, creditor = test.s.creditorA, kind = 'COMPANY', closed = false } = options;
  reference += 1;
  const debtor =
    options.debtor ??
    (
      await rows<{ id: string }>('INSERT INTO debtors (kind, name, siren) VALUES ($1::debtor_kind, $2, $3) RETURNING id', [
        kind,
        options.name ?? `Veille ${reference}`,
        options.siren === undefined ? (kind === 'INDIVIDUAL' ? null : String((sirens += 1))) : options.siren,
      ])
    )[0]!.id;
  const [made] = await rows<{ id: string }>(
    `INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status, closed_on, first_letter_reference, first_letter_on,
       debtor_address, debtor_postal_code, debtor_city)
     VALUES ($1, $2, $3, $4, $5::case_status, $6, $7, '2026-09-15', '14 avenue des Tilleuls', '69003', 'Lyon') RETURNING id`,
    [
      `LGR-2026-${reference}`,
      creditor,
      debtor,
      officer,
      closed ? 'SETTLED' : 'REMINDER',
      closed ? '2026-11-30' : null,
      `LR-2026-${String(reference).slice(-4)}`,
    ],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, $3, '2026-08-15', '2026-09-14', 1860000, 1860000)",
    [made!.id, creditor, `F-${reference}`],
  );
  const email = `compta${reference}@debiteur.example`;
  const mobile = `06${String(reference).padStart(8, '0')}`;
  await rows(
    `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, is_primary) VALUES
     ($1, $2, 'EMAIL', 'Comptabilité', $3, $3, 'CREDITOR', 'VERIFIED', true), ($1, $2, 'PHONE', 'Mobile', $4, $4, 'CREDITOR', 'VERIFIED', true)`,
    [made!.id, creditor, email, mobile],
  );
  const [found] = await rows<{ siren: string | null }>('SELECT siren FROM debtors WHERE id = $1', [debtor]);
  return { id: made!.id, debtor, siren: found!.siren, email, mobile };
};

let bodaccNumber = 0;
/** A notice kept for this SIREN, as the reading writes it: the opening of a receivership unless said otherwise. */
const noticeFor = async (
  siren: string | null,
  notice: { kind?: string; family?: string; nature?: string; judgedOn?: string | null; publishedOn?: string; court?: string | null } = {},
) => {
  bodaccNumber += 1;
  const bodaccId = `B2026${String(bodaccNumber).padStart(8, '0')}`;
  const [row] = await rows<{ id: string }>(
    `INSERT INTO insolvency_notices (siren, bodacc_id, kind, published_on, family, nature, judged_on, court, url)
     VALUES ($1, $2, $3::insolvency_kind, $4, $5::insolvency_family, $6::insolvency_nature, $7, $8, $9) RETURNING id`,
    [
      siren,
      bodaccId,
      notice.kind ?? 'ANNOUNCEMENT',
      notice.publishedOn ?? '2026-12-04',
      notice.family ?? 'OPENING',
      notice.nature ?? 'OPENING_RECOVERY',
      notice.judgedOn === undefined ? '2026-12-01' : notice.judgedOn,
      notice.court === undefined ? 'Tribunal de commerce de Lyon' : notice.court,
      `https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:${bodaccId}`,
    ],
  );
  return row!.id;
};

const events = (caseId: string, kind: string) =>
  rows<{ title: string; detail: string | null; tone: string; visible_to_creditor: boolean }>(
    'SELECT title, detail, tone::text AS tone, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = $2 ORDER BY occurred_at',
    [caseId, kind],
  );
/** The procedure as the page of the case shows it to `as`. */
const procedureOn = async (as: string, caseId: string) => {
  const answer = await call(as, 'GET', `/cases/${caseId}`);
  expect(answer.status).toBe(200);
  return (answer.body as { insolvency: Record<string, unknown> | null }).insolvency;
};
const lift = (as: string, caseId: string, body: { notice: string; count: number; reason?: string }) =>
  call(as, 'POST', `/cases/${caseId}/insolvency-lift`, { reason: 'Accord écrit du mandataire judiciaire', ...body });
const sendings = (caseId: string) =>
  rows<{ status: string; failure: string | null }>('SELECT status::text AS status, failure FROM sendings WHERE case_id = $1 ORDER BY created_at', [caseId]);

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test, { bodacc: { http, today: () => today }, now: () => NOW });
  vi.spyOn(test.app.get(Clock), 'now').mockReturnValue(NOW);
  await fillFirm();
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the days read', () => {
  it('are today and the six days before, from the day after the last one read, never more than fourteen days back', () => {
    const span = (days: string[]) => [days[0], days.at(-1), days.length];
    // Never read: the fourteen days.
    expect(span(daysToRead('2026-12-04', null))).toEqual(['2026-11-21', '2026-12-04', 14]);
    // Read this morning: the DILA publishes some days late, the week is read again.
    expect(span(daysToRead('2026-12-04', '2026-12-04'))).toEqual(['2026-11-28', '2026-12-04', 7]);
    // Days missed (worker stopped, BODACC unreachable): from the day after the last one read.
    expect(span(daysToRead('2026-12-04', '2026-11-25'))).toEqual(['2026-11-26', '2026-12-04', 9]);
    expect(span(daysToRead('2026-12-04', '2026-10-01'))).toEqual(['2026-11-21', '2026-12-04', 14]);
    expect(daysToRead('2027-01-02', '2027-01-01')).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

describe('the reading of the BODACC', () => {
  let company: Made;
  let other: Made;
  let trader: Made;
  let closed: Made;
  beforeAll(async () => {
    // A company with a case for creditor A (officer A) and one for creditor B held by nobody; a sole trader (officer B), named
    // by the same register; a debtor whose only case is closed.
    company = await caseOf({ siren: '900000002', name: 'Atelier Rhône' });
    other = await caseOf({ debtor: company.debtor, creditor: test.s.creditorB, officer: null });
    trader = await caseOf({ siren: '900000003', kind: 'SOLE_TRADER', name: 'Menuiserie Vienne', officer: test.s.officerB });
    closed = await caseOf({ siren: '900000004', name: 'Grenoble Clos', closed: true });
  });

  it('downloads whole days, keeps the notices that name a debtor of an open case, and tells each of its cases', async () => {
    expect(await read()).toEqual({ kept: 2, told: 3 });
    // Fourteen whole days asked, never a debtor: no SIREN leaves.
    expect(asked).toHaveLength(14);
    for (const url of asked) expect(url).not.toMatch(/\d{9}/u);
    expect(await rows("SELECT siren, bodacc_id, nature::text AS nature FROM insolvency_notices WHERE bodacc_id LIKE 'A%' ORDER BY bodacc_id")).toEqual([
      { siren: '900000002', bodacc_id: 'A202600000101', nature: 'OPENING_RECOVERY' },
      { siren: '900000003', bodacc_id: 'A202600000102', nature: 'OPENING_LIQUIDATION' },
    ]);
    const reads = await rows<{ day: string; notices: number; matched: number }>('SELECT day::text AS day, notices, matched FROM insolvency_reads ORDER BY day');
    expect(reads).toHaveLength(14);
    expect(reads[0]).toEqual({ day: '2026-11-21', notices: 0, matched: 0 });
    expect(reads.at(-1)).toEqual({ day: SAMPLE_DAY, notices: 10, matched: 2 });
    // A line in the history of each open case of the debtor, whatever its creditor; never shown to the creditor (question 346).
    const opening = {
      title: 'Procédure collective publiée au BODACC',
      detail: 'Redressement judiciaire ouvert le 01/12/2026 (BODACC du 04/12/2026)',
      tone: 'danger',
      visible_to_creditor: false,
    };
    expect(await events(company.id, 'INSOLVENCY_PUBLISHED')).toEqual([opening]);
    expect(await events(other.id, 'INSOLVENCY_PUBLISHED')).toEqual([opening]);
    expect(await events(trader.id, 'INSOLVENCY_PUBLISHED')).toEqual([
      { ...opening, detail: 'Liquidation judiciaire ouverte le 02/12/2026 (BODACC du 04/12/2026)' },
    ]);
    expect(await events(closed.id, 'INSOLVENCY_PUBLISHED')).toEqual([]);
    // Its officer and the manager are told (17/12/2026: the manager also for a case with an officer).
    const told = async (as: string) => (await call(as, 'GET', '/notifications')).body as { text: string; href: string }[];
    expect(await told('officerA')).toContainEqual(
      expect.objectContaining({
        text: 'Atelier Rhône fait l’objet d’une procédure collective publiée au BODACC : les envois du dossier sont suspendus. Déclarer la créance au mandataire judiciaire dans les 2 mois de la publication au BODACC',
        href: `/debiteurs/${company.id}`,
      }),
    );
    expect(await told('manager')).toContainEqual(expect.objectContaining({ href: `/debiteurs/${other.id}` }));
    expect(await told('officerB')).toContainEqual(
      expect.objectContaining({
        text: 'Menuiserie Vienne fait l’objet d’une procédure collective publiée au BODACC : les envois du dossier sont suspendus. Déclarer la créance au mandataire judiciaire dans les 2 mois de la publication au BODACC',
        href: `/debiteurs/${trader.id}`,
      }),
    );
    expect(await rows("SELECT 1 FROM notifications WHERE kind::text = 'DEBTOR_INSOLVENT' AND case_id = $1", [closed.id])).toEqual([]);
    // What could not be read is counted, never quoted; no SIREN in a log.
    expect(said.some((line) => line.includes('bodacc notices not understood'))).toBe(true);
    for (const line of [...said, ...test.logs]) expect(line).not.toMatch(/90000000[2-7]/u);
  });

  it('reads the recent days again without writing nor telling anything twice', async () => {
    asked.length = 0;
    expect(await read()).toEqual({ kept: 2, told: 0 });
    expect(asked).toHaveLength(7);
    expect(await rows("SELECT count(*)::int AS count FROM insolvency_notices WHERE bodacc_id LIKE 'A%'")).toEqual([{ count: 2 }]);
    expect(await rows("SELECT count(*)::int AS count FROM case_events WHERE kind = 'INSOLVENCY_PUBLISHED'")).toEqual([{ count: 3 }]);
    // Three cases: their officers and the manager, never twice.
    expect(await rows("SELECT count(*)::int AS count FROM notifications WHERE kind::text = 'DEBTOR_INSOLVENT'")).toEqual([{ count: 5 }]);
  });

  it('follows the SIREN of the debtor as it is now: corrected, it makes or unmakes the link', async () => {
    expect(await procedureOn('officerB', trader.id)).toMatchObject({ nature: 'OPENING_LIQUIDATION', count: 1 });
    // The SIREN of the sole trader was mistyped: corrected, the case is no longer suspended, its history stays.
    await rows("UPDATE debtors SET siren = '900000012' WHERE id = $1", [trader.debtor]);
    expect(await procedureOn('officerB', trader.id)).toBeNull();
    expect(await events(trader.id, 'INSOLVENCY_PUBLISHED')).toHaveLength(1);
    // The debtor who holds it now is suspended at once, and told with the next reading.
    const newcomer = await caseOf({ siren: '900000003', name: 'Menuiserie Vienne et fils' });
    expect(await procedureOn('officerA', newcomer.id)).toMatchObject({ nature: 'OPENING_LIQUIDATION', count: 1 });
    expect((await call('officerA', 'POST', '/cases/reminders/preview', { ids: [newcomer.id] })).body).toEqual({
      items: [{ id: newcomer.id, template: null, reason: 'DEBTOR_INSOLVENT' }],
    });
    expect(await events(newcomer.id, 'INSOLVENCY_PUBLISHED')).toEqual([]);
    // A debtor named by a notice of a recent day, whose case was opened since: kept when that day is read again.
    const filed = await caseOf({ siren: '900000005', name: 'Transports Isère' });
    expect(await procedureOn('officerA', filed.id)).toBeNull();
    expect(await read()).toEqual({ kept: 3, told: 2 });
    expect(await events(newcomer.id, 'INSOLVENCY_PUBLISHED')).toHaveLength(1);
    // Not an opening: no day to declare the claim before.
    expect(await procedureOn('officerA', filed.id)).toMatchObject({ family: 'FILING', nature: 'CLAIMS_FILED', claimDeadline: null });
    expect(await events(trader.id, 'INSOLVENCY_PUBLISHED')).toHaveLength(1);
  });

  it('stops at a day it cannot read, and keeps the days read before it', async () => {
    today = '2026-12-11';
    published = (day) => (day === '2026-12-08' ? { status: 503, text: 'Indisponible' } : { status: 200, text: '[]' });
    said.length = 0;
    const failed = await read().catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(TryLater);
    expect((failed as TryLater).code).toBe('PROVIDER_FAILED');
    expect(await rows('SELECT day::text AS day FROM insolvency_reads WHERE day > $1 ORDER BY day', [SAMPLE_DAY])).toEqual([
      { day: '2026-12-05' },
      { day: '2026-12-06' },
      { day: '2026-12-07' },
    ]);
    expect(said.some((line) => line.includes('bodacc day not read') && line.includes('PROVIDER_FAILED'))).toBe(true);
    // Nothing of what the BODACC answered.
    expect(said.join('')).not.toContain('Indisponible');
    published = SAMPLE_ANSWER;
  });

  it('is queued by the clock once a day, and run by the worker as a task of the application', async () => {
    expect(await queueBodaccRead(worker.asWorker)).toBe(true);
    expect(await queueBodaccRead(worker.asWorker)).toBe(false);
    expect(await rows("SELECT queue, payload FROM outbox WHERE name = 'bodacc-read'")).toEqual([{ queue: 'maintenance', payload: {} }]);
    await worker.run();
    expect(await rows("SELECT done_at IS NOT NULL AS done, failure FROM outbox WHERE name = 'bodacc-read'")).toEqual([{ done: true, failure: null }]);
    // From the day after the last one read.
    expect(await rows('SELECT day::text AS day FROM insolvency_reads WHERE day > $1 ORDER BY day', ['2026-12-07'])).toEqual(
      ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'].map((day) => ({ day })),
    );
    expect(test.logs.some((line) => line.includes('"bodacc read"'))).toBe(true);
  });
});

describe('a debtor in a collective procedure', () => {
  it('receives no reminder, letter nor payment link, whoever asks and however', async () => {
    const made = await caseOf();
    await noticeFor(made.siren);
    const refusal = [409, { code: 'DEBTOR_INSOLVENT' }];
    const answer = async (asking: ReturnType<typeof call>) => {
      const { status, body } = await asking;
      return [status, body];
    };
    for (const body of [
      { channel: 'EMAIL', template: 'FRIENDLY', recipient: made.email, message: 'Bonjour' },
      { channel: 'REGISTERED_LETTER', template: 'FORMAL_NOTICE', recipient: '14 avenue des Tilleuls, 69003 Lyon' },
    ])
      expect(await answer(call('officerA', 'POST', `/cases/${made.id}/reminders`, body))).toEqual(refusal);
    expect((await call('officerA', 'POST', '/cases/reminders/preview', { ids: [made.id] })).body).toEqual({
      items: [{ id: made.id, template: null, reason: 'DEBTOR_INSOLVENT' }],
    });
    expect((await call('manager', 'POST', '/cases/reminders', { items: [{ id: made.id, template: 'FRIENDLY' }] })).body).toEqual({
      queued: 0,
      skipped: [{ id: made.id, reason: 'DEBTOR_INSOLVENT' }],
    });
    // Rédiger un courrier: neither sent, nor posted by hand, nor downloaded.
    for (const channel of ['EMAIL_PDF', 'LETTER', 'REGISTERED_LETTER', 'DOWNLOAD'])
      expect(
        await answer(
          call('officerA', 'POST', '/documents/compose', {
            template: 'FIRM',
            caseIds: [made.id],
            filters: null,
            expected: 1,
            channel,
            delay: 15,
            months: 4,
            options: { table: true, pay: true, indemnity: true },
          }),
        ),
      ).toEqual(refusal);
    expect(await answer(call('officerA', 'POST', '/documents/compose/draft', { template: 'FRIENDLY', caseId: made.id }))).toEqual(refusal);
    for (const link of [
      { channel: 'SMS', recipient: made.mobile },
      { channel: 'EMAIL', recipient: made.email },
    ])
      expect(await answer(call('manager', 'POST', `/cases/${made.id}/payment-links`, link))).toEqual(refusal);
    expect(await sendings(made.id)).toEqual([]);
    expect(await rows("SELECT name FROM outbox WHERE payload ->> 'case' = $1", [made.id])).toEqual([]);
  });

  it('is offered to nobody in the queue of the calls, neither planned nor to call back', async () => {
    const made = await caseOf();
    await rows(
      "INSERT INTO planned_reminders (case_id, creditor_id, kind, due_on, title, created_by) VALUES ($1, $2, 'CALL', $3, 'Rappeler la comptabilité', $4)",
      [made.id, test.s.creditorA, WORKING, test.s.manager],
    );
    await worker.asWorker((tx) => tx.$queryRaw`SELECT app.record_incoming_call(${made.mobile}, '201', ${`missed-${reference}`})`);
    const offered = async () =>
      callsData
        .parse((await call('officerA', 'GET', '/calls')).body)
        .targets.filter((item) => item.caseId === made.id)
        .map((item) => item.kind);
    expect(await offered()).toContain('MISSED');
    await noticeFor(made.siren);
    expect(await offered()).toEqual([]);
  });

  it('stops a reminder asked before the publication: it never leaves', async () => {
    const made = await caseOf();
    const asked = await call('officerA', 'POST', `/cases/${made.id}/reminders`, {
      channel: 'EMAIL',
      template: 'FRIENDLY',
      recipient: made.email,
      message: 'Bonjour',
    });
    expect(asked.status).toBe(204);
    await noticeFor(made.siren);
    await worker.run().catch(() => undefined);
    expect(await sendings(made.id)).toEqual([{ status: 'FAILED', failure: 'DEBTOR_INSOLVENT' }]);
    expect(worker.simulated.filter((message) => message.to === made.email)).toEqual([]);
  });
});

describe('the case of a debtor in a collective procedure', () => {
  it('shows the latest notice, how many there are, and the day to declare the claim before', async () => {
    const made = await caseOf();
    const opening = await noticeFor(made.siren);
    expect(await procedureOn('officerA', made.id)).toEqual({
      notice: opening,
      count: 1,
      kind: 'ANNOUNCEMENT',
      family: 'OPENING',
      nature: 'OPENING_RECOVERY',
      judgedOn: '2026-12-01',
      publishedOn: '2026-12-04',
      court: 'Tribunal de commerce de Lyon',
      url: expect.stringMatching(/^https:\/\/www\.bodacc\.fr\/pages\/annonces-commerciales-detail\/\?q\.id=id:B2026\d{8}$/u) as string,
      // Two months after the publication (art. R. 622-24 du Code de commerce).
      claimDeadline: '2027-02-04',
      // No mandataire named by this notice (17/12/2026).
      administrator: null,
      canLift: false,
    });
    // « Lever la suspension »: the manager; the Director only on a case of their own.
    expect(await procedureOn('manager', made.id)).toMatchObject({ canLift: true });
    expect(await procedureOn('managerAlone', made.id)).toMatchObject({ canLift: true });
    expect(await procedureOn('director', made.id)).toMatchObject({ canLift: false });
    // A ruling published since: the latest notice is shown; the day stays the one of the opening.
    const ruling = await noticeFor(made.siren, {
      family: 'RULING',
      nature: 'CONVERSION_LIQUIDATION',
      judgedOn: '2026-12-15',
      publishedOn: '2026-12-18',
      court: null,
    });
    expect(await procedureOn('officerA', made.id)).toMatchObject({
      notice: ruling,
      count: 2,
      nature: 'CONVERSION_LIQUIDATION',
      court: null,
      claimDeadline: '2027-02-04',
    });
    // An individual without a SIREN, a case closed: nothing.
    const person = await caseOf({ kind: 'INDIVIDUAL' });
    expect(await procedureOn('officerA', person.id)).toBeNull();
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = '2026-12-05' WHERE id = $1", [made.id]);
    expect(await procedureOn('officerA', made.id)).toBeNull();
  });
});

describe("the procedure in the creditor's space (question 346)", () => {
  const portalOf = async (as: string, caseId: string) => {
    const answer = await test.call('GET', '/partner/portal/cases', { as });
    expect(answer.status).toBe(200);
    return (answer.body as { items: { id: string; insolvency: Record<string, unknown> | null }[] }).items.find((item) => item.id === caseId);
  };
  it('shows the notice told to the case and not lifted, with the day to declare the claim before, to its creditor alone', async () => {
    const made = await caseOf();
    const opening = await noticeFor(made.siren);
    // Not told to the case yet: nothing.
    expect((await portalOf('partnerA', made.id))?.insolvency).toBeNull();
    await rows('INSERT INTO case_insolvencies (case_id, creditor_id, notice_id) VALUES ($1, $2, $3)', [made.id, test.s.creditorA, opening]);
    expect((await portalOf('partnerA', made.id))?.insolvency).toEqual({
      kind: 'ANNOUNCEMENT',
      nature: 'OPENING_RECOVERY',
      judgedOn: '2026-12-01',
      publishedOn: '2026-12-04',
      claimDeadline: '2027-02-04',
    });
    // Another creditor reads neither the case nor the notice.
    expect(await portalOf('partnerB', made.id)).toBeUndefined();
    // Lifted: nothing more.
    expect((await lift('manager', made.id, { notice: opening, count: 1 })).status).toBe(204);
    expect((await portalOf('partnerA', made.id))?.insolvency).toBeNull();
  });
});

describe('« Lever la suspension »', () => {
  it('is for the manager, with a reason, as the case showed it; a notice published afterwards suspends again', async () => {
    const made = await caseOf();
    const opening = await noticeFor(made.siren);
    // A claims officer, the Director on a case held by someone else, an officer who claims to be the Director: never.
    for (const as of ['officerA', 'director', 'liar']) expect((await lift(as, made.id, { notice: opening, count: 1 })).status).toBe(403);
    // A reason of a few words; a case nobody can find.
    expect((await lift('manager', made.id, { notice: opening, count: 1, reason: 'Accord' })).status).toBe(422);
    expect((await lift('manager', randomUUID(), { notice: opening, count: 1 })).status).toBe(404);
    // Not what the case showed: nothing is lifted.
    expect((await lift('manager', made.id, { notice: opening, count: 2 })).body).toEqual({ code: 'CHANGED' });
    expect((await lift('manager', made.id, { notice: randomUUID(), count: 1 })).body).toEqual({ code: 'CHANGED' });
    expect(await rows('SELECT 1 FROM case_insolvencies WHERE case_id = $1 AND lifted_at IS NOT NULL', [made.id])).toEqual([]);
    const lifted = await lift('manager', made.id, { notice: opening, count: 1, reason: '  Plan de redressement respecté, accord du mandataire  ' });
    expect(lifted.status).toBe(204);
    expect(await procedureOn('officerA', made.id)).toBeNull();
    expect(await events(made.id, 'INSOLVENCY_LIFTED')).toEqual([
      {
        title: 'Suspension levée malgré la procédure collective',
        detail: 'Plan de redressement respecté, accord du mandataire',
        tone: 'warning',
        visible_to_creditor: false,
      },
    ]);
    expect(
      await rows("SELECT entity_type, params, actor_id FROM audit_log WHERE entity_id = $1 AND action = 'INSOLVENCY_SUSPENSION_LIFTED'", [made.id]),
    ).toEqual([{ entity_type: 'case', params: { count: 1 }, actor_id: test.s.manager }]);
    // The reminders may leave again.
    expect((await call('officerA', 'POST', '/cases/reminders/preview', { ids: [made.id] })).body).toMatchObject({ items: [{ id: made.id, reason: null }] });
    // Nothing left to lift.
    expect((await lift('manager', made.id, { notice: opening, count: 1 })).body).toEqual({ code: 'CHANGED' });
    // A notice published afterwards suspends the case again: it alone is shown, and lifted.
    const conversion = await noticeFor(made.siren, { family: 'RULING', nature: 'CONVERSION_LIQUIDATION', publishedOn: '2026-12-18' });
    expect(await procedureOn('manager', made.id)).toMatchObject({ notice: conversion, count: 1, claimDeadline: null, canLift: true });
    expect((await call('officerA', 'POST', '/cases/reminders/preview', { ids: [made.id] })).body).toEqual({
      items: [{ id: made.id, template: null, reason: 'DEBTOR_INSOLVENT' }],
    });
  });

  it('is for the Director on a case of their own, and never on a closed case', async () => {
    const mine = await caseOf({ officer: test.s.director });
    const notice = await noticeFor(mine.siren);
    expect(await procedureOn('director', mine.id)).toMatchObject({ canLift: true });
    expect((await lift('director', mine.id, { notice, count: 1 })).status).toBe(204);
    expect(await procedureOn('director', mine.id)).toBeNull();
    const closed = await caseOf();
    const late = await noticeFor(closed.siren);
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = '2026-12-05' WHERE id = $1", [closed.id]);
    expect((await lift('manager', closed.id, { notice: late, count: 1 })).body).toEqual({ code: 'CHANGED' });
  });
});
