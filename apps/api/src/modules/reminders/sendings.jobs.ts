import { contactHours, dayPlus, formatCents, reminderAmount, sirenGroups, UNCERTAIN_SETTLE_DAYS, type AutomaticEmail } from '@legarec/contracts';
import type { AutomaticMessage, EmailsService } from '../../emails/emails.service';
import { allowedOutsideProduction, ProviderRefused, type Attachment, type ResendClient } from '../../emails/resend';
import { Audit } from '../../platform/audit/audit';
import { Keyring } from '../../platform/crypto/keyring';
import { databaseCode } from '../../platform/database/codes';
import type { Database, Transaction } from '../../platform/database/database';
import { dayOf, timeOf } from '../../platform/format';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition, type Run } from '../../platform/queue/jobs';
import { bindingOf } from '../debtor-access/access-codes';
import { claimableOf, claimedOf, Ledgers, nothingToClaim, owedOf } from '../payments/ledger';
import { installmentStates, nextInstallment, PLAN_INSTALLMENTS, planDaysFrom, respectedOf } from '../payments/plans';
import { SettingValues } from '../settings/values';
import { isInsolvent } from '../insolvency/insolvency';
import { LAST_PROMISE, promisedUntil, sendingDeadline, suspensionOf } from './contact-rules';
import { keysIn } from '../vault/internal-keys';
import type { Storage } from '../../platform/storage/storage';
import type { Vault } from '../vault/vault';
import type { LetterPreparer, LetterTemplate } from './letters.jobs';

interface Parts {
  database: Database;
  vault: Vault;
  emails: Pick<EmailsService, 'compose' | 'firmIncomplete'>;
  resend: ResendClient;
  /** The rights of the worker, for what fails before the author has passed the check of the task. */
  asWorker: Run;
  /** In production, a missing key makes the sending wait; elsewhere it is simulated and nothing leaves the machine. */
  production: boolean;
  /**
   * « Production » in Paramètres techniques › E-mails (was RESEND_ENV), read again each minute: the reminders leave for the debtors. Without it, whatever NODE_ENV says,
   * a key only writes to the test addresses.
   */
  real: () => boolean;
  /** Addresses of the firm a test key may write to, outside production. */
  devRecipients: readonly string[];
  /** What a simulated sending does with the message (a private folder in development, nothing in the tests). */
  simulate(message: AutomaticMessage): Promise<void>;
  /** The hour it is; set by the tests, which run at any hour. */
  now?: () => Date;
  /**
   * « E-mail avec PDF joint » of Rédaction: the letter of the same level, written as for the post, kept in the
   * case and joined to the validated e-mail. Without it, such a line fails `NOT_AVAILABLE`.
   */
  letters?: { prepare: LetterPreparer; storage: Storage };
  /**
   * The debtor space, where the proposal of a plan is read and accepted (« E-mail avec lien vers l’espace paiement »). Without it,
   * such a line fails `NOT_AVAILABLE`.
   */
  portal?: string;
}
/** The letter each level of e-mail carries when one is joined. */
const LETTER_OF_LEVEL: Record<number, LetterTemplate> = { 1: 'FRIENDLY', 2: 'FIRM', 3: 'FORMAL_NOTICE' };
const id = (value: unknown): string => {
  if (typeof value !== 'string') throw new GiveUp('NO_IDENTIFIER');
  return value;
};
const day = (value: string | Date) => {
  const iso = typeof value === 'string' ? value : value.toISOString().slice(0, 10);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
};
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
const CODE = /^[A-Z][A-Z0-9_]{2,63}$/u;
/** What a sending says once its case has been read again: a refusal, or the address and the data of its template. */
type Facts = { refusal: string; to?: undefined; data?: undefined } | { refusal: undefined; to: string; data: unknown };

/** The access code of a case, out of the vault: undefined when it cannot be read, and the message leaves without it. */
const sealedCodeOf = (vault: Vault) => async (tx: Transaction, caseId: string) => {
  const [row] = await tx.$queryRaw<{ debtor_id: string; code_cipher: Uint8Array }[]>`SELECT debtor_id, code_cipher FROM app.access_code(${caseId}::uuid)`;
  if (!row) return undefined;
  const [current, ...previous] = await keysIn(tx, vault, 'ACCESS_CODE_KEY');
  try {
    return new Keyring(current!, previous).decrypt(row.code_cipher, bindingOf(row.debtor_id)).toString();
  } catch {
    return undefined;
  }
};

/**
 * What the reminder says, read with the rights of the colleague who sent it, on `today` (a day of Paris). Null: the case no
 * longer allows it.
 */
