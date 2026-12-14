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
  /**
   * MySendingBox itself, asked with the `live_` key in production (`NODE_ENV`), whatever « Mode du serveur » of the letters
   * says (13/12/2026): reading what was sent sends nothing, and the firm imports its letters before Legarec posts any.
   */
  mysendingbox: LetterList;
  /** MySendingBox outside production: a few letters made up, nothing leaves the machine. */
  simulated: LetterList;
  production: boolean;
  logger: AppLogger;
}

/** Pages one import reads at most: 50 000 letters. */
const MAX_PAGES = 500;
/** Letters still waiting from an earlier import, tried again in one transaction. */
const RETRIED = 100;
/** Where an import stands, written in the name of who asked for it: forward only, an import ended stays as it ended. */
type Follow = { status: 'RUNNING' } | { status: 'DONE' } | { status: 'FAILED'; failure: string };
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
 * at a time, in the name of who asked. Live letters on paper only, never one that Legarec sent (it names its line), nor
 * one already known: an import run again adds nothing twice. Each letter read is kept as waiting for a person, then
 * matched by the import itself when one case only, among those its author acts on, has the same name and the same postal
 * code (question 452, `app.match_letter_import`; its company too, words in any order, the street to tell two cases apart:
 * 14/12/2026). The letters still waiting from an earlier import are tried again at its end: their case may have come
 * since. In production, the account itself with the `live_` key, whatever the
 * mode of the letters; elsewhere, letters made up. Where it stands is written on its row of `letter_import_runs` (counts
 * and the code of a failure), shown on Suivi des courriers. Counts only in the journal.
 */
