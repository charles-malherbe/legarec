import { claimDeadline, type CaseInsolvency } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/**
 * The cases among these whose debtor is the subject of a collective procedure published at the BODACC (watch of the
 * BODACC, 07/12/2026) that is not lifted for them: nothing asks the debtor for a payment on them, whoever asks. The link
 * goes through the SIREN of the debtor as it is now: a SIREN corrected makes it again. Read with the rights of the caller,
 * who reads the debtor of a case they read.
 */
export async function insolventCases(tx: Transaction, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const cases = await tx.case.findMany({
    where: { id: { in: [...new Set(ids)] }, debtor: { siren: { not: null } } },
    select: { id: true, debtor: { select: { siren: true } }, insolvencies: { where: { liftedAt: { not: null } }, select: { noticeId: true } } },
  });
  const sirens = [...new Set(cases.flatMap((one) => (one.debtor.siren ? [one.debtor.siren] : [])))];
  if (!sirens.length) return new Set();
  const notices = await tx.insolvencyNotice.findMany({ where: { siren: { in: sirens } }, select: { id: true, siren: true } });
  const suspended = cases.filter((one) => {
    const lifted = new Set(one.insolvencies.map((line) => line.noticeId));
    return notices.some((notice) => notice.siren === one.debtor.siren && !lifted.has(notice.id));
  });
  return new Set(suspended.map((one) => one.id));
}

/** Whether the debtor of this case is the subject of a collective procedure not lifted for it (`insolventCases`). */
export const isInsolvent = async (tx: Transaction, id: string): Promise<boolean> => (await insolventCases(tx, [id])).has(id);

/**
 * The procedure on the page of a case: the latest notice not lifted for it (the order of `app.lift_insolvency`), how many
 * there are, and the day the claim is declared before after the latest opening among them. Null without one.
 */
export async function insolvencyOf(tx: Transaction, caseId: string, siren: string | null, canLift: boolean): Promise<CaseInsolvency | null> {
  if (!siren) return null;
  const notices = await tx.insolvencyNotice.findMany({
    where: { siren },
    orderBy: [{ publishedOn: 'desc' }, { recordedAt: 'desc' }, { id: 'desc' }],
    select: { id: true, kind: true, family: true, nature: true, judgedOn: true, publishedOn: true, court: true, administrator: true, url: true },
  });
  if (!notices.length) return null;
  const lifted = await tx.caseInsolvency.findMany({ where: { caseId, liftedAt: { not: null } }, select: { noticeId: true } });
  const gone = new Set(lifted.map((line) => line.noticeId));
  const pending = notices.filter((notice) => !gone.has(notice.id));
  const latest = pending[0];
  if (!latest) return null;
  const deadline =
    pending.map((notice) => claimDeadline({ kind: notice.kind, nature: notice.nature, publishedOn: isoDay(notice.publishedOn) })).find((day) => day !== null) ??
    null;
  return {
    notice: latest.id,
    count: pending.length,
    kind: latest.kind,
    family: latest.family,
    nature: latest.nature,
    judgedOn: latest.judgedOn ? isoDay(latest.judgedOn) : null,
    publishedOn: isoDay(latest.publishedOn),
    court: latest.court,
    // The mandataire of the latest opening that names one, else of any notice still holding the case (17/12/2026).
    administrator:
      pending.find((notice) => notice.administrator && claimDeadline({ kind: notice.kind, nature: notice.nature, publishedOn: isoDay(notice.publishedOn) }))
        ?.administrator ??
      pending.find((notice) => notice.administrator)?.administrator ??
      null,
    url: latest.url,
    claimDeadline: deadline,
    canLift,
  };
}

/** Who may lift the suspension of a case they act on (watch of the BODACC); PostgreSQL asks it again. */
export const INSOLVENCY_LIFTERS: ReadonlySet<string> = new Set(['COLLECTION_MANAGER', 'DIRECTOR', 'DEVELOPER']);
