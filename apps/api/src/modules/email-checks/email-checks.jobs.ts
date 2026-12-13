import type { EmailVerifier } from '../../emails/hunter';
import type { Transaction } from '../../platform/database/database';
import { dayOf } from '../../platform/format';
import type { AppLogger } from '../../platform/logging/logger';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type Check, type JobDefinition, type Run } from '../../platform/queue/jobs';
import type { EmailChecksSetup } from '../settings/services';
import type { Vault } from '../vault/vault';
import { CHECK_REASON } from './verdicts';

/**
 * The e-mail addresses of the debtors checked by Hunter.io (request of the user, 13/12/2026): until then a wrong address
 * was only found when a reminder bounced. Hunter.io receives the address alone, never a name nor a debt; what it says is
 * written on the coordinate, and an address it calls invalid is set aside as after a bounce (question 224), until a
 * colleague puts it back. Nothing is ever deleted, and an address never reaches a log, the audit nor a task.
 */
export interface EmailCheckParts {
  vault: Pick<Vault, 'open'>;
  /** Paramètres techniques › Vérification des e-mails, as the worker reads it again each minute. */
  setup: () => EmailChecksSetup;
  /** Hunter.io, with the key of the vault: in production, once the mode says « Production ». */
  hunter: EmailVerifier;
  /** The answer drawn from the address itself: outside production, and in every test. */
  simulated: EmailVerifier;
  logger: AppLogger;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** What a sweep of the new addresses queues at once: a minute of Hunter.io at most. */
const AT_ONCE = 60;
/** An address is new for a day: past it, « Vérifier les adresses existantes » takes it. */
const NEW_HOURS = 24;

/** The first day of the month in Paris: the row of `email_check_months` that counts it. */
export const monthOf = (now: Date) => new Date(`${dayOf(now).slice(0, 7)}-01T00:00:00Z`);

/** The author may check the addresses of the whole firm: the Director, or the Developer with the technical delegation. */
const mayCheckAll: Check = async (tx) => {
  const [row] = await tx.$queryRaw<{ may: boolean }[]>`
    SELECT coalesce(app.staff_role() = 'DIRECTOR' OR app.has_delegation('TECHNICAL'::delegation_kind), false) AS may`;
  return row?.may === true;
};

/** The key of Hunter.io, read by the worker: without it, nothing is asked. */
async function keyOf(asApplication: Run, vault: Pick<Vault, 'open'>): Promise<string> {
  const [row] = await asApplication((tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.hunter_key()`);
  const key = row?.id && row.value_cipher ? vault.open(row.id, row.value_cipher) : null;
  if (!key) throw new GiveUp('NO_KEY');
  return key;
}

/** One more verification counted in the month, recorded or perhaps billed. */
const counted = (tx: Transaction, month: Date) =>
  tx.emailCheckMonth.upsert({ where: { month }, create: { month, used: 1 }, update: { used: { increment: 1 } }, select: { used: true } });

/**
 * What the month has left to queue: the verifications the firm allows, less those recorded and those already queued; none
 * once Hunter.io has said that its credits were spent.
 */
async function leftThisMonth(tx: Transaction, monthly: number, now: Date): Promise<number> {
  const row = await tx.emailCheckMonth.findUnique({ where: { month: monthOf(now) }, select: { used: true, exhaustedAt: true } });
  if (row?.exhaustedAt) return 0;
  const [queued] = await tx.$queryRaw<{ count: number }[]>`
    SELECT count(*)::integer AS count FROM outbox WHERE queue = 'checks' AND name = 'verify-email' AND done_at IS NULL AND failed_at IS NULL`;
  return Math.max(0, monthly - (row?.used ?? 0) - (queued?.count ?? 0));
}

/** Queued by the application, which then checks nobody: identifiers only. */
const queue = (tx: Transaction, contact: string, caseId: string) =>
  tx.$queryRaw`SELECT app.enqueue('checks', 'verify-email', ${JSON.stringify({ contact, case: caseId })}::jsonb, NULL, NULL::timestamptz)`;

export const emailCheckJobs = (parts: EmailCheckParts): Record<string, JobDefinition> => ({
  /**
   * One address: asked by a colleague who acts on its case (« Vérifier l'adresse »), or by the application (a new address,
   * « Vérifier les adresses existantes »). Within the verifications of the month, read again before each call.
   */
  'verify-email': {
    from: ['STAFF', 'SYSTEM'],
    // Asked again, Hunter.io answers the same, within the month: nothing reaches anyone.
    repeatable: true,
    run: async ({ taskId, payload, authorize }) => {
      const contactId = String(payload.contact);
      const caseId = String(payload.case);
      if (!UUID.test(contactId) || !UUID.test(caseId)) throw new GiveUp('UNKNOWN_CONTACT');
      const setup = parts.setup();
      // Production in « Simulée »: a made-up answer never lands on a real address.
      if (!setup.active) throw new GiveUp('EMAIL_CHECKS_OFF');
      const asApplication = await authorize(mayActOn(caseId));
      const now = new Date();
      const month = monthOf(now);
      const read = await asApplication(async (tx) => ({
        contact: await tx.caseContact.findFirst({
          where: { id: contactId, caseId, kind: 'EMAIL', status: { not: 'INVALID' }, case: { closedOn: null, anonymizedAt: null } },
          select: { value: true, emailCheckedAt: true },
        }),
        task: await tx.outboxTask.findUnique({ where: { id: taskId }, select: { createdAt: true } }),
        month: await tx.emailCheckMonth.findUnique({ where: { month }, select: { used: true, exhaustedAt: true } }),
      }));
      // Set aside, closed or anonymized since it was asked: nothing to check.
      if (!read.contact) throw new GiveUp('NOTHING_TO_CHECK');
      // Checked since it was asked, by another request: the same answer is not paid twice.
      if (read.contact.emailCheckedAt && read.task && read.contact.emailCheckedAt >= read.task.createdAt) return;
      if (read.month?.exhaustedAt) throw new GiveUp('EMAIL_CHECKS_EXHAUSTED');
      if ((read.month?.used ?? 0) >= setup.monthly) throw new GiveUp('EMAIL_CHECKS_BUDGET');
      const answer = setup.real
        ? await parts.hunter.verify(read.contact.value, await keyOf(asApplication, parts.vault))
        : await parts.simulated.verify(read.contact.value, '');
      if (answer.kind === 'later') throw new TryLater(answer.code);
      if (answer.kind === 'exhausted') {
        // Nothing more is asked of Hunter.io until the next month, and the Developer is told, once a day.
        await asApplication(async (tx) => {
          await tx.emailCheckMonth.upsert({ where: { month }, create: { month, exhaustedAt: now }, update: { exhaustedAt: now }, select: { used: true } });
          await tx.$queryRaw`SELECT app.operations_alert('EMAIL_CHECKS_EXHAUSTED') AS told`;
        });
        parts.logger.warn({ kind: 'email-checks' }, 'hunter credits spent for the month');
        throw new GiveUp('EMAIL_CHECKS_EXHAUSTED');
      }
      if (answer.kind === 'failed') {
        // A credit perhaps spent is counted: the month never goes beyond what the firm allows.
        if (answer.billed) await asApplication((tx) => counted(tx, month));
        throw new GiveUp(answer.code);
      }
      await asApplication(async (tx) => {
        await tx.caseContact.updateMany({
          where: { id: contactId, caseId },
          data: { emailCheck: answer.verdict, emailCheckedAt: now, emailCheckScore: answer.score },
        });
        await counted(tx, month);
        if (answer.verdict !== 'INVALID') return;
        // Set aside as after a bounce, unless a colleague has said that it is right.
        const [row] = await tx.$queryRaw<{ marked: boolean }[]>`SELECT app.invalidate_checked_contact(${contactId}::uuid) AS marked`;
        if (row?.marked !== true) return;
        // Neither the address nor a name: what happened, and why.
        await tx.$executeRaw`
          SELECT app.add_case_event(${caseId}::uuid, 'CONTACT_INVALIDATED', 'Adresse e-mail marquée invalide', ${CHECK_REASON}, 'warning'::event_tone, false)
          WHERE app.case_writable(${caseId}::uuid)`;
        await tx.$executeRaw`SELECT app.log('CONTACT_CHANGED', 'case', ${caseId}::uuid, '{}'::jsonb)`;
        // The colleague in charge of the case is told, as after a bounce (question 226): another way to reach the debtor.
        await tx.$executeRaw`SELECT app.tell_email_check(${contactId}::uuid)`;
      });
    },
  },
  /**
   * « Vérifier les adresses existantes » (Paramètres techniques, the Director or the Developer with the technical
   * delegation): the addresses never checked of the cases still open, the most recent first, at most the number confirmed
   * and what the month has left. Each one is a task of its own, queued by the application.
   */
  'verify-emails': {
    from: ['STAFF'],
    // Run again, it queues only what has not been queued: an address waiting for its answer is not taken twice.
    repeatable: true,
    run: async ({ payload, authorize }) => {
      const wanted = Number(payload.count);
      if (!Number.isInteger(wanted) || wanted < 1) throw new GiveUp('NOTHING_TO_CHECK');
      const setup = parts.setup();
      if (!setup.active) throw new GiveUp('EMAIL_CHECKS_OFF');
      const asApplication = await authorize(mayCheckAll);
      if (setup.real) await keyOf(asApplication, parts.vault);
      await asApplication(async (tx) => {
        // The sweep of the new addresses waits, and is waited for: nothing is queued twice.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('email-checks', 0))`;
        const left = Math.min(wanted, await leftThisMonth(tx, setup.monthly, new Date()));
        if (left <= 0) return;
        const due = await tx.$queryRaw<{ id: string; case_id: string }[]>`
          SELECT k.id::text AS id, k.case_id::text AS case_id
          FROM case_contacts k JOIN cases c ON c.id = k.case_id
          WHERE k.kind = 'EMAIL' AND k.status <> 'INVALID' AND k.email_check IS NULL AND c.closed_on IS NULL AND c.anonymized_at IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM outbox o WHERE o.queue = 'checks' AND o.payload ->> 'contact' = k.id::text AND o.done_at IS NULL AND o.failed_at IS NULL
            )
          ORDER BY k.created_at DESC
          LIMIT ${left}`;
        for (const row of due) await queue(tx, row.id, row.case_id);
      });
    },
  },
});

