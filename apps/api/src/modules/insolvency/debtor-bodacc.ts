import { ANNOUNCEMENTS_SHOWN, bodaccLevel, scoreFactor, type BodaccStatus, type DebtorBodacc } from '@legarec/contracts';
import { z } from 'zod';
import type { Transaction } from '../../platform/database/database';
import type { BodaccSetup } from '../settings/services';

const factors = z.array(scoreFactor).max(10);

/** The debtor of a case, as `bodaccOf` reads it. */
export interface BodaccDebtor {
  id: string;
  kind: 'COMPANY' | 'SOLE_TRADER' | 'INDIVIDUAL';
  siren: string | null;
}

/**
 * What the page of a case says of the BODACC for its debtor (17/12/2026): the score and its factors, the announcements, the
 * most recent first, and whether « Actualiser » is offered. Read with the rights of the caller, who reads the debtor of a
 * case they read. A score read with another SIREN than the debtor's is not shown: the next reading replaces it.
 */
export async function bodaccOf(
  tx: Transaction,
  debtor: BodaccDebtor,
  { open, canAct, setup }: { open: boolean; canAct: boolean; setup: BodaccSetup },
): Promise<DebtorBodacc> {
  const empty = (status: BodaccStatus): DebtorBodacc => ({
    status,
    score: null,
    level: null,
    factors: [],
    checkedAt: null,
    announcements: [],
    announcementCount: 0,
    canRefresh: false,
  });
  if (debtor.kind === 'INDIVIDUAL') return empty('INDIVIDUAL');
  if (debtor.kind === 'SOLE_TRADER') return empty('SOLE_TRADER');
  if (!debtor.siren) return empty('NO_SIREN');
  if (!setup.active) return empty('OFF');
  const row = await tx.debtorBodacc.findUnique({ where: { debtorId: debtor.id } });
  const canRefresh = open && canAct;
  if (!row || row.siren !== debtor.siren) return { ...empty('PENDING'), canRefresh };
  const lines = await tx.debtorAnnouncement.findMany({
    where: { debtorId: debtor.id },
    orderBy: [{ publishedOn: 'desc' }, { bodaccId: 'desc' }],
    take: ANNOUNCEMENTS_SHOWN,
  });
  const read = factors.safeParse(row.factors);
  return {
    status: 'SCORED',
    score: row.score,
    level: bodaccLevel.parse(row.level),
    factors: read.success ? read.data : [],
    checkedAt: row.checkedAt.toISOString(),
    announcements: lines.map((line) => ({
      id: line.id,
      bodaccId: line.bodaccId,
      kind: line.kind,
      family: line.family,
      publishedOn: line.publishedOn.toISOString().slice(0, 10),
      court: line.court,
      nature: line.nature,
      summary: line.summary,
      administrator: line.administrator,
      url: line.url,
    })),
    announcementCount: row.announcements,
    canRefresh,
  };
}