export async function reminderFactsOf(
  ledgers: Pick<Ledgers, 'read'>,
  /** The access code of the case, asked for a confirmed address only; the preview of the espace gives a stand-in. */
  codeOf: (tx: Transaction, caseId: string) => Promise<string | undefined>,
  tx: Transaction,
  caseId: string,
  contactId: string,
  level: number,
  today: string,
) {
  const found = await tx.case.findFirst({
    where: { id: caseId, closedOn: null, anonymizedAt: null },
    select: {
      reference: true,
      status: true,
      _count: { select: { plans: { where: { status: { in: ['ACTIVE', 'DEFAULT'] } } } } },
      calls: LAST_PROMISE,
      contactName: true,
      creditor: { select: { name: true } },
      debtor: { select: { name: true, siren: true, kind: true } },
      contacts: { where: { id: contactId, kind: 'EMAIL', status: { not: 'INVALID' } }, select: { value: true, status: true } },
      invoices: { select: { id: true, issuedOn: true } },
    },
  });
  const contact = found?.contacts[0];
  if (!found || !contact) return { refusal: found ? 'NO_EMAIL' : 'CASE_CLOSED' } as const;
  if (found.debtor.kind === 'INDIVIDUAL' || !found.debtor.siren) return { refusal: 'INDIVIDUAL' } as const;
  // What has changed since the request stops it as it would have then: a promise of payment noted meanwhile too (question
  // 218), a collective procedure published at the BODACC since.
  const suspended = suspensionOf(
    found.status,
    await respectedOf(tx, caseId, found._count.plans, today),
    promisedUntil(found.calls, today),
    await isInsolvent(tx, caseId),
  );
  if (suspended) return { refusal: suspended } as const;
  const whole = await ledgers.read(caseId, dayOf(new Date()));
  const ledger = whole && claimableOf(whole);
  const unpaid = ledger?.invoices.filter((invoice) => invoice.principalLeft > 0) ?? [];
  if (!ledger || unpaid.length === 0) return { refusal: nothingToClaim(whole) } as const;
  const owed = owedOf(ledger);
  // As the letters of the same name (`letterAmount`): the indemnities from the firm reminder on, interest in the last one only (question 213).
  const total = reminderAmount(level, owed);
  // The code only goes to an address a colleague has confirmed (question 112); otherwise the message leaves without it.
  const code = contact.status === 'VERIFIED' ? await codeOf(tx, caseId) : undefined;
  const issued = new Map(found.invoices.map((invoice) => [invoice.id, invoice.issuedOn]));
  return {
    refusal: undefined,
    to: contact.value,
    data: {
      case: {
        reference: found.reference,
        total_due: money(total),
        // What the total is made of, as `reminderAmount` counts it: for the versions published by the firm.
        principal: money(owed.principal),
        ...(level >= 2 && owed.fees > 0 ? { fees: money(owed.fees) } : {}),
        ...(level >= 3 && owed.interest > 0 ? { interest: money(owed.interest) } : {}),
        ...(code ? { access_code: code } : {}),
      },
      creditor: { name: found.creditor.name },
      debtor: {
        company_name: found.debtor.name,
        siren: sirenGroups(found.debtor.siren ?? ''),
        ...(found.contactName ? { contact_name: found.contactName } : {}),
      },
      invoices: claimedOf(ledger, level).map((claimed) => {
        const invoice = ledger.invoices.find((item) => item.id === claimed.id)!;
        return {
          number: invoice.number,
          issue_date: day(issued.get(invoice.id) ?? invoice.dueOn),
          due_date: day(invoice.dueOn),
          principal: money(claimed.principal),
          ...(claimed.paid > 0 ? { paid: money(claimed.paid) } : {}),
          ...(claimed.interest > 0 ? { late_fees: money(claimed.interest) } : {}),
          ...(claimed.fees > 0 ? { indemnity: money(claimed.fees) } : {}),
          total: money(claimed.total),
        };
      }),
    },
  };
}

/**
 * What the e-mail of a clearance certificate says (question 210), read with the rights of the colleague who asked: the
 * validated « Votre dossier est soldé », for a case closed or not; the certificate itself is the joined PDF, whose writing
 * checks again that nothing is due.
 */
async function clearanceFactsOf(tx: Transaction, caseId: string, contactId: string) {
  const found = await tx.case.findFirst({
    where: { id: caseId, anonymizedAt: null },
    select: {
      reference: true,
      closedOn: true,
      creditor: { select: { name: true } },
      contacts: { where: { id: contactId, kind: 'EMAIL', status: { not: 'INVALID' } }, select: { value: true } },
    },
  });
  const contact = found?.contacts[0];
  if (!found || !contact) return { refusal: found ? 'NO_EMAIL' : 'CASE_CLOSED' } as const;
  return {
    refusal: undefined,
    to: contact.value,
    data: {
      case: { reference: found.reference, ...(found.closedOn ? { closed_date: day(found.closedOn) } : {}) },
      creditor: { name: found.creditor.name },
    },
  };
}

