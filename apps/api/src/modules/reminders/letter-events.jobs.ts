import { ADDRESS_CHECK_REQUEST, CREDITOR_REQUEST_TOPICS } from '@legarec/contracts';
import { mergedTrack, postalTrackOf, type LaPosteClient } from '../../letters/laposte';
import type { LetterTrack, MySendingBoxClient, ProofDownloader } from '../../letters/mysendingbox';
import type { Transaction } from '../../platform/database/database';
import { sql } from '../../platform/database/sql';
import { dayOf } from '../../platform/format';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import type { Storage } from '../../platform/storage/storage';
import { trackOf } from '../../letters/mysendingbox';
import { checkFile, CONTENT_TYPES, kindOf, type FileKind } from '../documents/file-type';
import type { Vault } from '../vault/vault';
import { LETTER_UNDELIVERED } from './delivery-facts';
import { detailOf } from './sendings.jobs';

interface Line {
  id: string;
  case_id: string;
  channel: string;
  template: string;
  created_at: Date;
  sent_at: Date | null;
  confirmed_at: Date | null;
  presented_at: Date | null;
  delivered_at: Date | null;
  undelivered_at: Date | null;
  tracking_number: string | null;
}
/** How long a letter is followed: far beyond the fifteen days La Poste keeps a registered letter at the counter. */
const FOLLOWED_DAYS = 60;
/** How long the proof of posting of a letter already delivered or returned is still asked for (11/12/2026). */
const FILING_PROOF_DAYS = 15;
/** Letters asked again by each run of the clock: a few seconds of calls. */
const BATCH = 50;

export interface LetterTracking {
  vault: Vault;
  mysendingbox: Pick<MySendingBoxClient, 'read'>;
  /**
   * La Poste (API Suivi v2, 06/12/2026): asked about a registered letter posted for real, once MySendingBox gave its
   * number, with the key typed in Secrets (`LAPOSTE_API_KEY`). Never about a test letter, whose number is made up.
   */
  laposte: Pick<LaPosteClient, 'read'>;
  /** « Production » in Paramètres techniques › Courriers (was MYSENDINGBOX_ENV): only live letters, with the live key; otherwise only test ones, with the test key. */
  real: () => boolean;
  /**
   * `NODE_ENV=production`: a letter imported from MySendingBox (template IMPORTED) is a live one, followed with the live key
   * whatever the mode of the letters (13/12/2026); outside production, none is real.
   */
  production: boolean;
  /**
   * The proofs of MySendingBox (question 316): the signed acknowledgment of a registered letter posted for real, downloaded
   * once La Poste delivered it, then filed in the documents of its case. Never for a test letter.
   */
  proofs: Pick<ProofDownloader, 'get'>;
  storage: Pick<Storage, 'put' | 'remove'>;
  logger: AppLogger;
  now?: () => Date;
}
/** What a signed acknowledgment may be: a PDF, or the card scanned as an image. */
const PROOF_KINDS: Partial<Record<FileKind, string>> = { PDF: 'pdf', PNG: 'png', JPEG: 'jpg' };
/** The code of a failure of La Poste for the journal, never its text. */
const failureOf = (error: unknown) => (error instanceof Error && /^PROVIDER_[A-Z_]+$/u.test(error.message) ? error.message : 'UNEXPECTED');

const note = (tx: Transaction, caseId: string, kind: string, title: string, detail: string, tone: 'success' | 'info' | 'warning' | 'danger') =>
  tx.$executeRaw`SELECT app.add_case_event(${caseId}::uuid, ${kind}, ${title}, ${detail}, ${tone}::event_tone, false) WHERE app.case_writable(${caseId}::uuid)`;

/**
 * A letter came back for want of a right address (lot 7, 07/12/2026): the address of the case is « à vérifier », and no
 * letter leaves for it until a colleague confirms or changes it. Said wrong by MySendingBox or La Poste, or returned
 * without any notice of the postman: a registered letter returned after a notice was not collected, its address is right.
 * Only when nobody typed nor confirmed the address since the letter was asked, and once: the first letter back is kept.
 * The history of the case says it, and a request « Adresse à vérifier » waits in the creditor's space, each active
 * account told by the usual notice (question 340): the creditor often knows the right address. Without any active
 * account, nothing is sent to the creditor by itself.
 */
