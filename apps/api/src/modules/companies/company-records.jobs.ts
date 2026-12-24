import type { CompanyDirectory, RegisterRead } from '../../companies/register';
import { ProviderRefused } from '../../emails/resend';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';

export interface CompanyRecordParts {
  directory: CompanyDirectory;
  logger: AppLogger;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const SIREN = /^\d{9}$/u;
/** Companies queued by one sweep, every five minutes. */
export const COMPANIES_AT_ONCE = 20;
/** A company is read again after a month. */
const MONTH_DAYS = 30;

const failureOf = (error: unknown) =>
  error instanceof ProviderRefused || (error instanceof Error && /^PROVIDER_[A-Z_]+$/u.test(error.message)) ? (error as Error).message : 'PROVIDER_FAILED';
const asDate = (day: string | null) => (day ? new Date(`${day}T00:00:00Z`) : null);

/**
 * The records with a blank SIRET or address, completed from the readings already kept (request of 23/12/2026): the head
 * office of an active company of the same name, never in place of what was typed. PostgreSQL decides which ones and writes
 * the line in the history of the case. The number completed.
 */
export const completeFromRegister = (run: Run): Promise<number> =>
  run(async (tx) => (await tx.$queryRaw<{ completed: number }[]>`SELECT app.complete_from_register() AS completed`)[0]?.completed ?? 0);

/** What is kept of a reading: the managers of a company debtor only. */
const columns = (read: RegisterRead | null, debtor: boolean) => ({
  checkedAt: new Date(),
  found: read !== null,
  name: read?.name ?? null,
  active: read?.active ?? null,
  ceasedOn: asDate(read?.ceasedOn ?? null),
  createdOn: asDate(read?.createdOn ?? null),
  legalCategory: read?.legalCategory ?? null,
  activity: read?.activity ?? null,
  workforce: read?.workforce ?? null,
  size: read?.size ?? null,
  siret: read?.siret ?? null,
  street: read?.street ?? null,
  postalCode: read?.postalCode ?? null,
  city: read?.city ?? null,
  managers: debtor ? (read?.managers ?? []) : [],
});

export const companyRecordJobs = ({ directory, logger }: CompanyRecordParts): Record<string, JobDefinition> => ({
  /**
   * One company debtor or one creditor: its SIREN alone leaves; a failure of the register is tried again later. Nothing
   * of the debtor nor of the creditor is changed here: `completeFromRegister` fills their blanks afterwards.
   */
  'company-record': {
    from: ['SYSTEM'],
    // Read again, the register answers the same, and the line is replaced: nothing reaches anyone.
    repeatable: true,
    run: async ({ payload, authorize }) => {
      const asApplication = await authorize(() => Promise.resolve(true));
      const id = String(payload.debtor ?? payload.creditor);
      if (!UUID.test(id)) throw new GiveUp('NOTHING_TO_CHECK');
      const row = await asApplication((tx) =>
        payload.debtor
          ? tx.debtor.findFirst({ where: { id, kind: 'COMPANY', anonymizedAt: null }, select: { siren: true } })
          : tx.creditor.findUnique({ where: { id }, select: { siren: true } }),
      );
      const siren = row?.siren;
      if (!siren || !SIREN.test(siren)) throw new GiveUp('NOTHING_TO_CHECK');
      let read: RegisterRead | null;
      try {
        read = await directory.company(siren);
      } catch (error) {
        const errorType = failureOf(error);
        logger.warn({ kind: 'company-record', errorType }, 'company not read');
        throw new TryLater(errorType);
      }
      await asApplication(async (tx) => {
        // Asked again at once: a debtor anonymized or corrected meanwhile leaves nothing behind (the sweep deletes the rest).
        const debtor = (await tx.debtor.count({ where: { siren, kind: 'COMPANY', anonymizedAt: null } })) > 0;
        if (!debtor && (await tx.creditor.count({ where: { siren } })) === 0) return;
        const facts = columns(read, debtor);
        await tx.companyRecord.upsert({ where: { siren }, create: { siren, ...facts }, update: facts, select: { siren: true } });
      });
    },
  },
});

/**
 * The companies to read, queued by the application every five minutes: the company debtors with an open case and the
 * creditors, never read or read more than a month ago; twenty at most each time. The records nobody holds any more (SIREN
 * corrected, debtor anonymized) are deleted first, and the managers of a company that is no longer a debtor. The number queued.
 */
export async function sweepCompanyRecords(run: Run): Promise<number> {
  return run(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('company-records', 0))`;
    await tx.$executeRaw`
      DELETE FROM company_records r
      WHERE NOT EXISTS (SELECT 1 FROM debtors d WHERE d.siren = r.siren AND d.kind = 'COMPANY' AND d.anonymized_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM creditors k WHERE k.siren = r.siren)`;
    await tx.$executeRaw`
      UPDATE company_records r SET managers = '[]'
      WHERE r.managers <> '[]' AND NOT EXISTS (SELECT 1 FROM debtors d WHERE d.siren = r.siren AND d.kind = 'COMPANY' AND d.anonymized_at IS NULL)`;
    const due = await tx.$queryRaw<{ kind: 'debtor' | 'creditor'; id: string }[]>`
      WITH held AS (
        SELECT 'debtor' AS kind, d.id::text AS id, d.siren FROM debtors d
        WHERE d.kind = 'COMPANY' AND d.anonymized_at IS NULL
          AND EXISTS (SELECT 1 FROM cases c WHERE c.debtor_id = d.id AND c.closed_on IS NULL AND c.anonymized_at IS NULL)
        UNION ALL
        SELECT 'creditor', k.id::text, k.siren FROM creditors k
        WHERE NOT EXISTS (SELECT 1 FROM debtors d WHERE d.siren = k.siren AND d.kind = 'COMPANY' AND d.anonymized_at IS NULL)
      )
      SELECT h.kind, h.id FROM held h LEFT JOIN company_records r ON r.siren = h.siren
      WHERE h.siren ~ '^[0-9]{9}$' AND (r.siren IS NULL OR r.checked_at < now() - make_interval(days => ${MONTH_DAYS}))
        AND NOT EXISTS (
          SELECT 1 FROM outbox o WHERE o.queue = 'checks' AND o.name = 'company-record' AND o.payload ->> h.kind = h.id
            AND o.done_at IS NULL AND o.failed_at IS NULL
        )
      ORDER BY r.checked_at NULLS FIRST, h.id
      LIMIT ${COMPANIES_AT_ONCE}`;
    for (const row of due)
      await tx.$queryRaw`SELECT app.enqueue('checks', 'company-record', ${JSON.stringify({ [row.kind]: row.id })}::jsonb, NULL, NULL::timestamptz)`;
    return due.length;
  });
}
