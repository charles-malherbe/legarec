import type { Transaction } from '../platform/database/database';
import { TryLater } from '../platform/queue/errors';
import type { Run } from '../platform/queue/jobs';
import type { Storage } from '../platform/storage/storage';

const IMAGE_TYPES: Record<string, string> = { PNG: 'image/png', JPEG: 'image/jpeg' };

/**
 * The image of the signature of the « Directeur signataire » (questions 308 and 378), as a data URL the page carries
 * (Chromium fetches nothing): the latest one found clean and not withdrawn; '' without one, and the letter is signed as
 * before. The page of a letter is the component `Letter` of `@legarec/documents` (15/12/2026), which draws only a data URL
 * of a PNG or a JPEG in its place. Read by the worker, and by the API for a preview (30/12/2026). A file that cannot be read makes the letter wait, never leave unsigned.
 */
export async function signatureImage(asApplication: Run, storage: Pick<Storage, 'serverOnly'>): Promise<string> {
  const [found] = await asApplication(
    (tx: Transaction) => tx.$queryRaw<{ storage_key: string; kind: string }[]>`SELECT storage_key, kind FROM app.firm_signature_file()`,
  );
  const type = found ? IMAGE_TYPES[found.kind] : undefined;
  if (!found || !type) return '';
  try {
    // On the disk of the server alone, where the API keeps it (12/12/2026): never asked of the bucket.
    return `data:${type};base64,${(await storage.serverOnly().read(found.storage_key)).toString('base64')}`;
  } catch {
    throw new TryLater('STORAGE_UNAVAILABLE');
  }
}
