import type { Transaction } from '../../platform/database/database';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition } from '../../platform/queue/jobs';
import type { Scanner, Verdict } from '../../platform/scanner/scanner';
import type { Storage } from '../../platform/storage/storage';

/**
 * ClamAV reads each file received, before anyone may open it. Infected: the file is erased, the row stays (who sent what,
 * when). Without an antivirus (production without `CLAMAV_URL`), the files wait, unread. The application asks it too, for
 * the signed acknowledgment of a registered letter that MySendingBox gave (question 316).
 */
export const documentJobs = (storage: Storage, scanner: Scanner | null): Record<string, JobDefinition> => ({
  'scan-document': {
    from: ['STAFF', 'CREDITOR', 'DEBTOR', 'SYSTEM'],
    repeatable: true,
    run: async ({ payload, authorize }) => {
      const id = String(payload.document);
      // Whoever sent it still sees it: then the application reads it.
      const seen = async (tx: Transaction) => (await tx.document.count({ where: { id } })) === 1;
      const asApplication = await authorize(seen);
      const found = await asApplication((tx) => tx.document.findUnique({ where: { id }, select: { storageKey: true, scanStatus: true } }));
      if (!found) throw new GiveUp('UNKNOWN_DOCUMENT');
      const verdict = await analyse(storage, scanner, found);
      if (!verdict) return;
      await asApplication((tx) => tx.document.updateMany({ where: { id, scanStatus: 'PENDING' }, data: { scanStatus: verdict, scannedAt: new Date() } }));
      if (verdict === 'INFECTED') await erase(storage, found.storageKey);
    },
  },
  /** The signed mandate agreement of a creditor (question 198), put by the Director or the manager. */
  'scan-agreement': {
    from: ['STAFF'],
    repeatable: true,
    run: async ({ payload, authorize }) => {
      const id = String(payload.agreement);
      const seen = async (tx: Transaction) => (await tx.creditorAgreement.count({ where: { id } })) === 1;
      const asApplication = await authorize(seen);
      const found = await asApplication((tx) => tx.creditorAgreement.findUnique({ where: { id }, select: { storageKey: true, scanStatus: true } }));
      if (!found) throw new GiveUp('UNKNOWN_AGREEMENT');
      const verdict = await analyse(storage, scanner, found);
      if (!verdict) return;
      await asApplication((tx) =>
        tx.creditorAgreement.updateMany({ where: { id, scanStatus: 'PENDING' }, data: { scanStatus: verdict, scannedAt: new Date() } }),
      );
      if (verdict === 'INFECTED') await erase(storage, found.storageKey);
    },
  },
});

/** Erased for sure: a storage that fails here is asked again, by the task, until the file is gone. */
async function erase(storage: Storage, key: string): Promise<void> {
  try {
    await storage.erase(key);
  } catch {
    throw new TryLater('STORAGE_UNAVAILABLE');
  }
}

/** The verdict of ClamAV on a file still waiting; null when there is nothing more to do. */
async function analyse(storage: Storage, scanner: Scanner | null, found: { storageKey: string; scanStatus: string }): Promise<Verdict | null> {
  // Found infected by a run that could not erase it.
  if (found.scanStatus === 'INFECTED') {
    await erase(storage, found.storageKey);
    return null;
  }
  if (found.scanStatus !== 'PENDING') return null;
  if (!scanner) throw new TryLater('NO_ANTIVIRUS');
  let bytes: Buffer;
  try {
    bytes = await storage.read(found.storageKey);
  } catch {
    throw new TryLater('STORAGE_UNAVAILABLE');
  }
  try {
    return await scanner.scan(bytes);
  } catch {
    throw new TryLater('ANTIVIRUS_UNAVAILABLE');
  }
}
