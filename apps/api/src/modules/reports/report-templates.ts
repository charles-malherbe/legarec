import { reportTemplateBody, type ReportTemplateBody } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** A template read with the rights of whoever asks: null when it is gone, or unknown to them. */
export async function readTemplate(tx: Transaction, id: string): Promise<ReportTemplateBody | null> {
  if (!UUID.test(id)) return null;
  const row = await tx.reportTemplate.findUnique({ where: { id }, select: { name: true, period: true, sections: true, sheets: true } });
  const parsed = reportTemplateBody.safeParse(row);
  return parsed.success ? parsed.data : null;
}