/**
 * What the proposal of a plan says by e-mail (question 210), read with the rights of the colleague who asked: the validated
 * notice « Nouveau message », whose button opens the debtor space, where the plan that waits for its debtor is read and
 * accepted. Nothing of the plan, no access code, no personal link. A company only: the notice asks for its SIREN.
 */
async function proposalFactsOf(tx: Transaction, caseId: string, contactId: string, portal: string) {
  const found = await tx.case.findFirst({
    where: { id: caseId, closedOn: null, anonymizedAt: null },
    select: {
      reference: true,
      status: true,
      _count: { select: { plans: { where: { status: { in: ['ACTIVE', 'DEFAULT'] } } } } },
      creditor: { select: { name: true } },
      debtor: { select: { siren: true, kind: true } },
      contacts: { where: { id: contactId, kind: 'EMAIL', status: { not: 'INVALID' } }, select: { value: true } },
      plans: { where: { status: 'WAITING_DEBTOR' }, select: { id: true }, take: 1 },
    },
  });
  const contact = found?.contacts[0];
  if (!found || !contact) return { refusal: found ? 'NO_EMAIL' : 'CASE_CLOSED' } as const;
  if (found.debtor.kind === 'INDIVIDUAL' || !found.debtor.siren) return { refusal: 'INDIVIDUAL' } as const;
  // The proposal answers the debtor: a promise of payment does not hold it (question 218).
  const suspended = suspensionOf(found.status, await respectedOf(tx, caseId, found._count.plans, dayOf(new Date())), null, await isInsolvent(tx, caseId));
  if (suspended) return { refusal: suspended } as const;
  if (found.plans.length === 0) return { refusal: 'NO_PLAN_PROPOSED' } as const;
  return {
    refusal: undefined,
    to: contact.value,
    data: {
      // The page of the plan, opened once the debtor has signed in: a path that names nobody.
      action_url: `${portal.replace(/\/+$/u, '')}/espace/echeancier`,
      case: { reference: found.reference },
      creditor: { name: found.creditor.name },
      message: { subject: 'Proposition d’échéancier' },
    },
  };
}

/**
 * What the notice of a new message says (question 241), read with the rights of the colleague who answered: the validated
 * e-mail « Nouveau message », whose button opens the messages of the debtor space. Nothing of the answer, no access code, no
 * personal link. A company only: the notice asks for its SIREN.
 */
async function noticeFactsOf(tx: Transaction, caseId: string, contactId: string, portal: string) {
  const found = await tx.case.findFirst({
    where: { id: caseId, closedOn: null, anonymizedAt: null },
    select: {
      reference: true,
      firstLetterOn: true,
      creditor: { select: { name: true } },
      debtor: { select: { siren: true, kind: true } },
      contacts: { where: { id: contactId, kind: 'EMAIL', status: { not: 'INVALID' } }, select: { value: true } },
    },
  });
  const contact = found?.contacts[0];
  if (!found || !contact) return { refusal: found ? 'NO_EMAIL' : 'CASE_CLOSED' } as const;
  if (found.debtor.kind === 'INDIVIDUAL' || !found.debtor.siren) return { refusal: 'INDIVIDUAL' } as const;
  if (!found.firstLetterOn) return { refusal: 'NO_FIRST_LETTER' } as const;
  return {
    refusal: undefined,
    to: contact.value,
    data: {
      // The messages, opened once the debtor has signed in: a path that names nobody.
      action_url: `${portal.replace(/\/+$/u, '')}/espace/messages`,
      case: { reference: found.reference },
      creditor: { name: found.creditor.name },
    },
  };
}

/**
 * What the reminder of an installment says (question 221), read with the rights of the colleague who asked: the next
 * installment of the running plan, as it stands when it leaves on `today` (a day of Paris). No access code, no personal
 * link: the portal.
 */
async function installmentFactsOf(database: Database, tx: Transaction, caseId: string, contactId: string, today: string) {
  const found = await tx.case.findFirst({
    where: { id: caseId, closedOn: null, anonymizedAt: null },
    select: {
      reference: true,
      status: true,
      calls: LAST_PROMISE,
      contacts: { where: { id: contactId, kind: 'EMAIL', status: { not: 'INVALID' } }, select: { value: true } },
      plans: { where: { status: { in: ['ACTIVE', 'DEFAULT'] } }, orderBy: { createdAt: 'desc' }, take: 1, select: PLAN_INSTALLMENTS },
    },
  });
  const contact = found?.contacts[0];
  if (!found || !contact) return { refusal: found ? 'NO_EMAIL' : 'CASE_CLOSED' } as const;
  // A collective procedure, a dispute or a promise of payment until its day stops it (question 218); the running plan is
  // what it is about.
  const suspended = suspensionOf(found.status, 0, promisedUntil(found.calls, today), await isInsolvent(tx, caseId));
  if (suspended) return { refusal: suspended } as const;
  const plan = found.plans[0];
  const next = plan && (await nextInstallment(new Ledgers(database, new Audit(database)), plan, dayOf(new Date())));
  if (!next) return { refusal: 'NO_NEXT_INSTALLMENT' } as const;
  return {
    refusal: undefined,
    to: contact.value,
    data: {
      case: { reference: found.reference },
      installment: { amount: money(next.amount), due_date: day(next.dueOn), number: next.number },
      plan: { installment_count: next.count },
    },
  };
}