async function holdAddress(tx: Transaction, line: Line, at: Date, reason: string, about: string): Promise<void> {
  const held = await tx.$executeRaw`
    UPDATE cases SET address_check_since = ${at}, address_check_sending = ${line.id}::uuid
    WHERE id = ${line.case_id}::uuid AND address_check_since IS NULL AND anonymized_at IS NULL
      AND (address_checked_at IS NULL OR address_checked_at <= ${line.created_at})`;
  if (held)
    await note(
      tx,
      line.case_id,
      'ADDRESS_TO_CHECK',
      'Adresse à vérifier',
      `${about} · ${reason} : aucun courrier ne part avant que l’adresse soit confirmée ou corrigée`,
      'warning',
    );
  if (held) await askCreditorAddress(tx, line.case_id);
}

/** The request « Adresse à vérifier » of the application (question 340), and its notice to each active account. */
async function askCreditorAddress(tx: Transaction, caseId: string): Promise<void> {
  const [asked] = await tx.$queryRaw<{ asked: string | null; recipients: string[] | null }[]>`
    SELECT * FROM app.ask_creditor_address(${caseId}::uuid, ${ADDRESS_CHECK_REQUEST})`;
  if (!asked?.asked || !asked.recipients?.length) return;
  for (const [index, recipient] of asked.recipients.slice(0, 1000).entries()) {
    const payload = JSON.stringify({ request: asked.asked, case: caseId, recipient });
    await tx.$queryRaw`SELECT app.enqueue('email', 'creditor-request-auto', ${payload}::jsonb, ${`creditor-request-auto:${asked.asked}:${index}`}, NULL::timestamptz)`;
  }
  await note(tx, caseId, 'CREDITOR_REQUEST', 'Demande au créancier', `${CREDITOR_REQUEST_TOPICS.ADDRESS_CHECK} · envoyée automatiquement`, 'info');
}

/**
 * Each fact once, on the line and in the history of the case; a fact already written never changes. True when one was.
 * `number`: the number La Poste tracks a registered letter by, kept once.
 */
async function apply(tx: Transaction, line: Line, track: LetterTrack, number: string | null, now: Date): Promise<boolean> {
  // The date of MySendingBox or of La Poste, between the request and now.
  const within = (at: Date) => new Date(Math.min(now.getTime(), Math.max(line.created_at.getTime(), at.getTime())));
  const about = detailOf({ channel: line.channel, template: line.template, level: null });
  const registered = line.channel === 'REGISTERED_LETTER';
  let changed = false;
  if (registered && number && !line.tracking_number) {
    await tx.sending.updateMany({ where: { id: line.id, trackingNumber: null }, data: { trackingNumber: number } });
    changed = true;
  }
  if (track.posted && !line.confirmed_at) {
    await tx.sending.updateMany({ where: { id: line.id, confirmedAt: null }, data: { confirmedAt: within(track.posted) } });
    changed = true;
  }
  // A notice of the postman, known before or said now: the address was found, whatever became of the letter.
  const presented = line.presented_at !== null || track.presented !== undefined;
  // Nobody signed for it: a notice was left, and the letter waits at the post office. Written once; said in the history
  // unless the history already tells how it ended (learnt late, it would read as if it were waiting still).
  if (registered && track.presented && !line.presented_at && (track.posted || line.confirmed_at)) {
    await tx.sending.updateMany({ where: { id: line.id, presentedAt: null }, data: { presentedAt: within(track.presented) } });
    if (!line.delivered_at && !line.undelivered_at)
      await note(tx, line.case_id, 'REMINDER_PRESENTED', 'Courrier avisé', `${about} · en instance au bureau de poste`, 'info');
    changed = true;
  }
  if (track.delivered && !line.delivered_at) {
    await tx.sending.updateMany({ where: { id: line.id, deliveredAt: null }, data: { deliveredAt: within(track.delivered) } });
    await note(tx, line.case_id, 'REMINDER_DELIVERED', 'Courrier distribué', about, 'success');
    // The interest of an individual runs from the delivery of the formal notice, failing that from its sending (question
    // 98): the day of its sending, written when it left, becomes the day of its delivery. Never an earlier formal notice.
    if (line.template === 'FORMAL_NOTICE' && line.sent_at)
      await tx.$executeRaw`
        UPDATE cases SET formal_notice_on = (${within(track.delivered)}::timestamptz AT TIME ZONE 'Europe/Paris')::date
        WHERE id = ${line.case_id}::uuid AND formal_notice_on = (${line.sent_at}::timestamptz AT TIME ZONE 'Europe/Paris')::date
          AND formal_notice_on < (${within(track.delivered)}::timestamptz AT TIME ZONE 'Europe/Paris')::date`;
    changed = true;
  } else if (track.undelivered && !line.undelivered_at && !line.delivered_at) {
    const { at, reason } = track.undelivered;
    await tx.sending.updateMany({ where: { id: line.id, undeliveredAt: null }, data: { undeliveredAt: within(at), undeliveredReason: reason } });
    await note(tx, line.case_id, 'REMINDER_UNDELIVERED', 'Courrier non distribué', `${about} · ${LETTER_UNDELIVERED[reason]}`, 'danger');
    // Never for a letter imported from MySendingBox (13/12/2026): sent outside Legarec, maybe long ago, to an address that
    // may not be the one of the case. The history says it; a person decides.
    if (line.template !== 'IMPORTED' && (reason === 'WRONG_ADDRESS' || (reason === 'RETURNED' && !presented)))
      await holdAddress(tx, line, within(at), LETTER_UNDELIVERED[reason], about);
    changed = true;
  }
  return changed;
}