/**
 * « Vérifier les adresses nouvelles » (on by default): each e-mail address added to an open case in the last day, by
 * whatever way it came (typed, imported, deposited by a creditor, given during a call), is checked once, by the
 * application, within what the month has left. Run by the clock every minute; the number queued.
 */
export async function sweepNewEmails(run: Run, setup: () => EmailChecksSetup): Promise<number> {
  const now = setup();
  if (!now.active || !now.automatic) return 0;
  return run(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('email-checks', 0))`;
    const left = Math.min(AT_ONCE, await leftThisMonth(tx, now.monthly, new Date()));
    if (left <= 0) return 0;
    // Without the key, every task would end without a call.
    if (now.real) {
      const [key] = await tx.$queryRaw<{ id: string | null }[]>`SELECT id FROM app.hunter_key()`;
      if (!key?.id) return 0;
    }
    const due = await tx.$queryRaw<{ id: string; case_id: string }[]>`
      SELECT k.id::text AS id, k.case_id::text AS case_id
      FROM case_contacts k JOIN cases c ON c.id = k.case_id
      WHERE k.kind = 'EMAIL' AND k.status <> 'INVALID' AND k.email_check IS NULL
        AND k.created_at > now() - make_interval(hours => ${NEW_HOURS})
        AND c.closed_on IS NULL AND c.anonymized_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.queue = 'checks' AND o.payload ->> 'contact' = k.id::text)
      ORDER BY k.created_at
      LIMIT ${left}`;
    for (const row of due) await queue(tx, row.id, row.case_id);
    return due.length;
  });
}