/**
 * What an automatic e-mail of an installment says (17/12/2026), read with the rights of the application: the installment
 * the worker chose, still unpaid, of a plan that runs on track; before its date, the reminder; after it, the notice with
 * the last day of the tolerance (`grace_deadline`) and the balance of the case. A collective procedure, a dispute or a
 * promise of payment until its day stops it, as the reminder a colleague asks for.
 */
async function automaticFactsOf(tx: Transaction, caseId: string, contactId: string, installmentId: string, missed: boolean, portal: string | undefined) {
  const found = await tx.case.findFirst({
    where: { id: caseId, closedOn: null, anonymizedAt: null },
    select: {
      reference: true,
      status: true,
      calls: LAST_PROMISE,
      contacts: { where: { id: contactId, kind: 'EMAIL', status: { not: 'INVALID' } }, select: { value: true } },
      plans: { where: { status: 'ACTIVE', installments: { some: { id: installmentId } } }, take: 1, select: PLAN_INSTALLMENTS },
    },
  });
  const contact = found?.contacts[0];
  if (!found || !contact) return { refusal: found ? 'NO_EMAIL' : 'CASE_CLOSED' } as const;
  const today = dayOf(new Date());
  const suspended = suspensionOf(found.status, 0, promisedUntil(found.calls, today), await isInsolvent(tx, caseId));
  if (suspended) return { refusal: suspended } as const;
  const plan = found.plans[0];
  const wanted = await tx.installment.findFirst({ where: { id: installmentId, caseId }, select: { number: true } });
  if (!plan || !wanted) return { refusal: 'NO_NEXT_INSTALLMENT' } as const;
  // Read as `respectedPlans` reads them: the payments since the plan was made, cheques returned unpaid apart.
  const since = plan.createdAt.toISOString().slice(0, 10);
  const payments = await tx.payment.findMany({ where: { caseId, status: { not: 'BOUNCED' } }, select: { receivedOn: true, amountCents: true } });
  const paid = payments.filter((payment) => payment.receivedOn.toISOString().slice(0, 10) >= since).reduce((sum, payment) => sum + payment.amountCents, 0);
  const { installments, left } = installmentStates(
    plan.installments.map((row) => ({ number: row.number, dueOn: row.dueOn.toISOString().slice(0, 10), amount: row.amountCents })),
    paid,
    today,
  );
  const row = installments.find((item) => item.number === wanted.number);
  // Paid meanwhile, or no longer what was due: nothing leaves.
  if (!row || row.state !== (missed ? 'MISSED' : 'UPCOMING')) return { refusal: 'NO_NEXT_INSTALLMENT' } as const;
  if (!missed)
    return {
      refusal: undefined,
      to: contact.value,
      data: {
        case: { reference: found.reference },
        installment: { amount: money(row.amount), due_date: day(row.date), number: row.number },
        plan: { installment_count: installments.length },
      },
    };
  if (!portal) return { refusal: 'NOT_AVAILABLE' } as const;
  const { tolerance } = planDaysFrom(await SettingValues.read(tx));
  return {
    refusal: undefined,
    to: contact.value,
    data: {
      action_url: portal.replace(/\/+$/u, ''),
      // What is left to pay of the plan: the worker does not read the ledger of the case.
      case: { balance: money(left), reference: found.reference },
      installment: { amount: money(row.amount), due_date: day(row.date), grace_deadline: day(dayPlus(row.date, tolerance)), number: row.number },
      plan: { installment_count: installments.length },
    },
  };
}

/**
 * Beginning of every reason a line fails for once it has been taken, and of none other: a failed line says whether it ever
 * left this machine (held by `keep_sending`). What the provider says afterwards is only believed of the first kind.
 */
export const PROVIDER_FAILURE = 'PROVIDER_';

/**
 * A line that has not left fails, once: said in the history of the case and to the colleague who asked for it, without a
 * word of why beyond a code. `from` is the
 * state the caller knows it in: `QUEUED` for whatever stops it before it is taken (a line taken meanwhile is left alone:
 * nobody here knows what has left), `UNCERTAIN` for the one task that took it and heard the provider refuse.
 */