/** The two proofs of a registered letter kept in its case: the signed acknowledgment, and the proof of posting (11/12/2026). */
const PROOFS = {
  ACKNOWLEDGMENT: {
    awaited: sql`delivered_at IS NOT NULL AND acknowledgment_id IS NULL`,
    title: 'AR signé',
    file: 'ar-signe',
    kept: (tx: Transaction, id: string, document: string) =>
      tx.sending.updateMany({ where: { id, acknowledgmentId: null }, data: { acknowledgmentId: document } }),
    event: ['REMINDER_ACKNOWLEDGED', 'Accusé de réception reçu', 'AR signé rangé dans les documents'],
    missed: 'acknowledgment not filed',
  },
  FILING: {
    awaited: sql`filing_proof_id IS NULL`,
    title: 'Preuve de dépôt',
    file: 'preuve-depot',
    kept: (tx: Transaction, id: string, document: string) => tx.sending.updateMany({ where: { id, filingProofId: null }, data: { filingProofId: document } }),
    event: ['REMINDER_FILING_PROOF', 'Preuve de dépôt reçue', 'preuve de dépôt rangée dans les documents'],
    missed: 'filing proof not filed',
  },
} as const;

/**
 * A proof of a registered letter (question 316), downloaded outside any transaction: kept when the file really is a PDF
 * without anything active inside, or an image; filed in the documents of the case (« AR signé », « Preuve de dépôt »), read
 * by ClamAV before anyone opens it, and named on the line of the letter, once. Said in the history of the case, never to
 * the creditor. False when the line had it already, or no longer awaits it; the file stored is then removed.
 */
