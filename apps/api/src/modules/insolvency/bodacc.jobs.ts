import { insolvencyDetail } from '@legarec/contracts';
import { ProviderRefused } from '../../emails/resend';
import type { BodaccClient, BodaccNotice } from '../../insolvency/bodacc';
import type { Transaction } from '../../platform/database/database';
import { dayOf } from '../../platform/format';
import type { AppLogger } from '../../platform/logging/logger';
import { TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';

export interface BodaccWatch {
  bodacc: Pick<BodaccClient, 'day'>;
  logger: AppLogger;
  /** The day in Paris (`dayOf`); given by the tests. */
  today?: () => string;
}

/** Days read again each morning, today included: the DILA publishes some days late, some on a Sunday. */
const RECENT_DAYS = 7;
/** How far back a reading goes after days without one (worker stopped, BODACC unreachable), from the last day read. */
const CATCH_UP_DAYS = 14;
/** Cases told by one reading: a few seconds of work; the others with the next one. */
const TOLD_AT_ONCE = 500;

const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/**
 * The days to read, in order: from the day after the last one read, but always today and the six days before it, and
 * never more than fourteen days back.
 */
export function daysToRead(today: string, last: string | null): string[] {
  const floor = shift(today, -(CATCH_UP_DAYS - 1));
  const recent = shift(today, -(RECENT_DAYS - 1));
  const after = last ? shift(last, 1) : floor;
  const from = [after < recent ? after : recent, floor].sort().at(-1) ?? recent;
  const days: string[] = [];
  for (let day = from; day <= today; day = shift(day, 1)) days.push(day);
  return days;
}

/** The code of a failure of the BODACC, for the log and the table of the tasks: never what it answered. */
const failureOf = (error: unknown) =>
  error instanceof ProviderRefused || (error instanceof Error && /^PROVIDER_[A-Z_]+$/u.test(error.message)) ? (error as Error).message : 'PROVIDER_FAILED';

/**
 * The lines kept of a day: a notice and a SIREN of a debtor with an open case. The SIREN of anybody else stays where it
 * was read. Written once (a day read again adds nothing it already has); the day is noted as read, with its numbers.
 */
async function keep(tx: Transaction, day: string, read: { notices: readonly BodaccNotice[]; total: number }): Promise<number> {
  const sirens = [...new Set(read.notices.flatMap((notice) => notice.sirens))];
  const debtors = sirens.length
    ? await tx.debtor.findMany({
        where: { siren: { in: sirens }, anonymizedAt: null, cases: { some: { closedOn: null, anonymizedAt: null } } },
        select: { siren: true },
      })
    : [];
  const ours = new Set(debtors.flatMap((debtor) => (debtor.siren ? [debtor.siren] : [])));
  const lines = read.notices.flatMap((notice) =>
    notice.sirens
      .filter((siren) => ours.has(siren))
      .map((siren) => ({
        siren,
        bodaccId: notice.bodaccId,
        kind: notice.kind,
        publishedOn: asDate(notice.publishedOn),
        family: notice.family,
        nature: notice.nature,
        judgedOn: notice.judgedOn ? asDate(notice.judgedOn) : null,
        court: notice.court,
        administrator: notice.administrator,
        url: notice.url,
      })),
  );
  if (lines.length) await tx.insolvencyNotice.createMany({ data: lines, skipDuplicates: true });
  await tx.insolvencyRead.upsert({
    where: { day: asDate(day) },
    create: { day: asDate(day), notices: read.total, matched: lines.length },
    update: { notices: read.total, matched: lines.length, readAt: new Date() },
  });
  return lines.length;
}

/**
 * Every open case of a debtor named by a notice kept, all creditors, told once of each notice (`app.tell_insolvency`): a
 * line in its history, a notification to its officer or to the manager. A case opened since for that debtor, or whose
 * SIREN was corrected to that one, is told with the next reading; its sendings are suspended at once.
 */
export async function tell(tx: Transaction): Promise<number> {
  const notices = await tx.insolvencyNotice.findMany({
    orderBy: [{ publishedOn: 'asc' }, { recordedAt: 'asc' }, { id: 'asc' }],
    select: { id: true, siren: true, kind: true, nature: true, judgedOn: true, publishedOn: true },
  });
  if (!notices.length) return 0;
  const cases = await tx.case.findMany({
    where: { closedOn: null, anonymizedAt: null, debtor: { siren: { in: [...new Set(notices.map((notice) => notice.siren))] } } },
    orderBy: { id: 'asc' },
    select: { id: true, debtor: { select: { siren: true } }, insolvencies: { select: { noticeId: true } } },
  });
  let told = 0;
  for (const one of cases) {
    const known = new Set(one.insolvencies.map((line) => line.noticeId));
    for (const notice of notices) {
      if (told >= TOLD_AT_ONCE) return told;
      if (notice.siren !== one.debtor.siren || known.has(notice.id)) continue;
      const detail = insolvencyDetail({
        kind: notice.kind,
        nature: notice.nature,
        judgedOn: notice.judgedOn ? isoDay(notice.judgedOn) : null,
        publishedOn: isoDay(notice.publishedOn),
      });
      const [row] = await tx.$queryRaw<{ told: boolean }[]>`SELECT app.tell_insolvency(${one.id}::uuid, ${notice.id}::uuid, ${detail}) AS told`;
      if (row?.told) told += 1;
    }
  }
  return told;
}

/**
 * The reading of the BODACC: each day to read downloaded whole, outside any transaction, then compared here in one
 * transaction per day; then the cases told. A day that cannot be read stops the reading where it is: the days read stay
 * read, and the task is tried again an hour later (`TryLater`).
 */
export async function readBodacc(
  asApplication: Run,
  { bodacc, logger, today = () => dayOf(new Date()) }: BodaccWatch,
): Promise<{ kept: number; told: number }> {
  const now = today();
  const last = await asApplication((tx) => tx.insolvencyRead.findFirst({ orderBy: { day: 'desc' }, select: { day: true } }));
  let kept = 0;
  for (const day of daysToRead(now, last ? isoDay(last.day) : null)) {
    let read: Awaited<ReturnType<BodaccWatch['bodacc']['day']>>;
    try {
      read = await bodacc.day(day);
    } catch (error) {
      const errorType = failureOf(error);
      logger.warn({ kind: 'bodacc', errorType }, 'bodacc day not read');
      throw new TryLater(errorType);
    }
    if (read.skipped) logger.warn({ kind: 'bodacc', count: read.skipped }, 'bodacc notices not understood');
    kept += await asApplication((tx) => keep(tx, day, read));
  }
  const told = await asApplication((tx) => tell(tx));
  logger.info({ kind: 'bodacc', count: told }, 'bodacc read');
  return { kept, told };
}

/** The tasks of the watch: the reading, queued by the clock, done with the rights of the application. */
export function bodaccJobs(watch: BodaccWatch): Record<string, JobDefinition> {
  return {
    'bodacc-read': {
      from: ['SYSTEM'],
      // Written once and told once: read again, it adds nothing.
      repeatable: true,
      run: async ({ authorize }) => {
        // Nobody asked: the application reads every debtor to compare their SIREN.
        const asApplication = await authorize(() => Promise.resolve(true));
        await readBodacc(asApplication, watch);
      },
    },
  };
}

/** The clock (`bodacc-watch`, 7:15 in Paris): the reading queued once a day, as a task of the application. */
export async function queueBodaccRead(run: Run): Promise<boolean> {
  return run(async (tx) => {
    // Two workers at once queue it once.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('bodacc-read', 0))`;
    const [row] = await tx.$queryRaw<{ queued: boolean }[]>`
      SELECT CASE
        WHEN EXISTS (
          SELECT 1 FROM outbox o WHERE o.queue = 'maintenance' AND o.name = 'bodacc-read'
            AND o.created_at >= (date_trunc('day', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris')
        ) THEN false
        ELSE app.enqueue('maintenance', 'bodacc-read', '{}'::jsonb, NULL, NULL::timestamptz)
      END AS queued`;
    return row?.queued === true;
  });
}
