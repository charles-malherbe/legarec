import { ProviderRefused } from '../../emails/resend';
import { LETTERS_PAGE, type LetterList, type LetterPage } from '../../letters/mysendingbox';
import type { Transaction } from '../../platform/database/database';
import { dayOf, startOfDay } from '../../platform/format';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp } from '../../platform/queue/errors';
import { mayActOn, type Check, type JobDefinition, type Run } from '../../platform/queue/jobs';
import { checkFile, CONTENT_TYPES, kindOf } from '../documents/file-type';
import type { Vault } from '../vault/vault';
import { refreshLetter, type LetterTracking } from './letter-events.jobs';
import { detailOf } from './sendings.jobs';

export interface LetterImportParts {
  vault: Vault;
  /** MySendingBox, asked with the `live_` key, in « Production » only (Paramètres techniques › Courriers). */
  mysendingbox: LetterList;
  /** MySendingBox outside « Production »: a few letters made up, nothing leaves the machine. */
  simulated: LetterList;
  real: () => boolean;
  logger: AppLogger;
}

/** Pages one import reads at most: 50 000 letters. */
const MAX_PAGES = 500;
const DAY = /^\d{4}-\d{2}-\d{2}$/u;

/** The Director, the manager, the Developer for the Director under the administrative delegation: as PostgreSQL knows the author now. */
const importsLetters: Check = async (tx) => {
  const [row] = await tx.$queryRaw<{ may: boolean | null }[]>`
    SELECT app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL) AS may`;
  return row?.may === true;
};