export async function markFailed(
  asApplication: Run,
  sending: string,
  caseId: string,
  failure: string,
  from: 'QUEUED' | 'UNCERTAIN',
): Promise<{ code: string; failed: boolean }> {
  const taken = from === 'UNCERTAIN';
  const code = CODE.test(failure) && failure.startsWith(PROVIDER_FAILURE) === taken ? failure : taken ? 'PROVIDER_FAILED' : 'SENDING_FAILED';
  const failed = await asApplication(async (tx) => {
    const { count } = await tx.sending.updateMany({ where: { id: sending, status: from }, data: { status: 'FAILED', failure: code } });
    if (count) {
      // An anonymized case takes no more history.
      await tx.$executeRaw`SELECT app.add_case_event(${caseId}::uuid, 'REMINDER_FAILED', 'Relance non envoyée', NULL, 'danger'::event_tone, false) WHERE app.case_writable(${caseId}::uuid)`;
      // And the colleague who asked for it is told in the application, once: with the failure, or not at all.
      await tx.$executeRaw`SELECT app.tell_sending_failed(${sending}::uuid)`;
    }
    return count === 1;
  });
  return { code, failed };
}
/** Names of the letters in the history (question 210). */
const LETTER_NAMES: Record<string, string> = {
  FRIENDLY: 'relance amiable',
  FIRM: 'relance ferme',
  FORMAL_NOTICE: 'mise en demeure',
  PAYMENT_PLAN: 'proposition d’échéancier',
  CLEARANCE: 'attestation de solde',
  // « Envoyer » of Documents: the document posted as it is.
  DOCUMENT: 'document',
};
/** A letter sent through MySendingBox outside Legarec, matched with the case (13/12/2026). */
const IMPORTED = 'importé de MySendingBox';
/** What the history says of a line: its channel, then its level; level null by e-mail, the reminder of an installment (question 221). */
export const detailOf = (line: { channel: string; template: string; level: number | null }) =>
  line.channel === 'EMAIL'
    ? line.level === null
      ? line.template === 'PAYMENT_PLAN'
        ? 'E-mail · proposition d’échéancier'
        : line.template === 'CLEARANCE'
          ? 'E-mail · attestation de solde'
          : line.template === 'PORTAL_NOTICE'
            ? 'E-mail · avis de nouveau message'
            : line.template === 'INSTALLMENT_MISSED'
              ? 'E-mail · échéance impayée'
              : 'E-mail · rappel d’échéance'
      : `E-mail · niveau ${line.level}`
    : line.template === 'IMPORTED'
      ? `${line.channel === 'REGISTERED_LETTER' ? 'Courrier recommandé' : 'Courrier'} ${IMPORTED}`
      : `${line.channel === 'REGISTERED_LETTER' ? 'Courrier recommandé' : 'Courrier'} · ${LETTER_NAMES[line.template] ?? 'courrier'}`;
/** The title of the history when a line has left: a reminder, unless it is a document or a certificate. */
const SENT_TITLES: Record<string, string> = {
  DOCUMENT: 'Document envoyé',
  CLEARANCE: 'Attestation de solde envoyée',
  PORTAL_NOTICE: 'Avis de nouveau message envoyé',
  INSTALLMENT_MISSED: 'E-mail automatique envoyé',
};
export const sentNote = (caseId: string, line: { channel: string; template: string; level: number | null }) => (tx: Transaction) =>
  tx.$executeRaw`SELECT app.add_case_event(${caseId}::uuid, 'REMINDER_SENT', ${SENT_TITLES[line.template] ?? 'Relance envoyée'}, ${detailOf(line)}, 'info'::event_tone, false) WHERE app.case_writable(${caseId}::uuid)`;
/** How long a sent line may stay without its event before the sweep writes it: far more than the two writes of a task take. */
const UNSAID_MS = 2 * 60_000;

/** The history of an e-mail noted as sent for want of any answer: as when a person notes it (« Relance notée partie »). */
const NOTED_TITLES: Record<string, string> = {
  DOCUMENT: 'Document noté parti',
  CLEARANCE: 'Attestation de solde notée partie',
  PORTAL_NOTICE: 'Avis de nouveau message noté parti',
};

/**
 * No e-mail stays uncertain for ever. One that Resend never settled (no event) and that nobody noted within
 * `UNCERTAIN_SETTLE_DAYS` of its request is noted as sent on the day it was asked: the cautious reading that the cap of
 * the debtor, the next level and the gap of 7 days already make of it, so nothing they decide changes. Forward only, as
 * `keep_sending` wants (`UNCERTAIN` → `SENT`); a line settled meanwhile, by a person or an event, is left alone. The age
 * is read on the clock of the database. Registered letters stay with a person: only MySendingBox makes a first letter.
 */
