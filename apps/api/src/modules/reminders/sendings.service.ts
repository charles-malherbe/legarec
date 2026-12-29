import {
  contactHours,
  REMINDER_GAP_DAYS,
  UNCERTAIN_BLOCK_HOURS,
  type BatchTemplate,
  type ReminderPreview,
  type REQUEST_BODIES,
  type SendingOutcome,
  type SendingRefusal,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { emailConfigOf, firmIncomplete } from '../../emails/config';
import { postalOf, streetLinesOf } from '../../letters/postal';
import { Audit } from '../../platform/audit/audit';
import { Clock } from '../../platform/clock';
import { CONFIG, type Config } from '../../platform/config/config';
import { databaseCode } from '../../platform/database/codes';
import { Database } from '../../platform/database/database';
import { conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { dayOf, timeOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { mayActOn } from '../../platform/queue/jobs';
import { Outbox } from '../../platform/queue/outbox';
import { normalized } from '../cases/cases.service';
import { Ledgers } from '../payments/ledger';
import { nextInstallment, PLAN_INSTALLMENTS, respectedOf } from '../payments/plans';
import { SettingValues } from '../settings/values';
import { insolventCases } from '../insolvency/insolvency';
import { capOf, capPeriod, heldUntil, LAST_PROMISE, promisedUntil, suspensionOf } from './contact-rules';
import { MessageCaps } from './message-caps';
import { smsReminderText } from './sms-reminder';

type Reminder = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/:id/reminders']>;
type Template = Reminder['template'] | 'INSTALLMENT' | 'PAYMENT_PLAN' | 'CLEARANCE';
/** Between two notices of a new message for the same case: one e-mail for the answers of a day. */
const NOTICE_GAP_MS = 24 * 3_600_000;
/** What leaves by the post: the three reminders, the proposal of a plan of Rédaction, and a document of the case. */
type LetterOf = Reminder['template'] | 'PAYMENT_PLAN' | 'CLEARANCE' | 'DOCUMENT';
type Wanted = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/reminders']>['items'][number];
/** The validated e-mail of the kit for each template of the form: reminder-1 to reminder-3 (question 212). */
export const REMINDER_LEVELS = { FRIENDLY: 1, FIRM: 2, FORMAL_NOTICE: 3 } as const;
/**
 * What a grouped reminder sends, by the highest level that has left the case by e-mail: the friendly reminder, then the
 * firm one. The formal notice is never sent in a batch: a colleague decides it from the case (question 220).
 */
/** The installment a colleague confirmed reminding (question 221). */
type ExpectedInstallment = z.infer<(typeof REQUEST_BODIES)['staff']['POST /payment-plans/:id/reminder']>;
const NEXT_IN_BATCH: readonly (BatchTemplate | undefined)[] = ['FRIENDLY', 'FIRM'];
const GAP_MS = REMINDER_GAP_DAYS * 86_400_000;
const UNCERTAIN_MS = UNCERTAIN_BLOCK_HOURS * 3_600_000;
const refused = (reason: SendingRefusal) => conflict(reason);
/** A number that receives an SMS: a French mobile, or a number abroad (as a payment link). */
const MOBILE = /^(0[67][0-9]{8}|\+[1-9][0-9]{6,14})$/u;
/** A document says what it says: no delay is written in it. */
const LETTER_DELAY_UNUSED = 8;

/** What the rules read of a case; the main address first, as the form of the case proposes it. */
const CASE = {
  id: true,
  creditorId: true,
  debtorId: true,
  status: true,
  closedOn: true,
  anonymizedAt: true,
  firstLetterReference: true,
  firstLetterOn: true,
  formalNoticeOn: true,
  debtorAddress: true,
  debtorPostalCode: true,
  debtorCity: true,
  addressCheckSince: true,
  debtor: { select: { kind: true, siren: true } },
  contacts: {
    where: { kind: 'EMAIL' as const, status: { not: 'INVALID' as const } },
    select: { id: true, valueNormalized: true },
    orderBy: [{ isPrimary: 'desc' as const }, { createdAt: 'asc' as const }],
  },
  _count: { select: { plans: { where: { status: { in: ['ACTIVE' as const, 'DEFAULT' as const] } } } } },
  calls: LAST_PROMISE,
};
interface Found {
  id: string;
  creditorId: string;
  debtorId: string;
  status: string;
  closedOn: Date | null;
  anonymizedAt: Date | null;
  firstLetterReference: string | null;
  firstLetterOn: Date | null;
  formalNoticeOn: Date | null;
  debtorAddress: string | null;
  debtorPostalCode: string | null;
  debtorCity: string | null;
  /** A letter came back for want of a right address (lot 7): no letter leaves until it is confirmed or changed. */
  addressCheckSince: Date | null;
  debtor: { kind: string; siren: string | null };
  contacts: { id: string; valueNormalized: string }[];
  _count: { plans: number };
  /** The promise of payment that holds, if any (`LAST_PROMISE`). */
  calls: { promiseOn: Date | null }[];
  /** A collective procedure of the debtor not lifted for the case (`insolventCases`, watch of the BODACC). */
  insolvent: boolean;
}
/** What has been asked for a case so far, whatever became of it. */
interface Line {
  channel: string;
  template: string;
  level: number | null;
  status: string;
  sentAt: Date | null;
  /** The provider itself said that the message had left (webhooks of Resend). */
  confirmedAt: Date | null;
  createdAt: Date;
}
/** `override`: the reason a colleague gave to go beyond the cap (question 214), used only when it is reached. */
type Chosen = { contactId: string; template: Template; override?: string } | SendingRefusal;
/** Who may override the cap of contacts (question 214); PostgreSQL asks it again (`app.check_cap_override`). */
const OVERRIDERS: ReadonlySet<string> = new Set(['COLLECTION_MANAGER', 'DIRECTOR', 'DEVELOPER']);
const currentStaffRole = () => {
  const actor = currentActor();
  return actor.kind === 'staff' ? actor.role : null;
};
/** What does not depend on the case: read once for a request. */
interface Rules {
  now: Date;
  firmIncomplete: boolean;
  serviceReady: boolean;
  outsideHours: boolean;
  period: [from: string, to: string];
  cap: number;
}

/** Nobody knows whether it has left, and nothing tells it later: it holds the case for a time only (question 220). */
const stillUncertain = (line: Line, now: Date) => line.status === 'UNCERTAIN' && now.getTime() - line.createdAt.getTime() < UNCERTAIN_MS;
/**
 * A line that has failed and yet has left, by the word of the provider itself: it keeps its status for ever, and counts as
 * one that has left, so that the same level never leaves twice in its name.
 */
const failed = (line: Line) => line.status === 'FAILED' && !line.confirmedAt;
/**
 * A line that waits, or whose fate is unknown since less than two days: nothing more is asked for the case meanwhile, by
 * the same channel (an e-mail, or a letter).
 */
const pending = (lines: readonly Line[], now: Date, channel: 'EMAIL' | 'LETTER' = 'EMAIL') =>
  lines.some(
    (line) =>
      // A notice of a new message is no reminder: it neither waits for one nor holds one back.
      line.template !== 'PORTAL_NOTICE' &&
      (channel === 'EMAIL' ? line.channel === 'EMAIL' : line.channel !== 'EMAIL') &&
      (line.status === 'QUEUED' || stillUncertain(line, now)),
  );
/** Templates of a letter that quote the first one: they never are the first (Paramètres › Modèles, « Relance ferme »). */
const QUOTES_FIRST_LETTER: ReadonlySet<string> = new Set(['FIRM', 'FORMAL_NOTICE']);
/**
 * The reminder a case receives from the list now (question 220): the level after the highest that has left by e-mail, at
 * least a week after it. An uncertain line counts as one that has left, on the day it was asked: the cautious reading.
 * Nothing once a formal notice is in the story of the case, whatever its channel, in the lines or on the case itself.
 */
function nextInBatch(found: Found, lines: readonly Line[], now: Date): BatchTemplate | SendingRefusal {
  if (found.status === 'FORMAL_NOTICE' || found.formalNoticeOn || lines.some((line) => line.template === 'FORMAL_NOTICE' && !failed(line)))
    return 'NO_NEXT_REMINDER';
  // Reminders of an installment have no level: they are no step of the reminders.
  const left = lines.filter((line) => line.channel === 'EMAIL' && line.level !== null && line.status !== 'QUEUED' && !failed(line));
  const highest = Math.max(0, ...left.map((line) => line.level ?? 0));
  const template = NEXT_IN_BATCH[highest];
  if (!template) return 'NO_NEXT_REMINDER';
  const last = Math.max(0, ...left.map((line) => (line.sentAt ?? line.confirmedAt ?? line.createdAt).getTime()));
  return now.getTime() - last < GAP_MS ? 'TOO_SOON' : template;
}

/**
 * What leaves for a debtor from a case. The line is written here, with the request; the worker sends it. PostgreSQL decides
 * which cases one reads and acts on, and counts the contacts of the debtor, whatever the creditor.
 */
@Injectable()
export class SendingsService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Ledgers) private readonly ledgers: Ledgers,
    @Inject(MessageCaps) private readonly caps: MessageCaps,
  ) {}

  /**
   * The notice of a new message, once a colleague has answered in the space of the debtor (question 241): the validated
   * e-mail « Nouveau message » to the main address of the case, nothing of the answer; an SMS for an individual, whom the
   * e-mail would ask for a SIREN. Exempted from the cap of contacts and from the suspensions (an answer to the debtor); the debtor can
   * sign in only once the first letter has left. One for the answers of a day. It never stops the answer: the reason it
   * does not leave is returned, null when it is queued; the hours are kept by the worker.
   */
  async noticeOfAnswer(caseId: string): Promise<SendingRefusal | 'NOTICE_SENT_TODAY' | null> {
    const { tx } = this.database;
    const found = await this.caseOf(caseId);
    if (!found || found.closedOn || found.anonymizedAt) return 'CASE_CLOSED';
    if (!found.firstLetterReference || !found.firstLetterOn) return 'NO_FIRST_LETTER';
    // An individual signs in with the reference of the case: told by SMS, on a confirmed mobile (question 256). The worker
    // reads the number, keeps the hours and sends; one for the answers of a day of Paris.
    if (found.debtor.kind === 'INDIVIDUAL') {
      const queued = await this.outbox.add({
        queue: 'sms',
        name: 'portal-notice-sms',
        payload: { case: found.id },
        // The day of Paris as a number the key takes: kept two years, a key never comes back before it is purged.
        dedupeKey: `portal-notice-sms:${found.id}:${(Date.parse(`${dayOf(this.clock.now())}T00:00:00Z`) / 86_400_000) % 1000}`,
      });
      return queued ? null : 'NOTICE_SENT_TODAY';
    }
    if (!found.debtor.siren) return 'INDIVIDUAL';
    const contact = found.contacts[0];
    if (!contact) return 'NO_EMAIL';
    const rules = await this.rules();
    if (rules.firmIncomplete) return 'FIRM_INCOMPLETE';
    if (!rules.serviceReady) return 'SERVICE_NOT_READY';
    // Under the lock of the case: two answers at the same moment queue one notice.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`portal-notice:${found.id}`}, 0))`;
    const since = new Date(rules.now.getTime() - NOTICE_GAP_MS);
    if (await tx.sending.count({ where: { caseId: found.id, template: 'PORTAL_NOTICE', status: { not: 'FAILED' }, createdAt: { gt: since } } }))
      return 'NOTICE_SENT_TODAY';
    const line = await tx.sending.create({
      data: { caseId: found.id, creditorId: found.creditorId, channel: 'EMAIL', template: 'PORTAL_NOTICE', level: null, contactId: contact.id },
      select: { id: true },
    });
    await this.outbox.add({ queue: 'reminders', name: 'case-reminder', payload: { sending: line.id, case: found.id }, dedupeKey: `sending:${line.id}` });
    return null;
  }

  /** A reminder by e-mail, to an address of the case. Refused with the reason (409) when a rule of the firm forbids it. */
  async remind(caseId: string, body: Reminder): Promise<void> {
    const { tx } = this.database;
    const found = await this.caseOf(caseId);
    if (!found) throw notFound();
    if (!(await mayActOn(caseId)(tx))) throw forbidden();
    if (body.channel === 'REGISTERED_LETTER') return this.remindByLetter(found, body.template, 'REGISTERED_LETTER');
    if (body.channel === 'SMS') return this.remindBySms(found, body);
    const rules = await this.rules();
    const stopped = this.ofCase(found, rules.now);
    if (stopped) throw refused(stopped);
    const wanted = normalized('EMAIL', body.recipient);
    const contact = found.contacts.find((item) => item.valueNormalized === wanted);
    if (!contact) throw refused('UNKNOWN_RECIPIENT');
    // The cap may be overridden with a reason by the manager, or the Director on their cases (question 214); the database
    // asks the role again.
    const override = body.capOverride;
    if (override !== undefined && !OVERRIDERS.has(currentStaffRole() ?? '')) throw forbidden();
    const refusal = (await this.queue([found], rules, () => ({ contactId: contact.id, template: body.template, override }))).get(found.id);
    if (refusal) throw refused(refusal);
  }

  /**
   * A reminder by SMS (07/12/2026, question 387), through SMS Partner (simulated outside `SMSPARTNER_ENV=production`): the
   * text of « Relance SMS J+21 » in service, filled with the case, to a mobile of the case, as an SMS of the team (the
   * conversation of the number, `app.queue_case_sms`, task `staff-sms`). The rules of an e-mail reminder: the case open, no
   * collective procedure, dispute, litigation, respected plan nor promise until its day, the first letter sent; then the
   * hours of SMS, a number that answered STOP, the cap of SMS of the debtor (overridden with a reason by the manager, or the
   * Director on their cases). A formal notice never leaves by SMS. No SIREN asked: the text names none.
   */
  private async remindBySms(found: Found, body: Reminder): Promise<void> {
    const { tx } = this.database;
    this.caps.mayOverride(body.capOverride);
    if (body.template === 'FORMAL_NOTICE') throw refused('NOT_AVAILABLE');
    const now = this.clock.now();
    if (found.closedOn || found.anonymizedAt) throw refused('CASE_CLOSED');
    const suspended = suspensionOf(found.status, found._count.plans, promisedUntil(found.calls, dayOf(now)), found.insolvent);
    if (suspended) throw refused(suspended);
    if (!found.firstLetterReference || !found.firstLetterOn) throw refused('NO_FIRST_LETTER');
    const phone = normalized('PHONE', body.recipient);
    // Only a mobile of the case that has not been marked invalid.
    const usable = await tx.caseContact.count({
      where: { caseId: found.id, kind: 'PHONE', invalidatedAt: null, status: { not: 'INVALID' }, valueNormalized: phone },
    });
    if (!usable || !MOBILE.test(phone)) throw refused('UNKNOWN_RECIPIENT');
    const settings = await SettingValues.read(tx);
    if (contactHours((field) => settings.text('firm', 'relances', field)).outsideHours('SMS', dayOf(now), timeOf(now))) throw refused('OUTSIDE_HOURS');
    const written = await smsReminderText(tx, this.ledgers, { caseId: found.id, today: dayOf(now), portal: this.config.DEBTOR_PORTAL_URL });
    if ('refusal' in written) throw refused(written.refusal);
    let row: { exchange: string | null; refusal: string | null } | undefined;
    try {
      [row] = await tx.$queryRaw<
        { exchange: string | null; refusal: string | null }[]
      >`SELECT * FROM app.queue_case_sms(${found.id}::uuid, ${phone}, ${written.text})`;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      if (code === '22023') throw refused('UNKNOWN_RECIPIENT');
      throw error;
    }
    if (!row?.exchange) throw conflict('STOPPED');
    // The cap of SMS of the debtor, all creditors together (question 241): beyond it, the request is taken back whole.
    await this.caps.check(row.exchange, 'SMS', body.capOverride);
    await this.outbox.add({ queue: 'sms', name: 'staff-sms', payload: { exchangeId: row.exchange } });
    await tx.$executeRaw`SELECT app.add_case_event(${found.id}::uuid, 'REMINDER_SENT', 'Relance envoyée', 'SMS · Relance SMS J+21', 'info'::event_tone, false)`;
  }

  /**
   * Reminder of the next installment of a running plan (question 221): by e-mail, to the main address of the case, an
   * individual included, on a colleague's request only. The cap and the hours hold; the link is the portal, never a personal
   * one, and the access code never goes with it. Refused when the installment is no longer the one confirmed.
   */
  async remindInstallment(planId: string, expected: ExpectedInstallment): Promise<void> {
    const { tx } = this.database;
    const plan = await tx.paymentPlan.findFirst({ where: { id: planId }, select: PLAN_INSTALLMENTS });
    const found = plan && (await this.caseOf(plan.caseId));
    if (!plan || !found) throw notFound();
    if (!(await mayActOn(found.id)(tx))) throw forbidden();
    const rules = await this.rules();
    const next = await nextInstallment(this.ledgers, plan, dayOf(rules.now));
    if (!next) throw refused('NO_NEXT_INSTALLMENT');
    if (next.number !== expected.number || next.amount !== expected.amount) throw refused('INSTALLMENT_CHANGED');
    const stopped = this.ofPlanCase(found, rules.now);
    if (stopped) throw refused(stopped);
    const refusal = (
      await this.queue(
        [found],
        rules,
        () => ({ contactId: found.contacts[0]!.id, template: 'INSTALLMENT' }),
        (item) => this.ofPlanCase(item, rules.now),
      )
    ).get(found.id);
    if (refusal) throw refused(refusal);
  }

  /**
   * A registered letter with acknowledgement of receipt, by MySendingBox (question 210), to the postal address of the case:
   * the validated text of Paramètres › Modèles, without the access code. It may be the first contact, and may go to an
   * individual; the firm and the second letters quote the first one. The monthly cap of letters holds, without any
   * override; no hours. One letter at a time per case. The worker writes the PDF, keeps it in the case, then posts it.
   * A plain letter (`LETTER`, « Courrier simple » of Rédaction) follows the same rules, and never is a first letter:
   * its friendly reminder waits for the registered one. `spaced`: a reminder of Rédaction, held for a week after the last
   * sending of the case, by e-mail or by post (29/12/2026).
   */
  private async remindByLetter(
    found: Found,
    template: LetterOf,
    channel: 'REGISTERED_LETTER' | 'LETTER',
    delay = 8,
    document?: string,
    spaced = false,
  ): Promise<void> {
    const { tx } = this.database;
    // A settled case is closed at once: its certificate still leaves for it, whatever stopped the reminders (question 210).
    const clearance = template === 'CLEARANCE';
    if (found.anonymizedAt || (found.closedOn && !clearance)) throw refused('CASE_CLOSED');
    const now = this.clock.now();
    // A promise of payment holds every letter until its day, but the proposal of a plan, which answers the debtor (question 218).
    const promised = template === 'PAYMENT_PLAN' ? null : promisedUntil(found.calls, dayOf(now));
    const suspended = clearance ? null : suspensionOf(found.status, found._count.plans, promised, found.insolvent);
    if (suspended) throw refused(suspended);
    // A plain letter never is the first one: its friendly reminder would be a reminder before it (question 83).
    const quotes = QUOTES_FIRST_LETTER.has(template) || (channel === 'LETTER' && template === 'FRIENDLY');
    if (quotes && (!found.firstLetterReference || !found.firstLetterOn)) throw refused('NO_FIRST_LETTER');
    if (!streetLinesOf(found.debtorAddress) || !found.debtorPostalCode || !found.debtorCity?.trim()) throw refused('NO_ADDRESS');
    // The last letter came back for want of a right address: none leaves until a colleague confirms or changes it (lot 7).
    if (found.addressCheckSince) throw refused('ADDRESS_TO_CHECK');
    // The proposal of a plan goes with the plan that waits for its debtor, and no other.
    if (template === 'PAYMENT_PLAN' && !(await tx.paymentPlan.count({ where: { caseId: found.id, status: 'WAITING_DEBTOR' } })))
      throw refused('NO_PLAN_PROPOSED');
    const settings = await SettingValues.read(tx);
    const firm = (field: string) => settings.text('firm', 'cabinet', field);
    // The letter names the firm and leaves from its address: nothing between brackets, and an address the post reads.
    if (firmIncomplete(emailConfigOf(settings, this.config)) || !postalOf(firm('address'))) throw refused('FIRM_INCOMPLETE');
    if (this.config.NODE_ENV === 'production') {
      const [service] = await tx.$queryRaw<{ ready: boolean }[]>`SELECT app.service_ready('MYSENDINGBOX_API_KEY') AS ready`;
      if (service?.ready !== true) throw refused('SERVICE_NOT_READY');
    }
    const [from, to] = capPeriod('LETTER', dayOf(now));
    // Under the lock of the debtor until the end of the request, as the e-mails.
    const [row] = await tx.$queryRaw<{ count: number }[]>`SELECT app.sent_contacts(${found.id}::uuid, 'LETTER', ${from}::date, ${to}::date) AS count`;
    const lines = await tx.sending.findMany({
      where: { caseId: found.id },
      select: { channel: true, template: true, level: true, status: true, sentAt: true, confirmedAt: true, createdAt: true },
    });
    if (pending(lines, now, 'LETTER')) throw refused('REMINDER_PENDING');
    if (spaced && heldUntil(lines, dayOf(now))) throw refused('TOO_SOON');
    if ((row?.count ?? 0) >= capOf('LETTER', (field) => settings.text('firm', 'relances', field)).cap) throw refused('CONTACT_CAP');
    const line = await tx.sending.create({
      data: { caseId: found.id, creditorId: found.creditorId, channel, template, level: null, contactId: null, ...(document ? { documentId: document } : {}) },
      select: { id: true },
    });
    await this.outbox.add({
      queue: 'reminders',
      name: 'case-letter',
      payload: { sending: line.id, case: found.id, delay, ...(document ? { document } : {}) },
      dedupeKey: `sending:${line.id}`,
    });
  }

  /**
   * « Envoyer » of a document (Documents): the PDF of a case, posted as it is, as a plain letter to the postal address of the
   * case, with the rules of a plain letter of Rédaction (cap of letters, one at a time, no dispute, plan nor
   * promise). The document itself is checked by the caller; the worker reads it again before anything leaves.
   */
  async document(caseId: string, documentId: string): Promise<void> {
    const { tx } = this.database;
    const found = await this.caseOf(caseId);
    if (!found) throw notFound();
    if (!(await mayActOn(caseId)(tx))) throw forbidden();
    return this.remindByLetter(found, 'DOCUMENT', 'LETTER', LETTER_DELAY_UNUSED, documentId);
  }

  /** A letter of Rédaction, for one case: the rules of the registered letter of the case card (question 210). */
  async letter(caseId: string, template: LetterOf, channel: 'REGISTERED_LETTER' | 'LETTER', delay: number): Promise<void> {
    const { tx } = this.database;
    const found = await this.caseOf(caseId);
    if (!found) throw notFound();
    if (!(await mayActOn(caseId)(tx))) throw forbidden();
    // The certificate and the proposal of a plan answer the debtor: no gap holds them.
    return this.remindByLetter(found, template, channel, delay, undefined, QUOTES_FIRST_LETTER.has(template) || template === 'FRIENDLY');
  }

  /**
   * « E-mail avec PDF joint » of Rédaction: the validated e-mail of the same level (reminder-1 to reminder-3), to
   * the main address of the case, with the letter of Paramètres › Modèles joined as a PDF and kept in the case. The rules of
   * an e-mail reminder (first letter sent, no individual, cap without override, hours); the letter needs a postal address,
   * as it names the debtor at it.
   */
  async emailWithLetter(caseId: string, template: Reminder['template'], delay: number): Promise<void> {
    const { tx } = this.database;
    const found = await this.caseOf(caseId);
    if (!found) throw notFound();
    if (!(await mayActOn(caseId)(tx))) throw forbidden();
    const rules = await this.rules();
    const stopped = this.ofCase(found, rules.now);
    if (stopped) throw refused(stopped);
    if (!streetLinesOf(found.debtorAddress) || !found.debtorPostalCode || !found.debtorCity?.trim()) throw refused('NO_ADDRESS');
    // Held for a week after the last sending of the case, by e-mail or by post (29/12/2026).
    const choose = (_: Found, lines: readonly Line[]): Chosen =>
      heldUntil(lines, dayOf(rules.now)) ? 'TOO_SOON' : { contactId: found.contacts[0]!.id, template };
    const refusal = (await this.queue([found], rules, choose, undefined, { delay })).get(found.id);
    if (refusal) throw refused(refusal);
  }

  /**
   * « E-mail avec lien vers l’espace paiement » of Rédaction, for the proposal of a plan (question 210): the validated
   * e-mail « Nouveau message » to the main address of the case, whose button opens the debtor space, where the plan that
   * waits for its debtor is read and accepted. Nothing of the plan in the e-mail, no access code, no personal link. The
   * rules of an e-mail reminder (first letter sent, no individual, cap without override, hours, one at a time), but a
   * promise of payment, which does not hold what answers the debtor (question 218).
   */
  async proposePlan(caseId: string): Promise<void> {
    const refusal = await this.noticeOfPlan(caseId);
    if (refusal) throw refused(refusal);
  }

  /**
   * The same notice, sent by itself once a plan is proposed (26/12/2026): it never stops the plan. The reason it does not
   * leave is returned, null when it is queued.
   */
  async noticeOfPlan(caseId: string): Promise<SendingRefusal | null> {
    const { tx } = this.database;
    const found = await this.caseOf(caseId);
    if (!found) throw notFound();
    if (!(await mayActOn(caseId)(tx))) throw forbidden();
    const rules = await this.rules();
    const stops = (item: Found) => this.ofCase(item, rules.now, 'PAYMENT_PLAN');
    const stopped = stops(found);
    if (stopped) return stopped;
    if (!(await tx.paymentPlan.count({ where: { caseId, status: 'WAITING_DEBTOR' } }))) return 'NO_PLAN_PROPOSED';
    return (await this.queue([found], rules, () => ({ contactId: found.contacts[0]!.id, template: 'PAYMENT_PLAN' }), stops)).get(found.id) ?? null;
  }

  /**
   * The clearance certificate of a settled case by e-mail (Rédaction, « E-mail avec PDF joint », question 210):
   * the validated e-mail « Votre dossier est soldé » to the main address of the case, the certificate joined as a PDF and
   * kept in the case. A closed case, an individual, a dispute or no first letter do not stop it; the cap of e-mails, the
   * hours and one sending at a time do. Whether the case is settled is asked by the caller.
   */
  async emailClearance(caseId: string): Promise<void> {
    const { tx } = this.database;
    const found = await this.caseOf(caseId);
    if (!found) throw notFound();
    if (!(await mayActOn(caseId)(tx))) throw forbidden();
    if (found.anonymizedAt) throw refused('CASE_CLOSED');
    // The certificate names the debtor at its address, as the letter does.
    if (!streetLinesOf(found.debtorAddress) || !found.debtorPostalCode || !found.debtorCity?.trim()) throw refused('NO_ADDRESS');
    const rules = await this.rules();
    const refusal = (
      await this.queue(
        [found],
        rules,
        () => ({ contactId: found.contacts[0]!.id, template: 'CLEARANCE' }),
        (item) => (item.contacts.length === 0 ? 'NO_EMAIL' : null),
      )
    ).get(found.id);
    if (refusal) throw refused(refusal);
  }

  /** What the case forbids for the reminder of an installment: its plan runs, and it may go to an individual. */
  private ofPlanCase(found: Found, now: Date): SendingRefusal | null {
    if (found.closedOn || found.anonymizedAt) return 'CASE_CLOSED';
    // Its own plan suspends nothing; a collective procedure, a dispute, a litigation or a promise of payment until its day
    // do (question 218).
    const suspended = suspensionOf(found.status, 0, promisedUntil(found.calls, dayOf(now)), found.insolvent);
    if (suspended) return suspended;
    if (!found.firstLetterReference || !found.firstLetterOn) return 'NO_FIRST_LETTER';
    return found.contacts.length === 0 ? 'NO_EMAIL' : null;
  }

  /** The cases with what the rules read of them, and whether a collective procedure of their debtor suspends them. */
  private async found(ids: readonly string[]): Promise<Found[]> {
    const { tx } = this.database;
    const rows = await tx.case.findMany({ where: { id: { in: [...ids] } }, select: CASE });
    const insolvent = await insolventCases(
      tx,
      rows.map((row) => row.id),
    );
    // All that is left to pay is disputed, invoice by invoice (21/12/2026): held as a case in dispute.
    const disputed = await tx.$queryRaw<{ id: string }[]>`
      SELECT i.case_id AS id FROM case_invoices i
      WHERE i.case_id = ANY (${rows.map((row) => row.id)}::uuid[]) AND i.principal_paid_cents < i.principal_cents
      GROUP BY i.case_id HAVING bool_and(i.state = 'DISPUTED')`;
    const held = new Set(disputed.map((row) => row.id));
    return rows.map((row) => ({ ...row, status: held.has(row.id) ? ('DISPUTE' as const) : row.status, insolvent: insolvent.has(row.id) }));
  }

  /** The cases of a grouped action: all read (404) and acted on (403) by the caller, or nothing is done. */
  private async all(ids: readonly string[]): Promise<Found[]> {
    const { tx } = this.database;
    const found = await this.found(ids);
    if (found.length !== ids.length) throw notFound();
    // One question for the whole batch.
    const [rights] = await tx.$queryRaw<{ every: boolean | null }[]>`
      SELECT bool_and(app.can_act_on_case(officer_id)) AS every FROM cases WHERE id = ANY(${found.map((item) => item.id)}::uuid[])`;
    if (rights?.every !== true) throw forbidden();
    return Promise.all(found.map((item) => this.respecting(item)));
  }

  /**
   * The case, null when it is not shown, its plans counted as they suspend the reminders (`respecting`), and its debtor's
   * collective procedure (watch of the BODACC).
   */
  private async caseOf(caseId: string): Promise<Found | null> {
    const [found] = await this.found([caseId]);
    return found ? this.respecting(found) : null;
  }

  /** In `_count.plans`, only the plans that suspend the reminders: respected, not in default (question 303). */
  private async respecting(found: Found): Promise<Found> {
    return { ...found, _count: { plans: await respectedOf(this.database.tx, found.id, found._count.plans, dayOf(this.clock.now())) } };
  }

  /**
   * Before the confirmation of a grouped reminder: what each case would receive now, or why nothing. The same rules as the
   * sending, but the cap of the debtor, which is only counted when a line is written.
   */
  async preview(ids: readonly string[]): Promise<ReminderPreview> {
    const { tx } = this.database;
    const wanted = [...new Set(ids)];
    const found = new Map((await this.all(wanted)).map((item) => [item.id, item]));
    const rules = await this.rules();
    const lines = new Map<string, Line[]>();
    for (const line of await tx.sending.findMany({
      where: { caseId: { in: wanted } },
      select: { caseId: true, channel: true, template: true, level: true, status: true, sentAt: true, confirmedAt: true, createdAt: true },
    }))
      lines.set(line.caseId, [...(lines.get(line.caseId) ?? []), line]);
    return {
      items: wanted.map((id) => {
        const item = found.get(id)!;
        const chosen = this.ofCase(item, rules.now) ?? this.ofFirm(rules) ?? this.chosenInBatch(item, lines.get(id) ?? [], rules.now);
        return typeof chosen === 'string' ? { id, template: null, reason: chosen } : { id, template: chosen.template as BatchTemplate, reason: null };
      }),
    };
  }

  /**
   * The e-mail reminder that was confirmed for each case, to its main address (question 220). The cases are all read and
   * acted on by the caller, or nothing is done (404, 403): as the other grouped actions. Then each one is judged by the rules
   * of a single reminder: what they refuse is left out with its reason, the rest is queued. Under the lock of the debtor:
   * the cap holds across the batch, and the level is read again; another one than the one confirmed never leaves.
   */
  async remindMany(items: readonly Wanted[]): Promise<SendingOutcome> {
    const expected = new Map<string, BatchTemplate>();
    for (const item of items) if (!expected.has(item.id)) expected.set(item.id, item.template);
    const wanted = [...expected.keys()];
    const found = await this.all(wanted);
    const rules = await this.rules();
    const refusals = await this.queue(found, rules, (item, lines) => {
      const chosen = this.chosenInBatch(item, lines, rules.now);
      return typeof chosen !== 'string' && chosen.template !== expected.get(item.id) ? 'LEVEL_CHANGED' : chosen;
    });
    const queued = wanted.length - refusals.size;
    // Who, how many, when and on whose behalf: neither a case nor a debtor.
    if (queued > 0) await this.audit.log({ action: 'REMINDERS_GROUPED', params: { count: queued } });
    return {
      queued,
      skipped: wanted.flatMap((id) => {
        const reason = refusals.get(id);
        return reason ? [{ id, reason }] : [];
      }),
    };
  }

  private chosenInBatch(found: Found, lines: readonly Line[], now: Date): Chosen {
    if (pending(lines, now)) return 'REMINDER_PENDING';
    const template = nextInBatch(found, lines, now);
    return template === 'FRIENDLY' || template === 'FIRM' ? { contactId: found.contacts[0]!.id, template } : template;
  }

  private async rules(): Promise<Rules> {
    const { tx } = this.database;
    const now = this.clock.now();
    const settings = await SettingValues.read(tx);
    const relances = (field: string) => settings.text('firm', 'relances', field);
    const today = dayOf(now);
    // In production nothing is simulated: without the key of the service, the reminder would wait, then expire.
    let serviceReady = true;
    if (this.config.NODE_ENV === 'production') {
      const [service] = await tx.$queryRaw<{ ready: boolean }[]>`SELECT app.service_ready('RESEND_API_KEY') AS ready`;
      serviceReady = service?.ready === true;
    }
    return {
      now,
      // What the firm has not typed yet would leave between brackets.
      firmIncomplete: Boolean(firmIncomplete(emailConfigOf(settings, this.config))),
      serviceReady,
      outsideHours: contactHours(relances).outsideHours('EMAIL', today, timeOf(now)) !== null,
      period: capPeriod('EMAIL', today),
      cap: capOf('EMAIL', relances).cap,
    };
  }

  /** What the case itself forbids, in the order of the rules, at `now`, for an e-mail of `template` (a reminder by default). */
  private ofCase(found: Found, now: Date, template?: Template): SendingRefusal | null {
    if (found.closedOn || found.anonymizedAt) return 'CASE_CLOSED';
    // Nothing leaves during a collective procedure of the debtor, a dispute or a litigation, while a plan is respected, nor
    // until the day of a promise of payment; the proposal of a plan answers the debtor: a promise does not hold it (question 218).
    const promised = template === 'PAYMENT_PLAN' ? null : promisedUntil(found.calls, dayOf(now));
    const suspended = suspensionOf(found.status, found._count.plans, promised, found.insolvent);
    if (suspended) return suspended;
    // The reminders of the kit name a company by its SIREN: never an individual.
    if (found.debtor.kind === 'INDIVIDUAL' || !found.debtor.siren) return 'INDIVIDUAL';
    // The first contact is a postal letter: nothing else before it has left (question 83).
    if (!found.firstLetterReference || !found.firstLetterOn) return 'NO_FIRST_LETTER';
    return found.contacts.length === 0 ? 'NO_EMAIL' : null;
  }

  /** What stops every reminder at this moment: the same for all the cases of a request. */
  private ofFirm(rules: Rules): SendingRefusal | null {
    if (rules.firmIncomplete) return 'FIRM_INCOMPLETE';
    if (!rules.serviceReady) return 'SERVICE_NOT_READY';
    return rules.outsideHours ? 'OUTSIDE_HOURS' : null;
  }

  /**
   * The rules of the firm for cases one acts on; a line and its task for each one that none refuses, the reason for the
   * others. Whoever counts the contacts holds the debtor until the end of the request: what was already asked for a case is
   * read under that lock, so that two requests at the same moment never both see « nothing asked yet ». The debtors are
   * taken in the same order by everyone, so that two batches never wait for each other. The lines are written together:
   * the right to write on a case is asked once, not once per line.
   */
  private async queue(
    cases: readonly Found[],
    rules: Rules,
    choose: (found: Found, lines: readonly Line[]) => Chosen,
    stops: (found: Found) => SendingRefusal | null = (found) => this.ofCase(found, rules.now),
    /** What the task carries besides its line: the delay of a joined letter (Rédaction). */
    extra: { delay?: number } = {},
  ): Promise<Map<string, SendingRefusal>> {
    const { tx } = this.database;
    const refusals = new Map<string, SendingRefusal>();
    const [from, to] = rules.period;
    const sent = new Map<string, number>();
    const open: Found[] = [];
    for (const found of cases.toSorted((a, b) => a.debtorId.localeCompare(b.debtorId) || a.id.localeCompare(b.id))) {
      const stopped = stops(found) ?? this.ofFirm(rules);
      if (stopped) {
        refusals.set(found.id, stopped);
        continue;
      }
      const [row] = await tx.$queryRaw<{ count: number }[]>`SELECT app.sent_contacts(${found.id}::uuid, 'EMAIL', ${from}::date, ${to}::date) AS count`;
      // What this request adds for the debtor is counted below: the count of the database is the same for all its cases.
      sent.set(found.debtorId, Math.max(sent.get(found.debtorId) ?? 0, row?.count ?? 0));
      open.push(found);
    }
    if (open.length === 0) return refusals;
    const lines = new Map<string, Line[]>();
    for (const line of await tx.sending.findMany({
      where: { caseId: { in: open.map((found) => found.id) } },
      select: { caseId: true, channel: true, template: true, level: true, status: true, sentAt: true, confirmedAt: true, createdAt: true },
    }))
      lines.set(line.caseId, [...(lines.get(line.caseId) ?? []), line]);
    const data: {
      caseId: string;
      creditorId: string;
      channel: 'EMAIL';
      template: Template;
      level: number | null;
      contactId: string;
      capOverrideReason: string | null;
    }[] = [];
    for (const found of open) {
      const asked = lines.get(found.id) ?? [];
      // One at a time per case: a second click, a second tab or a colleague adds nothing while a reminder is on its way.
      const chosen = pending(asked, rules.now) ? 'REMINDER_PENDING' : choose(found, asked);
      const count = sent.get(found.debtorId) ?? 0;
      const over = count >= rules.cap;
      const refusal = typeof chosen === 'string' ? chosen : over && chosen.override === undefined ? 'CONTACT_CAP' : null;
      if (refusal ?? typeof chosen === 'string') {
        refusals.set(found.id, refusal!);
        continue;
      }
      sent.set(found.debtorId, count + 1);
      const { contactId, template, override } = chosen as Exclude<Chosen, string>;
      data.push({
        caseId: found.id,
        creditorId: found.creditorId,
        channel: 'EMAIL',
        template,
        level: template === 'INSTALLMENT' || template === 'PAYMENT_PLAN' || template === 'CLEARANCE' ? null : REMINDER_LEVELS[template],
        contactId,
        // Below the cap, nothing is overridden: no reason is kept.
        capOverrideReason: over && override !== undefined ? override : null,
      });
    }
    if (data.length === 0) return refusals;
    const written = await tx.sending.createManyAndReturn({ data, select: { id: true, caseId: true, level: true, capOverrideReason: true } });
    for (const line of written.filter((item) => item.capOverrideReason !== null)) {
      // Who, when and which sending: never the reason, which stays on the line.
      await this.audit.log({ action: 'CONTACT_CAP_OVERRIDDEN', entity: { type: 'sending', id: line.id } });
      await tx.$executeRaw`SELECT app.add_case_event(${line.caseId}::uuid, 'CAP_OVERRIDDEN', 'Dérogation au plafond de contacts', ${`E-mail · niveau ${line.level ?? 1}`}, 'warning'::event_tone, false)`;
    }
    // The history says « Relance envoyée » when the worker has sent it, not before (question 219).
    for (const { id, caseId } of written)
      await this.outbox.add({ queue: 'reminders', name: 'case-reminder', payload: { sending: id, case: caseId, ...extra }, dedupeKey: `sending:${id}` });
    return refusals;
  }
}