/** A key of MySendingBox typed in Paramètres techniques › Secrets, read with the rights of the worker. */
async function serviceKey(tx: Transaction, vault: Vault, name: string): Promise<string | null> {
  const [stored] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key(${name})`;
  return stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
}

/** A refusal of MySendingBox, or a code of the client: what the outbox keeps of a failure, never what MySendingBox answered. */
const codeOf = (error: unknown) =>
  error instanceof ProviderRefused || (error instanceof Error && /^PROVIDER_[A-Z_]+$/u.test(error.message)) ? (error as Error).message : 'PROVIDER_FAILED';

/**
 * « Importer depuis MySendingBox » (request of the user, 13/12/2026): the letters of the account from the day asked, a page
 * of 100 at a time, in the name of who asked. Live letters only, never one that Legarec sent (it names its line), nor one
 * already known: an import run again adds nothing twice. Each letter read is kept as waiting for a person, then matched by
 * the import itself when one case only, among those its author acts on, has the same name and the same postal code
 * (question 452, `app.match_letter_import`). Outside « Production », letters made up. Counts only in the journal.
 */
export function letterImportJobs(parts: LetterImportParts): Record<string, JobDefinition> {
  return {
    'import-letters': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ payload, asAuthor, authorize }) => {
        const { since } = payload;
        if (typeof since !== 'string' || !DAY.test(since)) throw new GiveUp('NO_DAY');
        const asApplication = await authorize(importsLetters);
        const real = parts.real();
        const key = real ? await asApplication((tx) => serviceKey(tx, parts.vault, 'MYSENDINGBOX_API_KEY')) : '';
        if (key === null) throw new GiveUp('NO_PROVIDER_KEY');
        const source = real ? parts.mysendingbox : parts.simulated;
        const from = startOfDay(since);
        let added = 0;
        let matched = 0;
        for (let page = 0; page < MAX_PAGES; page += 1) {
          let read: LetterPage;
          try {
            read = await source.list(key, { since: from, offset: page * LETTERS_PAGE, limit: LETTERS_PAGE });
          } catch (error) {
            // What was kept stays: asked again, the import goes on where it stopped.
            throw new GiveUp(codeOf(error));
          }
          const wanted = read.letters.filter((letter) => letter.live && !letter.fromLegarec);
          const refs = wanted.map((letter) => letter.ref);
          // A letter that is a line already: one of Legarec (its metadata was lost), or imported and matched.
          const known = new Set(
            refs.length
              ? (
                  await asApplication(
                    (tx) => tx.$queryRaw<{ ref: string }[]>`SELECT DISTINCT provider_ref AS ref FROM sendings WHERE provider_ref = ANY (${refs}::text[])`,
                  )
                ).map((row) => row.ref)
              : [],
          );
          const fresh = wanted.filter((letter) => !known.has(letter.ref));
          if (fresh.length) {
            const counted = await asAuthor(async (tx) => {
              const done = { added: 0, matched: 0 };
              for (const letter of fresh) {
                const { name, line, postalCode, city } = letter.recipient;
                const [row] = await tx.$queryRaw<{ id: string }[]>`
                  INSERT INTO letter_imports (provider_ref, sent_at, postage, tracking_number, delivered_at, recipient_name, recipient_line,
                    recipient_postal_code, recipient_city, simulated)
                  VALUES (${letter.ref}, ${letter.createdAt}, ${letter.postage}::sending_channel, ${letter.trackingNumber}, ${letter.deliveredAt},
                    ${name}, ${line}, ${postalCode}, ${city}, ${!real})
                  ON CONFLICT (provider_ref) DO NOTHING RETURNING id`;
                if (!row) continue;
                done.added += 1;
                const [found] = await tx.$queryRaw<{ matched: string | null }[]>`SELECT app.match_letter_import(${row.id}::uuid, NULL) AS matched`;
                if (found?.matched) done.matched += 1;
              }
              return done;
            });
            added += counted.added;
            matched += counted.matched;
          }
          if (!read.more) break;
          if (page === MAX_PAGES - 1) parts.logger.warn({ kind: 'letter-import', count: MAX_PAGES }, 'letter import stopped at its last page');
        }
        parts.logger.info({ kind: 'letter-import', count: added }, 'letters imported');
        parts.logger.info({ kind: 'letter-import', count: matched }, 'imported letters matched');
      },
    },
  };
}

/**
 * The letter itself, as MySendingBox posted it (13/12/2026): downloaded outside any transaction, kept when it really is a
 * PDF without anything active inside, filed in the documents of its case and read by ClamAV before anyone opens it, then
 * named on its line, once. False when MySendingBox gives no file, or the line no longer awaits it.
 */
async function keepLetterFile(asApplication: Run, parts: LetterTracking, sending: string): Promise<boolean> {
  const real = parts.real();
  const known = await asApplication(async (tx) => {
    const [line] = await tx.$queryRaw<{ provider_ref: string }[]>`
      SELECT provider_ref FROM sendings
      WHERE id = ${sending}::uuid AND template = 'IMPORTED' AND status = 'SENT' AND NOT simulated AND provider_ref IS NOT NULL AND document_id IS NULL`;
    return line ? { ref: line.provider_ref, key: await serviceKey(tx, parts.vault, real ? 'MYSENDINGBOX_API_KEY' : 'MYSENDINGBOX_TEST_API_KEY') } : null;
  });
  if (!known?.key) return false;
  let bytes: Uint8Array;
  try {
    const letter = await parts.mysendingbox.read(known.key, known.ref);
    if (!letter?.file || letter.live !== real) return false;
    bytes = await parts.proofs.get(letter.file);
  } catch (error) {
    // A key refused, or a file too large, stays so; anything else is asked again.
    if (error instanceof ProviderRefused || (error instanceof Error && error.message === 'PROVIDER_FILE_TOO_LARGE')) throw new GiveUp(codeOf(error));
    throw error;
  }
  if (kindOf(bytes) !== 'PDF' || checkFile(bytes, CONTENT_TYPES.PDF) !== 'PDF') throw new GiveUp('PROVIDER_FILE_REFUSED');
  const stored = await parts.storage.put(bytes);
  let kept = false;
  try {
    kept = await asApplication(async (tx) => {
      const [line] = await tx.$queryRaw<{ case_id: string; creditor_id: string; channel: string; sent_at: Date }[]>`
        SELECT case_id, creditor_id, channel::text AS channel, sent_at FROM sendings
        WHERE id = ${sending}::uuid AND template = 'IMPORTED' AND status = 'SENT' AND NOT simulated AND document_id IS NULL
        FOR UPDATE`;
      if (!line) return false;
      const document = await tx.document.create({
        data: {
          caseId: line.case_id,
          creditorId: line.creditor_id,
          category: 'REMINDER_LETTER',
          kind: 'PDF',
          title: detailOf({ channel: line.channel, template: 'IMPORTED', level: null }),
          originalName: `courrier-${dayOf(line.sent_at)}.pdf`,
          storageKey: stored.key,
          sizeBytes: stored.size,
          sha256: stored.sha256,
          source: 'PROVIDER',
          scanStatus: 'PENDING',
        },
        select: { id: true },
      });
      await tx.sending.updateMany({ where: { id: sending, documentId: null }, data: { documentId: document.id } });
      // A file received: ClamAV reads it before anyone may open it.
      await tx.$queryRaw`SELECT app.enqueue('documents', 'scan-document', ${JSON.stringify({ document: document.id })}::jsonb, NULL, NULL::timestamptz)`;
      return true;
    });
  } finally {
    if (!kept) await parts.storage.remove(stored.key);
  }
  return kept;
}

/**
 * A letter imported and matched with a case (`app.match_letter_import`): what MySendingBox and La Poste say of it now, its
 * proofs filed as those of the letters of Legarec (question 316), then the letter itself. In the name of who matched it,
 * once they still act on its case; dissociated meanwhile, nothing is done. Harmless when run again.
 */
export function importedLetterJobs(parts: LetterTracking): Record<string, JobDefinition> {
  return {
    'imported-letter': {
      from: ['STAFF'],
      repeatable: true,
      run: async ({ payload, asAuthor, authorize }) => {
        const { sending } = payload;
        if (typeof sending !== 'string') throw new GiveUp('NO_IDENTIFIER');
        const [line] = await asAuthor(
          (tx) => tx.$queryRaw<{ case_id: string }[]>`SELECT case_id FROM sendings WHERE id = ${sending}::uuid AND template = 'IMPORTED'`,
        );
        if (!line) return;
        const asApplication = await authorize(mayActOn(line.case_id));
        await refreshLetter(asApplication, parts, sending);
        await keepLetterFile(asApplication, parts, sending);
      },
    },
  };
}