async function fileProof(asApplication: Run, parts: LetterTracking, sending: string, link: string, at: Date, which: keyof typeof PROOFS): Promise<boolean> {
  const proof = PROOFS[which];
  const bytes = await parts.proofs.get(link);
  const kind = kindOf(bytes);
  const extension = kind ? PROOF_KINDS[kind] : undefined;
  if (!kind || !extension || checkFile(bytes, CONTENT_TYPES[kind]) !== kind) throw new Error('PROVIDER_FILE_REFUSED');
  const stored = await parts.storage.put(bytes);
  let filed = false;
  try {
    filed = await asApplication(async (tx) => {
      const [line] = await tx.$queryRaw<{ case_id: string; creditor_id: string; template: string }[]>`
        SELECT case_id, creditor_id, template FROM sendings
        WHERE id = ${sending}::uuid AND channel = 'REGISTERED_LETTER' AND status = 'SENT' AND NOT simulated AND ${proof.awaited}
        FOR UPDATE`;
      if (!line) return false;
      const about = detailOf({ channel: 'REGISTERED_LETTER', template: line.template, level: null });
      const document = await tx.document.create({
        data: {
          caseId: line.case_id,
          creditorId: line.creditor_id,
          category: 'EVIDENCE',
          kind,
          title: `${proof.title} · ${about}`,
          originalName: `${proof.file}-${dayOf(at)}.${extension}`,
          storageKey: stored.key,
          sizeBytes: stored.size,
          sha256: stored.sha256,
          source: 'PROVIDER',
          scanStatus: 'PENDING',
        },
        select: { id: true },
      });
      await proof.kept(tx, sending, document.id);
      // A file received: ClamAV reads it before anyone may open it.
      await tx.$queryRaw`SELECT app.enqueue('documents', 'scan-document', ${JSON.stringify({ document: document.id })}::jsonb, NULL, NULL::timestamptz)`;
      const [event, said, where] = proof.event;
      await note(tx, line.case_id, event, said, `${about} · ${where}`, 'success');
      return true;
    });
  } finally {
    if (!filed) await parts.storage.remove(stored.key);
  }
  return filed;
}

/**
 * Asks MySendingBox what became of a letter of ours, then La Poste for a registered letter posted for real whose number
 * is known, and writes what they say. Only a letter this database sent for real (`SENT`, neither simulated nor of the
 * other mode) is followed. The calls are made outside any transaction; the line is then held while it is written. When
 * La Poste cannot be read, what MySendingBox says is written all the same: the next run asks La Poste again. Once a
 * registered letter posted for real is delivered, its signed acknowledgment is filed as soon as MySendingBox gives it; a
 * failure there leaves the rest written, and the next run tries again.
 */
