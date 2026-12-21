import { companyManager, type CompanyRecord } from '@legarec/contracts';
import { z } from 'zod';
import type { Transaction } from '../../platform/database/database';

const managers = z.array(companyManager).max(10);
const day = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

/**
 * What the register said of a SIREN at its last reading (19/12/2026), with the rights of the caller, who reads the debtor
 * or the creditor that holds it; null before the first reading, and for a SIREN the register does not know. The managers
 * are those of a debtor: never shown for a creditor.
 */
export async function companyOf(tx: Transaction, siren: string | null, of: 'debtor' | 'creditor'): Promise<CompanyRecord | null> {
  if (!siren) return null;
  const row = await tx.companyRecord.findUnique({ where: { siren } });
  if (!row || row.name === null || row.active === null) return null;
  const read = managers.safeParse(row.managers);
  return {
    siren,
    name: row.name,
    active: row.active,
    ceasedOn: day(row.ceasedOn),
    createdOn: day(row.createdOn),
    legalCategory: row.legalCategory,
    activity: row.activity,
    workforce: row.workforce,
    size: row.size === 'PME' || row.size === 'ETI' || row.size === 'GE' ? row.size : null,
    siret: row.siret,
    street: row.street,
    postalCode: row.postalCode,
    city: row.city,
    managers: of === 'debtor' && read.success ? read.data : [],
    checkedAt: row.checkedAt.toISOString(),
  };
}