export async function settleUnanswered(asApplication: Run): Promise<number> {
  return asApplication(async (tx) => {
    const lines = await tx.$queryRaw<{ id: string; case_id: string; template: string; level: number | null; created_at: Date }[]>`
      SELECT s.id, s.case_id, s.template, s.level, s.created_at FROM sendings s
      WHERE s.status = 'UNCERTAIN' AND s.channel = 'EMAIL' AND s.created_at <= now() - make_interval(days => ${UNCERTAIN_SETTLE_DAYS}::int)
      ORDER BY s.created_at, s.id LIMIT 200`;
    let settled = 0;
    for (const line of lines) {
      const { count } = await tx.sending.updateMany({ where: { id: line.id, status: 'UNCERTAIN' }, data: { status: 'SENT', sentAt: line.created_at } });
      if (!count) continue;
      settled += 1;
      const title = NOTED_TITLES[line.template] ?? 'Relance notée partie';
      const detail = `${detailOf({ channel: 'EMAIL', template: line.template, level: line.level })} · sans réponse de Resend en ${UNCERTAIN_SETTLE_DAYS} jours`;
      await tx.$executeRaw`SELECT app.add_case_event(${line.case_id}::uuid, 'REMINDER_SENT', ${title}, ${detail}, 'info'::event_tone, false) WHERE app.case_writable(${line.case_id}::uuid)`;
    }
    return settled;
  });
}

/**
 * No line stays queued for ever. Every few minutes: those whose task was abandoned before anything left (the author gone,
 * a task refused or interrupted before the line was taken) fail with its code; those that have waited beyond their time
 * (`sendingDeadline`) fail as `EXPIRED`. A line already taken is never touched, even when a task takes it between the
 * reading and the writing here: nobody knows what has left. And a line sent whose task was cut before the history said so
 * gets its « Relance envoyée », in the name of the application.
 */
export async function sweepSendings(asApplication: Run, now: Date = new Date()): Promise<number> {
  const [settings, waiting] = await asApplication(
    async (tx) =>
      [
        await SettingValues.read(tx),
        await tx.$queryRaw<{ id: string; case_id: string; created_at: Date; abandoned: boolean; failure: string | null }[]>`
      SELECT s.id, s.case_id, s.created_at, coalesce(bool_or(o.failed_at IS NOT NULL), false) AS abandoned, max(o.failure) AS failure
      FROM sendings s LEFT JOIN outbox o ON o.queue = 'reminders' AND o.name IN ('case-reminder', 'case-letter') AND o.payload->>'sending' = s.id::text
      WHERE s.status = 'QUEUED' GROUP BY s.id ORDER BY s.id LIMIT 1000`,
      ] as const,
  );
  const hours = contactHours((field) => settings.text('firm', 'relances', field));
  let failed = 0;
  for (const line of waiting) {
    // Started and never ended, but the line was never taken: nothing has left.
    const code = line.abandoned
      ? line.failure === 'UNCERTAIN'
        ? 'INTERRUPTED'
        : (line.failure ?? 'TASK_FAILED')
      : now >= sendingDeadline(line.created_at, hours)
        ? 'EXPIRED'
        : null;
    if (!code) continue;
    if ((await markFailed(asApplication, line.id, line.case_id, code, 'QUEUED')).failed) failed += 1;
  }
  await settleUnanswered(asApplication);
  // Sent a moment ago at least, and no « Relance envoyée » on the case since: the task was cut between its two writes. Never a
  // letter imported from MySendingBox: its history says « Courrier importé de MySendingBox » (13/12/2026).
  const before = new Date(now.getTime() - UNSAID_MS);
  await asApplication(async (tx) => {
    const unsaid = await tx.$queryRaw<{ case_id: string; channel: string; template: string; level: number | null }[]>`
      SELECT s.case_id, s.channel::text, s.template, s.level FROM sendings s
      WHERE s.status = 'SENT' AND s.template <> 'IMPORTED' AND s.sent_at < ${before} AND s.sent_at > ${before}::timestamptz - interval '7 days'
        AND app.case_writable(s.case_id)
        AND NOT EXISTS (SELECT 1 FROM case_events e WHERE e.case_id = s.case_id AND e.kind = 'REMINDER_SENT' AND e.occurred_at >= s.sent_at - interval '1 minute')
      ORDER BY s.sent_at LIMIT 200`;
    for (const line of unsaid) await sentNote(line.case_id, line)(tx);
  });
  return failed;
}

/**
 * Sends what a request has written in `sendings`. Before anything leaves, the line passes from « queued » to « uncertain »,
 * once: a task delivered twice, or started again after a cut, finds it taken and sends nothing. Then the provider says what
 * happened: sent, refused (nothing left), or nothing clear, and the line stays uncertain until a person decides.
 */
