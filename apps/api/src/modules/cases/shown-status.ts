import type { CaseStatus } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';
import { sql } from '../../platform/database/sql';

/**
 * The status a case is shown with (21/12/2026), for a query where `c` is the case and `d` its debtor. Two facts the
 * application already knows come before the status stored, so that they are never out of date:
 *  - INSOLVENCY: a collective procedure of the debtor published at the BODACC and not lifted for the case (as
 *    `insolventCases`), but in litigation or closed;
 *  - UNREACHABLE: every phone number and e-mail address turned out wrong, and letters come back too (or there is no postal
 *    address). A case nobody has typed a contact on yet is not « Injoignable »: something must have failed.
 */
export const SHOWN_STATUS = sql`CASE
  WHEN c.closed_on IS NOT NULL OR c.status IN ('LITIGATION', 'SETTLED', 'LOST') THEN c.status::text
  WHEN d.siren IS NOT NULL AND EXISTS (
    SELECT 1 FROM insolvency_notices n WHERE n.siren = d.siren
      AND NOT EXISTS (SELECT 1 FROM case_insolvencies x WHERE x.case_id = c.id AND x.notice_id = n.id AND x.lifted_at IS NOT NULL)
  ) THEN 'INSOLVENCY'
  WHEN c.status IN ('NEW', 'OVERDUE', 'REMINDER', 'FORMAL_NOTICE')
    AND (c.address_check_since IS NOT NULL OR coalesce(btrim(c.debtor_address), '') = '')
    AND (c.address_check_since IS NOT NULL OR EXISTS (SELECT 1 FROM case_contacts k WHERE k.case_id = c.id AND k.status = 'INVALID'))
    AND NOT EXISTS (SELECT 1 FROM case_contacts k WHERE k.case_id = c.id AND k.status <> 'INVALID') THEN 'UNREACHABLE'
  ELSE c.status::text
END`;

/** The same for cases already read, by case. */
export async function shownStatuses(tx: Transaction, ids: readonly string[]): Promise<Map<string, CaseStatus>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ id: string; status: CaseStatus }[]>`
    SELECT c.id, ${SHOWN_STATUS} AS status FROM cases c JOIN debtors d ON d.id = c.debtor_id WHERE c.id = ANY (${[...ids]}::uuid[])`;
  return new Map(rows.map((row) => [row.id, row.status]));
}
