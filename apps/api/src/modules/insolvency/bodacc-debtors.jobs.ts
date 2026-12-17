import { bodaccScore, changesState, ENDING_NATURES, type ScoredAnnouncement } from '@legarec/contracts';
import { ProviderRefused } from '../../emails/resend';
import type { AnnouncementRead, DebtorAnnouncements } from '../../insolvency/bodacc';
import type { Transaction } from '../../platform/database/database';
import { dayOf } from '../../platform/format';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { Check, JobDefinition, Run } from '../../platform/queue/jobs';
import type { BodaccSetup } from '../settings/services';
import { tell } from './bodacc.jobs';

/**
 * The BODACC asked for each company debtor (request of the user, 17/12/2026): its SIREN alone leaves, to the open API of the
 * DILA, when its case is opened, then every week while a case is open, and on « Actualiser ». What it publishes is kept
 * for the debtor with the score drawn from it; a collective procedure in progress becomes a notice of the watch, which
 * holds the cases of the debtor and tells their officer and the manager.
 */
export interface BodaccDebtorParts {
  /** Paramètres techniques › BODACC, as the worker reads it again each minute. */
  setup: () => BodaccSetup;
  /** The open API of the DILA: in production, with the switch on. */
  real: DebtorAnnouncements;
  /** Made up: outside production, and in every test. */
  simulated: DebtorAnnouncements;
  logger: AppLogger;
  /** The day in Paris (`dayOf`); given by the tests. */
  today?: () => string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** Debtors queued by one sweep, every five minutes: a minute and a half of the DILA at most, one call a second. */
export const BODACC_AT_ONCE = 20;
/** A debtor is read again after a week. */
const WEEK_DAYS = 7;
/**
 * A notice of collective procedure older than this holds no case: a plan lasts ten years at most (art. L. 626-12 du Code de
 * commerce), and its end is not always published.
 */
const PROCEDURE_YEARS = 10;

const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const failureOf = (error: unknown) =>
  error instanceof ProviderRefused || (error instanceof Error && /^PROVIDER_[A-Z_]+$/u.test(error.message)) ? (error as Error).message : 'PROVIDER_FAILED';

/** The author reads a case of this debtor: whoever asked « Actualiser ». */
const readsDebtor =
  (debtorId: string): Check =>
  async (tx) =>
    (await tx.case.count({ where: { debtorId } })) > 0;

/**
 * The announcements of the procedure in progress, if one is: the collective procedures from the most recent back to the
 * last one that ended it (end of the procedure, closure for extinction of the liabilities, judgment reversed), within ten
 * years. None when the latest judgment that changes its state ended it. A closure for want of assets is kept: the
 * creditors do not get their right to act back (art. L. 643-11 du Code de commerce).
 */
export function procedureInProgress(announcements: readonly AnnouncementRead[], today: string): AnnouncementRead[] {
  const floor = `${Number(today.slice(0, 4)) - PROCEDURE_YEARS}${today.slice(4)}`;
  const kept: AnnouncementRead[] = [];
  for (const one of announcements) {
    if (one.family !== 'COLLECTIVE' || one.kind === 'CANCELLATION' || one.publishedOn < floor) continue;
    if (one.nature && ENDING_NATURES.has(one.nature)) break;
    kept.push(one);
  }
  // Only follow-ups (claims filed, bans) with nothing that opened a procedure within ten years: nothing holds the case.
  return kept.some((one) => changesState(one.nature) || one.nature === 'OTHER') ? kept : [];
}

const scored = (one: AnnouncementRead): ScoredAnnouncement => ({
  bodaccId: one.bodaccId,
  kind: one.kind,
  family: one.family,
  publishedOn: one.publishedOn,
  nature: one.nature,
  changes: one.changes,
  seller: one.seller,
  accountsClosedOn: one.accountsClosedOn,
  registeredOn: one.registeredOn,
});

/**
 * What a reading leaves, in one transaction: the announcements of the debtor replaced, its score, the procedure in
 * progress kept as notices of the watch, then the cases told. Nothing when its SIREN changed since it was asked: the next
 * sweep asks the new one.
 */
export async function storeBodacc(
  tx: Transaction,
  debtorId: string,
  siren: string,
  announcements: readonly AnnouncementRead[],
  today: string,
): Promise<{ score: number; told: number } | null> {
  // Two readings of the same debtor at once write one after the other.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('bodacc-debtor:' || ${debtorId}, 0))`;
  const debtor = await tx.debtor.findFirst({ where: { id: debtorId, siren, anonymizedAt: null }, select: { legalFormCode: true } });
  if (!debtor) return null;
  const result = bodaccScore(announcements.map(scored), { today, legalForm: debtor.legalFormCode });
  await tx.debtorAnnouncement.deleteMany({ where: { debtorId } });
  if (announcements.length)
    await tx.debtorAnnouncement.createMany({
      data: announcements.map((one) => ({
        debtorId,
        bodaccId: one.bodaccId,
        kind: one.kind,
        family: one.family,
        publishedOn: asDate(one.publishedOn),
        court: one.court,
        nature: one.nature,
        summary: one.summary,
        administrator: one.administrator,
        changes: one.changes,
        seller: one.seller,
        accountsClosedOn: one.accountsClosedOn ? asDate(one.accountsClosedOn) : null,
        registeredOn: one.registeredOn ? asDate(one.registeredOn) : null,
        url: one.url,
      })),
      skipDuplicates: true,
    });
  const facts = { siren, checkedAt: new Date(), score: result.score, level: result.level, factors: result.factors, announcements: announcements.length };
  await tx.debtorBodacc.upsert({ where: { debtorId }, create: { debtorId, ...facts }, update: facts, select: { debtorId: true } });
  const procedure = procedureInProgress(announcements, today);
  if (procedure.length)
    await tx.insolvencyNotice.createMany({
      data: procedure.map((one) => ({
        siren,
        bodaccId: one.bodaccId,
        kind: one.kind,
        publishedOn: asDate(one.publishedOn),
        family: one.judgmentFamily ?? 'OTHER',
        nature: one.nature ?? 'OTHER',
        judgedOn: one.judgedOn ? asDate(one.judgedOn) : null,
        court: one.court,
        administrator: one.administrator,
        url: one.url,
      })),
      skipDuplicates: true,
    });
  return { score: result.score, told: await tell(tx) };
}

export const bodaccDebtorJobs = (parts: BodaccDebtorParts): Record<string, JobDefinition> => ({
  /**
   * One company debtor: asked by a colleague who reads one of its cases (« Actualiser »), or by the application (a new
   * case, the week passed). The SIREN alone leaves; a failure of the DILA is tried again later (`TryLater`).
   */
  'bodacc-debtor': {
    from: ['STAFF', 'SYSTEM'],
    // Read again, the BODACC answers the same, and the lines are replaced: nothing reaches anyone.
    repeatable: true,
    run: async ({ payload, authorize }) => {
      const debtorId = String(payload.debtor);
      if (!UUID.test(debtorId)) throw new GiveUp('NOTHING_TO_CHECK');
      const setup = parts.setup();
      if (!setup.active) throw new GiveUp('BODACC_OFF');
      const asApplication = await authorize(readsDebtor(debtorId));
      // A company with a SIREN and an open case, never an individual nor a sole trader.
      const debtor = await asApplication((tx) =>
        tx.debtor.findFirst({
          where: { id: debtorId, kind: 'COMPANY', anonymizedAt: null, siren: { not: null }, cases: { some: { closedOn: null, anonymizedAt: null } } },
          select: { siren: true },
        }),
      );
      if (!debtor?.siren) throw new GiveUp('NOTHING_TO_CHECK');
      let read: Awaited<ReturnType<DebtorAnnouncements['debtor']>>;
      try {
        read = await (setup.real ? parts.real : parts.simulated).debtor(debtor.siren);
      } catch (error) {
        const errorType = failureOf(error);
        parts.logger.warn({ kind: 'bodacc', errorType }, 'bodacc debtor not read');
        throw new TryLater(errorType);
      }
      if (read.skipped) parts.logger.warn({ kind: 'bodacc', count: read.skipped }, 'bodacc notices not understood');
      const today = parts.today?.() ?? dayOf(new Date());
      const siren = debtor.siren;
      const done = await asApplication((tx) => storeBodacc(tx, debtorId, siren, read.announcements, today));
      if (done?.told) parts.logger.info({ kind: 'bodacc', count: done.told }, 'bodacc read');
    },
  },
});

/**
 * The company debtors to read, queued by the application every five minutes while « BODACC » is on: never read (a case
 * just opened, a SIREN completed or corrected), or read more than a week ago, with a case still open; those whose
 * reading waits are left alone. Twenty at most each time: the weekly readings spread over the week. The number queued.
 */
export async function sweepBodaccDebtors(run: Run, setup: () => BodaccSetup): Promise<number> {
  if (!setup().active) return 0;
  return run(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('bodacc-debtors', 0))`;
    const due = await tx.$queryRaw<{ id: string }[]>`
      SELECT d.id::text AS id
      FROM debtors d LEFT JOIN debtor_bodacc b ON b.debtor_id = d.id
      WHERE d.kind = 'COMPANY' AND d.siren IS NOT NULL AND d.anonymized_at IS NULL
        AND EXISTS (SELECT 1 FROM cases c WHERE c.debtor_id = d.id AND c.closed_on IS NULL AND c.anonymized_at IS NULL)
        AND (b.debtor_id IS NULL OR b.siren <> d.siren OR b.checked_at < now() - make_interval(days => ${WEEK_DAYS}))
        AND NOT EXISTS (
          SELECT 1 FROM outbox o WHERE o.queue = 'checks' AND o.name = 'bodacc-debtor' AND o.payload ->> 'debtor' = d.id::text
            AND o.done_at IS NULL AND o.failed_at IS NULL
        )
      ORDER BY b.checked_at NULLS FIRST, d.id
      LIMIT ${BODACC_AT_ONCE}`;
    for (const row of due)
      await tx.$queryRaw`SELECT app.enqueue('checks', 'bodacc-debtor', ${JSON.stringify({ debtor: row.id })}::jsonb, NULL, NULL::timestamptz)`;
    return due.length;
  });
}