export function sendingJobs({
  database,
  asWorker,
  vault,
  emails,
  resend,
  production,
  real,
  devRecipients,
  simulate,
  now = () => new Date(),
  letters,
  portal,
}: Parts): Record<string, JobDefinition> {
  /** What the provider said, then the history: « Relance envoyée » once it has left, not before (question 219). */
  const sent = async (
    asApplication: Run,
    asAuthor: Run,
    sending: string,
    caseId: string,
    level: number | null,
    data: { simulated?: boolean; providerRef?: string },
    template = level === null ? 'INSTALLMENT' : 'REMINDER',
  ) => {
    const { count } = await asApplication((tx) =>
      tx.sending.updateMany({ where: { id: sending, status: 'UNCERTAIN' }, data: { status: 'SENT', sentAt: new Date(), ...data } }),
    );
    if (!count) return;
    // Neither the address nor the text: the channel and the level. In the name of the colleague who asked, as long as
    // the case is still theirs; of the application otherwise.
    // Only a refusal of the rights hands it to the application; anything else surfaces, and the sweep says it later.
    const note = sentNote(caseId, { channel: 'EMAIL', template, level });
    await asAuthor(note).catch((error: unknown) => {
      if (databaseCode(error) !== '42501') throw error;
      return asApplication(note);
    });
  };
  const fail = async (asApplication: Run, sending: string, caseId: string, failure: string, from: 'QUEUED' | 'UNCERTAIN' = 'QUEUED'): Promise<never> => {
    throw new GiveUp((await markFailed(asApplication, sending, caseId, failure, from)).code);
  };

  return {
    'case-reminder': {
      // The team asks for it; the worker queues the automatic e-mails of an installment itself (17/12/2026).
      from: ['STAFF', 'SYSTEM'],
      // It reaches a debtor: one try, and the line itself is taken before the provider is called.
      repeatable: false,
      run: async ({ payload, asAuthor, authorize, authored }) => {
        const automatic = authored === false;
        const sending = id(payload.sending);
        const caseId = id(payload.case);
        let asApplication: Run;
        try {
          asApplication = await authorize(mayActOn(caseId));
        } catch (error) {
          // The right to act on the case was lost meanwhile: the line fails, under the rights of the worker.
          if (error instanceof GiveUp) return fail(asWorker, sending, caseId, error.code);
          throw error;
        }
        const line = await asApplication((tx) =>
          tx.sending.findFirst({
            where: { id: sending, caseId },
            select: { status: true, channel: true, template: true, level: true, contactId: true, createdAt: true },
          }),
        );
        if (!line) throw new GiveUp('UNKNOWN_SENDING');
        // Already taken by another delivery: whatever happened to it, nothing more leaves from here.
        if (line.status !== 'QUEUED') return;
        // Without an author, only the e-mails of an installment, of a line written by the worker for this installment.
        const missed = line.template === 'INSTALLMENT_MISSED';
        if (automatic && ((line.template !== 'INSTALLMENT' && !missed) || typeof payload.installment !== 'string'))
          return fail(asApplication, sending, caseId, 'NOT_AVAILABLE');
        if (missed && !automatic) return fail(asApplication, sending, caseId, 'NOT_AVAILABLE');
        // What the e-mail says is read with the rights of its author, or of the application for the worker's own.
        const reader: Run = automatic ? asApplication : asAuthor;
        const installment = line.template === 'INSTALLMENT' || missed;
        const proposal = line.template === 'PAYMENT_PLAN';
        // The clearance certificate, joined to the validated e-mail of a settled case.
        const clearance = line.template === 'CLEARANCE';
        // The notice of a new message, after an answer of the team in the space of the debtor (question 241).
        const notice = line.template === 'PORTAL_NOTICE';
        if (
          line.channel !== 'EMAIL' ||
          !line.contactId ||
          (!installment && !proposal && !clearance && !notice && !line.level) ||
          ((proposal || notice) && !portal) ||
          (clearance && !letters)
        )
          return fail(asApplication, sending, caseId, 'NOT_AVAILABLE');
        const { contactId } = line;
        const level = installment ? null : line.level!;
        // A delay in the task: the letter of the level goes with the e-mail (Rédaction).
        const joined = clearance ? 'CLEARANCE' : typeof payload.delay === 'number' && level !== null ? LETTER_OF_LEVEL[level] : undefined;
        if (typeof payload.delay === 'number' && (!joined || !letters)) return fail(asApplication, sending, caseId, 'NOT_AVAILABLE');
        const settings = await asApplication((tx) => SettingValues.read(tx));
        const hours = contactHours((field) => settings.text('firm', 'relances', field));
        const moment = now();
        // One that has waited too long never leaves (a key, a value of the firm, the hours).
        if (moment >= sendingDeadline(line.createdAt, hours)) return fail(asApplication, sending, caseId, 'EXPIRED');
        const facts = await reader<Facts>((tx) =>
          automatic
            ? automaticFactsOf(tx, caseId, contactId, String(payload.installment), missed, portal)
            : clearance
              ? clearanceFactsOf(tx, caseId, contactId)
              : proposal
                ? proposalFactsOf(tx, caseId, contactId, portal!)
                : notice
                  ? noticeFactsOf(tx, caseId, contactId, portal!)
                  : level === null
                    ? installmentFactsOf(database, tx, caseId, contactId, dayOf(moment))
                    : reminderFactsOf(new Ledgers(database, new Audit(database)), sealedCodeOf(vault), tx, caseId, contactId, level, dayOf(moment)),
        );
        if (facts.refusal !== undefined) return fail(asApplication, sending, caseId, facts.refusal);
        // A value of the firm still between brackets: it waits until the Director has typed it. Asked of the settings,
        // never of the message: a debtor whose name holds brackets waits for nothing.
        if (await emails.firmIncomplete()) throw new TryLater('FIRM_INCOMPLETE');
        let message: AutomaticMessage;
        try {
          message = await emails.compose(
            clearance
              ? 'case-closed'
              : proposal || notice
                ? 'debtor-new-message'
                : missed
                  ? 'installment-missed'
                  : level === null
                    ? 'installment-reminder'
                    : (`reminder-${level}` as AutomaticEmail),
            facts.to,
            facts.data,
          );
        } catch {
          // What the template refuses may quote the debtor: only a code stays.
          return fail(asApplication, sending, caseId, 'UNREADABLE_MESSAGE');
        }
        // One that has waited never leaves at night, on a Sunday nor on a public holiday (question 161).
        if (hours.outsideHours('EMAIL', dayOf(moment), timeOf(moment))) throw new TryLater('OUTSIDE_HOURS');
        let letter: Extract<Awaited<ReturnType<LetterPreparer>>, { refusal: undefined }> | undefined;
        if (joined && letters) {
          const prepared = await letters.prepare(asAuthor, asApplication, caseId, joined, 'Par e-mail', dayOf(moment), clearance ? 8 : Number(payload.delay));
          if (prepared.refusal !== undefined) return fail(asApplication, sending, caseId, prepared.refusal);
          letter = prepared;
        }
        const [stored] = await asApplication(
          (tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key('RESEND_API_KEY')`,
        );
        const key = stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
        if (!key && production) throw new TryLater('NO_KEY');
        if (key && !real() && !allowedOutsideProduction(facts.to, devRecipients)) return fail(asApplication, sending, caseId, 'DEV_RECIPIENT');
        // From here on, a second run sends nothing. A joined letter is kept in the case with the line, at the same moment.
        let attachment: Attachment | undefined;
        if (letter && letters) {
          const today = dayOf(moment);
          const file = await letters.storage.put(letter.bytes);
          const { title, category } = letter;
          try {
            await asApplication(async (tx) => {
              const found = await tx.case.findFirst({ where: { id: caseId }, select: { creditorId: true } });
              if (!found) throw new GiveUp('UNKNOWN_CASE');
              const document = await tx.document.create({
                data: {
                  caseId,
                  creditorId: found.creditorId,
                  category,
                  kind: 'PDF',
                  title: `${title} (e-mail)`,
                  originalName: `courrier-${today}.pdf`,
                  storageKey: file.key,
                  sizeBytes: file.size,
                  sha256: file.sha256,
                  source: 'GENERATED',
                  scanStatus: 'CLEAN',
                  scannedAt: new Date(),
                },
                select: { id: true },
              });
              const { count } = await tx.sending.updateMany({
                where: { id: sending, status: 'QUEUED' },
                data: { status: 'UNCERTAIN', documentId: document.id },
              });
              if (count !== 1) throw new GiveUp('ALREADY_TAKEN');
            });
          } catch (error) {
            await letters.storage.remove(file.key);
            if (error instanceof GiveUp && error.code === 'ALREADY_TAKEN') return;
            throw error;
          }
          attachment = { filename: `courrier-${today}.pdf`, content: letter.bytes };
        } else {
          const taken = await asApplication((tx) => tx.sending.updateMany({ where: { id: sending, status: 'QUEUED' }, data: { status: 'UNCERTAIN' } }));
          if (taken.count !== 1) return;
        }
        if (!key) {
          await simulate(message);
          await sent(
            asApplication,
            reader,
            sending,
            caseId,
            level,
            { simulated: true },
            proposal ? 'PAYMENT_PLAN' : clearance ? 'CLEARANCE' : notice ? 'PORTAL_NOTICE' : missed ? 'INSTALLMENT_MISSED' : undefined,
          );
          return;
        }
        let ref: string;
        try {
          ({ ref } = await resend.send(key, message, `sending/${sending}`, sending, attachment));
        } catch (error) {
          if (error instanceof ProviderRefused) return fail(asApplication, sending, caseId, error.code, 'UNCERTAIN');
          // Nothing clear came back: the line stays uncertain, and so does its task.
          throw new GiveUp('UNCERTAIN');
        }
        await sent(
          asApplication,
          reader,
          sending,
          caseId,
          level,
          { providerRef: ref },
          proposal ? 'PAYMENT_PLAN' : clearance ? 'CLEARANCE' : notice ? 'PORTAL_NOTICE' : missed ? 'INSTALLMENT_MISSED' : undefined,
        );
      },
    },
  };
}
