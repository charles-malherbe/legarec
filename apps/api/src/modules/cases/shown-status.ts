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
 *
 * Then what its invoices still owed say (27/12/2026), the weightiest first: one disputed, one under a plan, one promised.
 * A case stays « Nouveau » until something was done on it, its first letter or the status of an invoice; past due from
 * then on, it is « En retard ». Once a reminder left it is « En relance », and « Mise en demeure » after its formal notice
 * (02/01/2027): nobody has to say so. Only shown: the reminders keep reading the status stored and the state of each invoice.
 */
const OWED = sql`SELECT 1 FROM case_invoices i WHERE i.case_id = c.id AND i.principal_paid_cents < i.principal_cents`;
export const SHOWN_STATUS = sql`CASE
  WHEN c.closed_on IS NOT NULL OR c.status IN ('LITIGATION', 'SETTLED', 'LOST') THEN c.status::text
  WHEN d.siren IS NOT NULL AND EXISTS (
    SELECT 1 FROM insolvency_notices n WHERE n.siren = d.siren
      AND NOT EXISTS (SELECT 1 FROM case_insolvencies x WHERE x.case_id = c.id AND x.notice_id = n.id AND x.lifted_at IS NOT NULL)
  ) THEN 'INSOLVENCY'
  WHEN c.status IN ('ON_HOLD', 'DISPUTE') THEN c.status::text
  WHEN EXISTS (${OWED} AND i.state = 'DISPUTED') THEN 'DISPUTE'
  WHEN EXISTS (${OWED} AND i.state = 'PLAN') THEN 'PLAN'
  WHEN EXISTS (${OWED} AND i.state = 'PROMISE') THEN 'PROMISE'
  WHEN c.status IN ('NEW', 'OVERDUE', 'REMINDER', 'FORMAL_NOTICE')
    AND (c.address_check_since IS NOT NULL OR coalesce(btrim(c.debtor_address), '') = '')
    AND (c.address_check_since IS NOT NULL OR EXISTS (SELECT 1 FROM case_contacts k WHERE k.case_id = c.id AND k.status = 'INVALID'))
    AND NOT EXISTS (SELECT 1 FROM case_contacts k WHERE k.case_id = c.id AND k.status <> 'INVALID') THEN 'UNREACHABLE'
  WHEN c.status IN ('NEW', 'OVERDUE', 'REMINDER') AND c.formal_notice_on IS NOT NULL THEN 'FORMAL_NOTICE'
  WHEN c.status IN ('NEW', 'OVERDUE') AND EXISTS (
    SELECT 1 FROM sendings s WHERE s.case_id = c.id AND s.status = 'SENT' AND s.template IN ('FRIENDLY', 'FIRM', 'FORMAL_NOTICE')
  ) THEN 'REMINDER'
  WHEN c.status = 'NEW' AND EXISTS (
    ${OWED} AND i.due_on < (now() AT TIME ZONE 'Europe/Paris')::date AND (c.first_letter_on IS NOT NULL OR i.state <> 'TO_PROCESS')
  ) THEN 'OVERDUE'
  ELSE c.status::text
END`;

/** The same for cases already read, by case. */
export async function shownStatuses(tx: Transaction, ids: readonly string[]): Promise<Map<string, CaseStatus>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.$queryRaw<{ id: string; status: CaseStatus }[]>`
    SELECT c.id, ${SHOWN_STATUS} AS status FROM cases c JOIN debtors d ON d.id = c.debtor_id WHERE c.id = ANY (${[...ids]}::uuid[])`;
  return new Map(rows.map((row) => [row.id, row.status]));
}
