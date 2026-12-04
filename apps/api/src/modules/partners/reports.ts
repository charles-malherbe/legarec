import { monthlyReports, type PortalReports } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';
import { dayOf } from '../../platform/format';

/**
 * « Rapports mensuels » of the portal (lot P): the last twelve months since the first mandate, each available on the
 * reporting day of the mandate in force. PostgreSQL gives the creditor that day alone (`app.creditor_reporting`).
 */
export async function reports(tx: Transaction): Promise<PortalReports> {
  const today = dayOf(new Date());
  const [row] = await tx.$queryRaw<{ data: { day: number | null; since: string | null } }[]>`SELECT app.creditor_reporting(${today}::date) AS data`;
  const { day, since } = row!.data;
  return { day, items: monthlyReports(today, day, since) };
}
