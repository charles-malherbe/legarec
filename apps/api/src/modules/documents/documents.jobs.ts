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
export const documentJobs = (storage: Storage, scanner: Scanner | null): Record<string, JobDefinition> => {
  // The images of the signatures stay on the disk of the server, where the API put them (12/12/2026): a bucket named in
  // Paramètres techniques, unreachable or not, never holds them, and must never keep their analysis waiting.
  const signatures = storage.serverOnly();
  return {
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
    /**
     * The image of the signature of a Director (question 308). Found clean, it takes the place of the former ones of the same
     * Director, withdrawn and erased: only the newest is kept.
     */
    'scan-signature': {
      from: ['STAFF'],
      repeatable: true,
      run: async ({ payload, authorize }) => {
        const id = String(payload.signature);
        const seen = async (tx: Transaction) => (await tx.directorSignature.count({ where: { id } })) === 1;
        const asApplication = await authorize(seen);
        const found = await asApplication((tx) =>
          tx.directorSignature.findUnique({ where: { id }, select: { storageKey: true, scanStatus: true, directorId: true, createdAt: true } }),
        );
        if (!found) throw new GiveUp('UNKNOWN_SIGNATURE');
        const verdict = await analyse(signatures, scanner, found);
        if (!verdict) return;
        const former = await asApplication(async (tx) => {
          const done = await tx.directorSignature.updateMany({ where: { id, scanStatus: 'PENDING' }, data: { scanStatus: verdict, scannedAt: new Date() } });
          if (verdict !== 'CLEAN' || done.count === 0) return [];
          const older = await tx.directorSignature.findMany({
            // One image for all the Directors (13/12/2026): a new one found clean replaces the firm's, whoever put it.
            where: { withdrawnAt: null, id: { not: id }, createdAt: { lte: found.createdAt } },
            select: { id: true, storageKey: true },
          });
          await tx.directorSignature.updateMany({ where: { id: { in: older.map((row) => row.id) } }, data: { withdrawnAt: new Date() } });
          return older;
        });
        if (verdict === 'INFECTED') await erase(signatures, found.storageKey);
        for (const row of former) await erase(signatures, row.storageKey);
      },
    },
    /** An image of signature withdrawn by its Director: its file goes. */
    'erase-signature': {
      from: ['STAFF'],
      repeatable: true,
      run: async ({ payload, authorize }) => {
        const id = String(payload.signature);
        const seen = async (tx: Transaction) => (await tx.directorSignature.count({ where: { id, withdrawnAt: { not: null } } })) === 1;
        const asApplication = await authorize(seen);
        const found = await asApplication((tx) => tx.directorSignature.findUnique({ where: { id }, select: { storageKey: true, withdrawnAt: true } }));
        if (!found?.withdrawnAt) throw new GiveUp('UNKNOWN_SIGNATURE');
        await erase(signatures, found.storageKey);
      },
    },
  };
};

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