export async function refreshLetter(asApplication: Run, parts: LetterTracking, sending: string): Promise<boolean> {
  const { vault, mysendingbox, laposte, logger, now = () => new Date() } = parts;
  let real = parts.real();
  const known = await asApplication(async (tx) => {
    const [line] = await tx.$queryRaw<
      { id: string; provider_ref: string; channel: string; tracking_number: string | null; acknowledged: boolean; posted: boolean; imported: boolean }[]
    >`
      SELECT id, provider_ref, channel::text AS channel, tracking_number, acknowledgment_id IS NOT NULL AS acknowledged, filing_proof_id IS NOT NULL AS posted,
        template = 'IMPORTED' AS imported FROM sendings
      WHERE id = ${sending}::uuid AND channel IN ('REGISTERED_LETTER', 'LETTER') AND status = 'SENT' AND NOT simulated AND provider_ref IS NOT NULL`;
    if (!line) return null;
    // A letter imported from MySendingBox was posted for real: followed as such in production, whatever the mode of the letters.
    if (line.imported) real = parts.production;
    const key = async (name: string) => {
      const [stored] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key(${name})`;
      return stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
    };
    const registered = line.channel === 'REGISTERED_LETTER';
    return {
      id: line.id,
      ref: line.provider_ref,
      registered,
      acknowledged: line.acknowledged,
      posted: line.posted,
      number: line.tracking_number,
      key: await key(real ? 'MYSENDINGBOX_API_KEY' : 'MYSENDINGBOX_TEST_API_KEY'),
      // La Poste knows the letters posted for real only.
      postalKey: real && registered ? await key('LAPOSTE_API_KEY') : null,
    };
  });
  if (!known?.key) return false;
  const letter = await mysendingbox.read(known.key, known.ref);
  if (!letter) return false;
  if (letter.live !== real) {
    // A letter of the other mode under one of our names: a copy of this database writing with the key of the firm?
    logger.warn({ kind: 'mysendingbox' }, 'letter of another mode');
    return false;
  }
  // The number of a registered letter posted for real: the one kept, or the one MySendingBox gives now.
  const number = real && known.registered ? (known.number ?? letter.trackingNumber) : null;
  let postal: LetterTrack = {};
  if (number && known.postalKey)
    try {
      const read = await laposte.read(known.postalKey, number);
      if (read) postal = postalTrackOf(read.events);
    } catch (error) {
      // Neither the number nor what La Poste answered: the next run asks again.
      logger.warn({ kind: 'laposte', errorType: failureOf(error) }, 'letter not read at La Poste');
    }
  const track = mergedTrack(trackOf(letter.events), postal);
  const changed = await asApplication(async (tx) => {
    const [line] = await tx.$queryRaw<Line[]>`
      SELECT id, case_id, channel::text AS channel, template, created_at, sent_at, confirmed_at, presented_at, delivered_at, undelivered_at,
        tracking_number
      FROM sendings WHERE id = ${known.id}::uuid AND status = 'SENT' FOR UPDATE`;
    return line ? apply(tx, line, track, number, now()) : false;
  });
  // Its proofs: a registered letter posted for real only, never a test one.
  if (!real || !known.registered) return changed;
  const links = { FILING: known.posted ? null : letter.filingProof, ACKNOWLEDGMENT: known.acknowledged ? null : letter.deliveryProof };
  let filed = false;
  for (const which of ['FILING', 'ACKNOWLEDGMENT'] as const) {
    const link = links[which];
    if (!link) continue;
    try {
      filed = (await fileProof(asApplication, parts, known.id, link, now(), which)) || filed;
    } catch (error) {
      // Neither the link nor the file: the next run asks again.
      logger.warn({ kind: 'mysendingbox', errorType: failureOf(error) }, PROOFS[which].missed);
    }
  }
  return filed || changed;
}

/**
 * The letters still on their way, asked again by the clock: a webhook may be lost, and MySendingBox gives up after eight.
 * Sent for real less than 60 days ago, neither delivered nor returned, or, posted for real, a registered letter delivered
 * whose signed acknowledgment is awaited (question 316), or one whose proof of posting is; the letters on their way first, then those asked the longest
 * ago, 50 at most. A letter imported from MySendingBox was posted for real: in production, whatever the mode of the letters.
 */
export async function sweepLetters(asApplication: Run, parts: LetterTracking): Promise<number> {
  const due = await asApplication(
    (tx) =>
      tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM sendings
      WHERE channel IN ('REGISTERED_LETTER', 'LETTER') AND status = 'SENT' AND NOT simulated AND provider_ref IS NOT NULL
        AND ((delivered_at IS NULL AND undelivered_at IS NULL)
          OR ((CASE WHEN template = 'IMPORTED' THEN ${parts.production}::boolean ELSE ${parts.real()}::boolean END)
            AND channel = 'REGISTERED_LETTER' AND delivered_at IS NOT NULL AND acknowledgment_id IS NULL)
          OR ((CASE WHEN template = 'IMPORTED' THEN ${parts.production}::boolean ELSE ${parts.real()}::boolean END)
            AND channel = 'REGISTERED_LETTER' AND filing_proof_id IS NULL AND created_at > now() - make_interval(days => ${FILING_PROOF_DAYS}::int)))
        AND created_at > now() - make_interval(days => ${FOLLOWED_DAYS}::int)
      ORDER BY delivered_at IS NOT NULL OR undelivered_at IS NOT NULL, coalesce(confirmed_at, created_at), id LIMIT ${BATCH}`,
  );
  let changed = 0;
  for (const { id } of due) {
    try {
      if (await refreshLetter(asApplication, parts, id)) changed += 1;
    } catch (error) {
      // One letter that cannot be read now does not stop the others; the next run asks again.
      parts.logger.warn({ kind: 'mysendingbox', errorType: (error as Error).name }, 'letter not read');
    }
  }
  return changed;
}

/** A webhook named a letter: MySendingBox is asked about it. Harmless when run again. */
export function letterEventJobs(parts: LetterTracking): Record<string, JobDefinition> {
  return {
    'letter-refresh': {
      from: ['HOOK'],
      repeatable: true,
      run: async ({ payload, authorize }) => {
        const { sending } = payload;
        if (typeof sending !== 'string') throw new GiveUp('NO_IDENTIFIER');
        const asApplication = await authorize(() => Promise.resolve(false));
        await refreshLetter(asApplication, parts, sending);
      },
    },
  };
}