export function letterImportJobs(parts: LetterImportParts): Record<string, JobDefinition> {
  return {
    'import-letters': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ payload, asAuthor, authorize }) => {
        const { since, run } = payload;
        // Asked before 14/12/2026, an import has no row to follow.
        const tracked = typeof run === 'string' ? run : null;
        const counts = { read: 0, added: 0, matched: 0, earlier: 0 };
        const follow = async (state: Follow) => {
          if (!tracked) return;
          const ended = state.status !== 'RUNNING';
          await asAuthor(
            (tx) => tx.$executeRaw`
              UPDATE letter_import_runs SET status = ${state.status}::letter_import_run_status,
                failure = ${state.status === 'FAILED' ? state.failure : null}, read_count = ${counts.read}, added_count = ${counts.added},
                matched_count = ${counts.matched}, earlier_count = ${counts.earlier}, finished_at = CASE WHEN ${ended} THEN now() END
              WHERE id = ${tracked}::uuid AND status IN ('ASKED', 'RUNNING')`,
          );
        };
        try {
          if (typeof since !== 'string' || !DAY.test(since)) throw new GiveUp('NO_DAY');
          const asApplication = await authorize(importsLetters);
          await follow({ status: 'RUNNING' });
          const real = parts.production;
          const key = real ? await asApplication((tx) => serviceKey(tx, parts.vault, 'MYSENDINGBOX_API_KEY')) : '';
          if (key === null) throw new GiveUp('NO_PROVIDER_KEY');
          const source = real ? parts.mysendingbox : parts.simulated;
          const from = startOfDay(since);
          let offset = 0;
          let previous: string | null = null;
          // Those this import added: tried once already.
          const tried = new Set<string>();
          for (let page = 0; page < MAX_PAGES; page += 1) {
            let read: LetterPage;
            try {
              read = await source.list(key, { since: from, offset, limit: LETTERS_PAGE });
            } catch (error) {
              // What was kept stays: asked again, the import goes on where it stopped.
              throw new GiveUp(codeOf(error));
            }
            // An empty page ends the list; the same page twice, MySendingBox did not move on: nothing more to read.
            if (read.read === 0 || (read.first !== null && read.first === previous)) break;
            previous = read.first;
            offset += read.read;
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
            counts.read += wanted.length;
            if (fresh.length) {
              const counted = await asAuthor(async (tx) => {
                const done = { added: 0, matched: 0 };
                for (const letter of fresh) {
                  const { name, company, line, postalCode, city } = letter.recipient;
                  const [row] = await tx.$queryRaw<{ id: string }[]>`
                    INSERT INTO letter_imports (provider_ref, sent_at, postage, tracking_number, delivered_at, recipient_name, recipient_company,
                      recipient_line, recipient_postal_code, recipient_city, simulated)
                    VALUES (${letter.ref}, ${letter.createdAt}, ${letter.postage}::sending_channel, ${letter.trackingNumber}, ${letter.deliveredAt},
                      ${name}, ${company}, ${line}, ${postalCode}, ${city}, ${!real})
                    ON CONFLICT (provider_ref) DO NOTHING RETURNING id`;
                  if (!row) continue;
                  tried.add(row.id);
                  done.added += 1;
                  const [found] = await tx.$queryRaw<{ matched: string | null }[]>`SELECT app.match_letter_import(${row.id}::uuid, NULL) AS matched`;
                  if (found?.matched) done.matched += 1;
                }
                return done;
              });
              counts.added += counted.added;
              counts.matched += counted.matched;
            }
            // What it read so far, for the page that follows it.
            await follow({ status: 'RUNNING' });
            if (page === MAX_PAGES - 1) parts.logger.warn({ kind: 'letter-import', count: MAX_PAGES }, 'letter import stopped at its last page');
          }
          // The letters still waiting from an earlier import, a few at a time: their case may have come since, or the
          // rule found more (14/12/2026). Ignored ones stay so: a person chose.
          let after = '00000000-0000-0000-0000-000000000000';
          for (;;) {
            const waiting = await asAuthor(
              (tx) => tx.$queryRaw<{ id: string }[]>`
                SELECT id FROM letter_imports WHERE status = 'PENDING' AND id > ${after}::uuid ORDER BY id LIMIT ${RETRIED}`,
            );
            if (!waiting.length) break;
            after = waiting.at(-1)!.id;
            const earlier = waiting.filter((row) => !tried.has(row.id)).map((row) => row.id);
            if (earlier.length)
              counts.earlier += await asAuthor(async (tx) => {
                let matched = 0;
                for (const id of earlier) {
                  const [found] = await tx.$queryRaw<{ matched: string | null }[]>`SELECT app.match_letter_import(${id}::uuid, NULL) AS matched`;
                  if (found?.matched) matched += 1;
                }
                return matched;
              });
          }
          await follow({ status: 'DONE' });
          parts.logger.info({ kind: 'letter-import', count: counts.added }, 'letters imported');
          parts.logger.info({ kind: 'letter-import', count: counts.matched }, 'imported letters matched');
          parts.logger.info({ kind: 'letter-import', count: counts.earlier }, 'waiting letters matched');
        } catch (error) {
          // Said on the page, then left to the outbox as before: the code alone, never what MySendingBox answered.
          await follow({ status: 'FAILED', failure: error instanceof GiveUp ? error.code : 'UNEXPECTED' }).catch(() => undefined);
          throw error;
        }
      },
    },
  };
}

/**
 * The letter itself, as MySendingBox posted it (13/12/2026): downloaded outside any transaction, kept when it really is a
 * PDF without anything active inside, filed in the documents of its case and read by ClamAV before anyone opens it, then
 * named on its line, once. False when MySendingBox gives no file, or the line no longer awaits it. An imported letter is a
 * live one: read with the `live_` key, in production only, whatever the mode of the letters (13/12/2026).
 */
async function keepLetterFile(asApplication: Run, parts: LetterTracking, sending: string): Promise<boolean> {
  if (!parts.production) return false;
  const known = await asApplication(async (tx) => {
    const [line] = await tx.$queryRaw<{ provider_ref: string }[]>`
      SELECT provider_ref FROM sendings
      WHERE id = ${sending}::uuid AND template = 'IMPORTED' AND status = 'SENT' AND NOT simulated AND provider_ref IS NOT NULL AND document_id IS NULL`;
    return line ? { ref: line.provider_ref, key: await serviceKey(tx, parts.vault, 'MYSENDINGBOX_API_KEY') } : null;
  });
  if (!known?.key) return false;
  let bytes: Uint8Array;
  try {
    const letter = await parts.mysendingbox.read(known.key, known.ref);
    if (!letter?.file || !letter.live) return false;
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
