import {
  composeQuery,
  LETTER_TEMPLATES,
  needsFirstLetter,
  REMINDER_BATCH_MAX,
  letterPreview,
  type ComposeChannel,
  type ComposeData,
  type LetterPreview,
  type LetterRecipients,
  type SendingOutcome,
  type SendingRefusal,
  REMINDER_LEVELS,
  reminderEmail,
  type ReminderEmail,
} from '@legarec/contracts';
import type { REQUEST_BODIES } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { streetLinesOf } from '../../letters/postal';
import { Clock } from '../../platform/clock';
import { Database } from '../../platform/database/database';
import { sql } from '../../platform/database/sql';
import { ApiError, conflict, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { Audit } from '../../platform/audit/audit';
import { CONFIG, type Config } from '../../platform/config/config';
import { TryLater } from '../../platform/queue/errors';
import { mayActOn, type Run } from '../../platform/queue/jobs';
import { CasesService, normalized } from '../cases/cases.service';
import { TemplateEngine } from '../templates/engine';
import { Outbox } from '../../platform/queue/outbox';
import { balanceOf, claimableOf, Ledgers, owedOf } from '../payments/ledger';
import { respectedOf } from '../payments/plans';
import { SettingValues } from '../settings/values';
import { isInsolvent } from '../insolvency/insolvency';
import { emailConfigOf, firmIncomplete } from '../../emails/config';
import { Storage } from '../../platform/storage/storage';
import { EmailRenderer } from '../../emails/renderer';
import { PublishedEmails } from '../templates/email-versions';
import { reminderFactsOf } from './sendings.jobs';
import { heldUntil, LAST_PROMISE, lastSendingOf, promisedUntil, suspensionOf } from './contact-rules';
import { LETTER_DELAYS, letterWriter } from './letters.jobs';
import { SendingsService } from './sendings.service';

type Compose = z.infer<(typeof REQUEST_BODIES)['staff']['POST /documents/compose']>;
type Query = z.infer<typeof composeQuery>;
type Preview = z.infer<(typeof REQUEST_BODIES)['staff']['POST /documents/compose/preview']>;
type EmailAsked = z.infer<(typeof REQUEST_BODIES)['staff']['POST /documents/compose/email']>;
type Recipients = z.infer<(typeof REQUEST_BODIES)['staff']['POST /documents/compose/recipients']>;
/** What is written from a template of Paramètres › Modèles and may leave by the post. */
type Written = 'FRIENDLY' | 'FIRM' | 'FORMAL_NOTICE' | 'PAYMENT_PLAN';
type Draft = z.infer<(typeof REQUEST_BODIES)['staff']['POST /documents/compose/draft']>;
/** Days late of the oldest invoice still due, for each choice of the screen. */
const BATCH_AGES: Record<Query['age'], [number, number]> = { '0-30': [1, 30], '31-60': [31, 60], '60+': [61, Number.MAX_SAFE_INTEGER] };
/** The filters a batch was confirmed with, as the screen sends them; null if they are not those it offers. */
const composeFilters = (filters: Compose['filters']): Query | null => {
  const read = composeQuery.strict().safeParse(filters);
  return read.success && filters && read.data.creditor === filters.creditor && read.data.age === filters.age ? read.data : null;
};
/** One case of a grouped selection. */
interface Selected {
  id: string;
  firstLetter: boolean;
  invoices: number;
  amount: number;
}
/** Cases offered by « Rédaction »: the most recent the caller acts on. */
const RECIPIENTS_MAX = 50;
/** Found by a search: the screen shows a few, and asks for more precise words. */
const RECIPIENTS_FOUND = 20;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
/** The mode of sending printed on the letter, as the worker writes it. */
const MODES: Record<ComposeChannel, string> = {
  REGISTERED_LETTER: 'Lettre recommandée avec accusé de réception',
  LETTER: 'Lettre simple',
  EMAIL_PDF: 'Par e-mail',
  EMAIL_SIGNATURE: 'Par e-mail',
  DOWNLOAD: 'Courrier',
};
/** Closed cases stay offered for so many days: the certificate of a settled case is written after it closed. */
const CLOSED_DAYS = 90;
/** What leaves from here for now: the three reminders of Paramètres › Modèles (question 210). */
const TEMPLATES: ReadonlySet<string> = new Set(['FRIENDLY', 'FIRM', 'FORMAL_NOTICE', 'CLEARANCE', 'PAYMENT_PLAN']);
/** Stands for the access code in a preview: its four letters, then dots in what is shown. */
const MASKED_CODE = 'QZXW';
const MASKED_CODES = /\bQZXW\b/gu;
const QUOTES_FIRST_LETTER: ReadonlySet<string> = new Set(['FIRM', 'FORMAL_NOTICE']);

/**
 * « Rédaction » (Documents). One case at a time: a registered or a plain letter by MySendingBox, with the rules of
 * the registered letter of the case card; the validated e-mail of the same level with the letter joined, with the rules of
 * an e-mail reminder; or the PDF alone, kept in the case. The proposal of a plan leaves by e-mail with the link of the debtor space; the clearance certificate is kept in the case only; any other channel is not open yet: 409 `NOT_AVAILABLE`.
 */
@Injectable()
export class ComposeService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Ledgers) private readonly ledgers: Ledgers,
    @Inject(SendingsService) private readonly sendings: SendingsService,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(CasesService) private readonly casesOf: CasesService,
    @Inject(TemplateEngine) private readonly engine: TemplateEngine,
    @Inject(Storage) private readonly storage: Storage,
    @Inject(EmailRenderer) private readonly emails: EmailRenderer,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  private readonly published = new PublishedEmails();

  async data(query: Query = { creditor: 'all', age: '31-60' }): Promise<ComposeData> {
    const { tx } = this.database;
    const settings = await SettingValues.read(tx);
    const firm = (field: string) => settings.text('firm', 'cabinet', field);
    const ids = await tx.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM cases c
      WHERE (c.closed_on IS NULL OR c.closed_on >= current_date - ${CLOSED_DAYS}::int) AND c.anonymized_at IS NULL AND app.can_act_on_case(c.officer_id)
      ORDER BY c.created_at DESC, c.id LIMIT ${RECIPIENTS_MAX}`;
    return {
      firm: { name: firm('name'), address: firm('address'), phone: firm('phone'), siren: firm('siren') },
      recipients: await this.offeredTo(ids.map((row) => row.id)),
      postage: await this.postage(),
      batch: (await this.sendsBatches()) ? await this.batch(query) : null,
    };
  }

  /** The prices the worker read from MySendingBox, each with its day. */
  private async postage(): Promise<ComposeData['postage']> {
    const rows = await this.database.tx.letterPrice.findMany({ select: { channel: true, priceCents: true, readAt: true } });
    const of = (channel: string) => {
      const row = rows.find((item) => item.channel === channel);
      return row ? { price: row.priceCents, on: dayOf(row.readAt) } : null;
    };
    return { LETTER: of('LETTER'), REGISTERED_LETTER: of('REGISTERED_LETTER') };
  }

  /** The debtors the words find, by the search of the cases, among those one acts on; or the one of a case (26/12/2026). */
  async recipients(asked: Recipients): Promise<LetterRecipients> {
    const open = sql`AND (c.closed_on IS NULL OR c.closed_on >= current_date - ${CLOSED_DAYS}::int) AND c.anonymized_at IS NULL AND app.can_act_on_case(c.officer_id)`;
    if ('query' in asked) {
      const found = await this.casesOf.named(asked.query, RECIPIENTS_FOUND, open);
      return { items: await this.offeredTo(found.map((item) => item.id)) };
    }
    const [one] = UUID.test(asked.caseId)
      ? await this.database.tx.$queryRaw<{ id: string }[]>`SELECT c.id FROM cases c WHERE c.id = ${asked.caseId}::uuid ${open}`
      : [];
    return { items: one ? await this.offeredTo([one.id]) : [] };
  }

  /**
   * The letter as the worker would write it now for this case, with the rights of who asks: same template, same figures, same
   * rules. The access code is never in it. Nothing is kept, and the case is not marked as contacted.
   */
  async preview({ template, caseId, channel, delay, highlight }: Preview): Promise<LetterPreview> {
    if (!TEMPLATES.has(template)) throw conflict('NOT_AVAILABLE');
    if (!LETTER_DELAYS.includes(delay)) throw invalid({ field: 'delay' });
    await this.offered(template);
    const { tx } = this.database;
    if (!UUID.test(caseId) || !(await tx.case.count({ where: { id: caseId } }))) throw notFound();
    if (!(await mayActOn(caseId)(tx))) throw forbidden();
    const run: Run = (work) => work(tx);
    const write = letterWriter({ database: this.database, engine: this.engine, portal: this.config.DEBTOR_PORTAL_URL, storage: this.storage });
    try {
      const written = await write(run, run, caseId, template, MODES[channel], dayOf(this.clock.now()), delay, undefined, { highlight });
      return written.refusal === undefined
        ? { html: written.html, refusal: null, amount: written.total }
        : { html: null, refusal: letterPreview.shape.refusal.catch('NOT_AVAILABLE').parse(written.refusal), amount: null };
    } catch (error) {
      if (error instanceof TryLater && error.code === 'FIRM_INCOMPLETE') return { html: null, refusal: 'FIRM_INCOMPLETE', amount: null };
      throw error;
    }
  }

  /**
   * The e-mail of a reminder as the worker would write it now for this case, with the rights of who asks: same template (or the
   * version the firm published), same figures, same rules of the case. The access code stays in the vault: where the message
   * would carry it, dots. Nothing is kept nor sent.
   */
  async email({ template, caseId, recipient }: EmailAsked): Promise<ReminderEmail> {
    const { tx } = this.database;
    const refused = (refusal: string): ReminderEmail => ({
      subject: null,
      html: null,
      text: null,
      refusal: reminderEmail.shape.refusal.catch('NOT_AVAILABLE').parse(refusal),
    });
    if (!UUID.test(caseId) || !(await tx.case.count({ where: { id: caseId } }))) throw notFound();
    if (!(await mayActOn(caseId)(tx))) throw forbidden();
    // As the sending: nothing by e-mail before the first letter (question 83).
    if (!(await tx.case.count({ where: { id: caseId, firstLetterReference: { not: null }, firstLetterOn: { not: null } } }))) return refused('NO_FIRST_LETTER');
    const contacts = await tx.caseContact.findMany({
      where: { caseId, kind: 'EMAIL', status: { not: 'INVALID' } },
      select: { id: true, valueNormalized: true },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    });
    const contact = recipient === undefined ? contacts[0] : contacts.find((item) => item.valueNormalized === normalized('EMAIL', recipient));
    if (!contact) return refused(contacts.length === 0 ? 'NO_EMAIL' : 'UNKNOWN_RECIPIENT');
    const level = REMINDER_LEVELS[template];
    const facts = await reminderFactsOf(this.ledgers, () => Promise.resolve(MASKED_CODE), tx, caseId, contact.id, level, dayOf(this.clock.now()));
    if (facts.refusal !== undefined) return refused(facts.refusal);
    const firm = emailConfigOf(await SettingValues.read(tx), this.config);
    if (firmIncomplete(firm)) return refused('FIRM_INCOMPLETE');
    try {
      const { subject, html, text } = await this.emails.using(await this.published.read(tx)).renderAutomatic(`reminder-${level}`, facts.data, firm);
      const masked = (body: string) => body.replace(MASKED_CODES, '••••');
      return { subject, html: masked(html), text: masked(text), refusal: null };
    } catch {
      // What the template refuses may quote the debtor: only a code is told, as the worker does.
      return refused('UNREADABLE_MESSAGE');
    }
  }

  /** What a letter quotes of each of these cases, the most recent first. */
  private async offeredTo(ids: string[]): Promise<ComposeData['recipients']> {
    const { tx } = this.database;
    const found = await tx.case.findMany({
      where: { id: { in: ids } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: {
        id: true,
        reference: true,
        contactName: true,
        debtorAddress: true,
        debtorPostalCode: true,
        debtorCity: true,
        debtorSiret: true,
        firstLetterReference: true,
        firstLetterOn: true,
        creditor: { select: { name: true } },
        debtor: { select: { name: true, kind: true, anonymizedAt: true } },
        sendings: { select: { channel: true, template: true, status: true, sentAt: true, confirmedAt: true, createdAt: true } },
      },
    });
    const today = dayOf(this.clock.now());
    const recipients: ComposeData['recipients'] = [];
    // Every ledger at once: fifty cases are two queries, not a hundred.
    const ledgers = await this.ledgers.readMany(
      found.map((item) => item.id),
      today,
    );
    for (const item of found) {
      const whole = ledgers.get(item.id);
      if (!whole) continue;
      // What a letter claims, without the invoices disputed; settled only when nothing at all is owed.
      const ledger = claimableOf(whole);
      const owed = owedOf(ledger);
      const street = streetLinesOf(item.debtorAddress) ?? [];
      const city = [item.debtorPostalCode, item.debtorCity].filter(Boolean).join(' ');
      const sent = item.sendings
        .filter((line) => line.status === 'SENT')
        .flatMap((line) => line.sentAt ?? [])
        .sort((a, b) => b.getTime() - a.getTime())[0];
      const last = lastSendingOf(item.sendings);
      recipients.push({
        caseId: item.id,
        name: item.debtor.name,
        contact: item.contactName ?? '',
        address: [...street, ...(city ? [city] : [])],
        creditor: item.creditor.name,
        reference: item.reference,
        isIndividual: item.debtor.kind === 'INDIVIDUAL',
        settled: balanceOf(whole) === 0,
        lastReminder: sent ? dayOf(sent) : null,
        lastSending: last && { channel: last.channel, on: dayOf(last.at), freeOn: heldUntil(item.sendings, today) },
        firstLetter: item.firstLetterReference && item.firstLetterOn ? { reference: item.firstLetterReference, date: dayOf(item.firstLetterOn) } : null,
        interest: owed.interest,
        invoices: ledger.invoices
          .filter((invoice) => invoice.principalLeft > 0)
          .map((invoice) => ({ number: invoice.number, due: invoice.dueOn, amount: invoice.principalLeft })),
        // Read by the browser from the SIRET alone, as on the case (question 342).
        register:
          item.debtor.kind !== 'INDIVIDUAL' && item.debtorSiret && /^\d{14}$/u.test(item.debtorSiret) && !item.debtor.anonymizedAt
            ? { kind: item.debtor.kind, siret: item.debtorSiret }
            : null,
      });
    }
    return recipients;
  }

  /**
   * Who sends a grouped letter, as the screen offers it: the manager, and the Developer acting for the Director as the manager
   * does (question 410), while the delegation holds; on the cases each acts on.
   */
  private async sendsBatches(): Promise<boolean> {
    const [row] = await this.database.tx.$queryRaw<{ sends: boolean }[]>`
      SELECT coalesce(app.staff_role() = 'COLLECTION_MANAGER' OR app.reads_as_delegate(NULL), false) AS sends`;
    return row?.sends === true;
  }

  /** What the filters of a grouped sending select now, and the creditors one may choose among. */
  private async batch(query: Query): Promise<NonNullable<ComposeData['batch']>> {
    const { tx } = this.database;
    const creditors = await tx.$queryRaw<{ id: string; name: string }[]>`
      SELECT DISTINCT cr.id, cr.name FROM cases c JOIN creditors cr ON cr.id = c.creditor_id
      WHERE c.closed_on IS NULL AND c.anonymized_at IS NULL AND app.can_act_on_case(c.officer_id) ORDER BY cr.name, cr.id LIMIT 200`;
    const selected = await this.selection(query);
    return {
      creditors,
      debtors: selected.length,
      invoices: selected.reduce((sum, item) => sum + item.invoices, 0),
      amount: selected.reduce((sum, item) => sum + item.amount, 0),
      withoutFirstLetter: selected.filter((item) => !item.firstLetter).length,
    };
  }

  /**
   * The open cases the caller acts on, of the creditor chosen, whose oldest invoice still due is as late as chosen: one
   * letter for each (a debtor with two cases receives two). Read again when the batch is sent.
   */
  private async selection({ creditor, age }: Query): Promise<Selected[]> {
    const { tx } = this.database;
    const today = dayOf(this.clock.now());
    const [from, to] = BATCH_AGES[age];
    // In one query, whatever the size of the portfolio: the principal still due, invoice by invoice (the interest and the
    // indemnities are those of each letter, counted when it is written).
    const found = await tx.$queryRaw<{ id: string; first: boolean; invoices: number; amount: bigint }[]>`
      SELECT c.id, (c.first_letter_reference IS NOT NULL AND c.first_letter_on IS NOT NULL) AS first,
        count(*)::int AS invoices, sum(i.principal_cents - i.principal_paid_cents) AS amount
      FROM cases c JOIN case_invoices i ON i.case_id = c.id AND i.principal_cents > i.principal_paid_cents AND i.state <> 'DISPUTED'
      WHERE c.closed_on IS NULL AND c.anonymized_at IS NULL AND app.can_act_on_case(c.officer_id)
        AND (${creditor} = 'all' OR c.creditor_id::text = ${creditor})
      GROUP BY c.id
      HAVING ${today}::date - min(i.due_on) BETWEEN ${from}::int AND ${to}::bigint
      ORDER BY min(c.created_at), c.id`;
    return found.map((row) => ({ id: row.id, firstLetter: row.first, invoices: row.invoices, amount: Number(row.amount) }));
  }

  /**
   * A grouped sending (the manager, or the delegated Developer for the Director): the selection is read again, and refused if it no longer holds the number confirmed. Then
   * each case is judged by the rules of a single letter: what they refuse is left out with its reason, the rest is queued.
   * Neither the formal notice (a colleague decides it from the case, question 220) nor the certificate leave in a batch.
   */
  private async grouped(body: Compose, filters: Query): Promise<SendingOutcome> {
    if (!(await this.sendsBatches())) throw forbidden();
    if (body.template !== 'FRIENDLY' && body.template !== 'FIRM') throw conflict('NOT_AVAILABLE');
    const template = body.template;
    const all = await this.selection(filters);
    // Whoever has no first letter is left out, as the screen says: the firm reminder recalls it, and nothing leaves by
    // e-mail or plain letter before it (question 83).
    const selected = needsFirstLetter(template, body.channel) ? all.filter((item) => item.firstLetter) : all;
    if (selected.length === 0 || selected.length !== body.expected) throw conflict('SELECTION_CHANGED');
    if (selected.length > REMINDER_BATCH_MAX) throw invalid({ field: 'filters', max: REMINDER_BATCH_MAX });
    const skipped: SendingOutcome['skipped'] = [];
    for (const { id } of selected) {
      try {
        await this.one(id, template, body.channel, body.delay);
      } catch (error) {
        // A rule refuses it before anything is written for the case: left out with its reason.
        if (error instanceof ApiError && error.status === 409) skipped.push({ id, reason: error.code as SendingRefusal });
        else throw error;
      }
    }
    const queued = selected.length - skipped.length;
    // Who, how many, when and on whose behalf: neither a case nor a debtor.
    if (queued > 0) await this.audit.log({ action: 'LETTERS_GROUPED', params: { count: queued } });
    return { queued, skipped };
  }

  /** A template hidden in Paramètres › Modèles is offered neither to send nor to generate (05/12/2026; none removed, question 290). */
  private async offered(template: Compose['template']): Promise<void> {
    const code = LETTER_TEMPLATES[template as keyof typeof LETTER_TEMPLATES].slug;
    const { tx } = this.database;
    if (await tx.hiddenTemplate.count({ where: { code } })) throw conflict('TEMPLATE_HIDDEN');
  }

  async compose(body: Compose): Promise<SendingOutcome> {
    if (!TEMPLATES.has(body.template)) throw conflict('NOT_AVAILABLE');
    // The e-mail that tells of a plan prints nothing of its template: hidden, it does not stop it (24/12/2026).
    if (!(body.template === 'PAYMENT_PLAN' && body.channel === 'EMAIL_SIGNATURE')) await this.offered(body.template);
    if (!LETTER_DELAYS.includes(body.delay)) throw invalid({ field: 'delay' });
    if (!body.caseIds) {
      const filters = composeFilters(body.filters);
      if (!filters) throw invalid({ field: 'filters' });
      return this.grouped(body, filters);
    }
    // One case was confirmed: anything else is another selection.
    if (body.expected !== 1) throw conflict('SELECTION_CHANGED');
    const [caseId] = body.caseIds as [string];
    await this.one(caseId, body.template, body.channel, body.delay);
    return { queued: 1, skipped: [] };
  }

  /** One case, by the channel chosen. */
  private async one(caseId: string, wanted: Compose['template'], channel: Compose['channel'], delay: number): Promise<void> {
    const body = { template: wanted, channel, delay };
    // The certificate of a settled case is no reminder: kept in the case only, for now (Télécharger seulement).
    // The certificate of a settled case: kept in the case, posted as a plain letter, or joined to the validated e-mail
    // « Votre dossier est soldé » (question 210). Never registered: it proves nothing that needs a receipt.
    if (body.template === 'CLEARANCE') {
      if (body.channel === 'DOWNLOAD') return this.file(caseId, 'CLEARANCE', body.delay);
      if (body.channel !== 'LETTER' && body.channel !== 'EMAIL_PDF') throw conflict('NOT_AVAILABLE');
      await this.settled(caseId);
      return body.channel === 'LETTER' ? this.sendings.letter(caseId, 'CLEARANCE', 'LETTER', body.delay) : this.sendings.emailClearance(caseId);
    }
    const template = body.template as Written;
    if (body.channel === 'REGISTERED_LETTER' || body.channel === 'LETTER') return this.sendings.letter(caseId, template, body.channel, body.delay);
    // The e-mail carries the reminder of the same level: none says « proposition d'échéancier » (a text to validate).
    if (body.channel === 'EMAIL_PDF' && template !== 'PAYMENT_PLAN') return this.sendings.emailWithLetter(caseId, template, body.delay);
    // The proposal of a plan leaves by e-mail as a notice of the debtor space, where it is accepted (question 210).
    if (body.channel === 'EMAIL_SIGNATURE' && template === 'PAYMENT_PLAN') return this.sendings.proposePlan(caseId);
    if (body.channel !== 'DOWNLOAD') throw conflict('NOT_AVAILABLE');
    return this.file(caseId, template, body.delay);
  }

  /** Everything paid, principal, interest and indemnities, as the ledger reads them today; read (404) and acted on (403). */
  private async settled(caseId: string): Promise<void> {
    const { tx } = this.database;
    if (!(await tx.case.count({ where: { id: caseId } }))) throw notFound();
    if (!(await mayActOn(caseId)(tx))) throw forbidden();
    const ledger = await this.ledgers.read(caseId, dayOf(this.clock.now()));
    const owed = ledger && owedOf(ledger);
    if (!ledger || !owed || ledger.invoices.length === 0 || owed.principal + owed.interest + owed.fees > 0) throw conflict('NOT_SETTLED');
    // As the letter: an invoice written off was never paid, and one cancelled is not certified.
    if (ledger.invoices.some((invoice) => invoice.state === 'WRITTEN_OFF') || ledger.invoices.every((invoice) => invoice.state === 'CREDITED'))
      throw conflict('NOT_SETTLED');
  }

  /** « Télécharger seulement »: the PDF alone, written by the worker and kept in the case, sent to nobody. */
  private async file(caseId: string, template: Written | 'CLEARANCE', delay: number, draft = false): Promise<void> {
    const { tx } = this.database;
    const found = await tx.case.findFirst({
      where: { id: caseId },
      select: {
        id: true,
        closedOn: true,
        anonymizedAt: true,
        status: true,
        firstLetterReference: true,
        firstLetterOn: true,
        debtorAddress: true,
        debtorPostalCode: true,
        debtorCity: true,
        _count: { select: { plans: { where: { status: { in: ['ACTIVE', 'DEFAULT'] } } } } },
        calls: LAST_PROMISE,
      },
    });
    if (!found) throw notFound();
    if (!(await mayActOn(caseId)(tx))) throw forbidden();
    // A settled case is closed at once: only its certificate is still written for it.
    if (found.anonymizedAt || (found.closedOn && template !== 'CLEARANCE')) throw conflict('CASE_CLOSED');
    if (template === 'CLEARANCE') {
      await this.settled(caseId);
    } else {
      // The PDF of a reminder could be posted by hand: a collective procedure of the debtor holds it as the letter, and a
      // promise of payment until its day; not the proposal of a plan, which answers the debtor (question 218).
      const today = dayOf(this.clock.now());
      const promised = template === 'PAYMENT_PLAN' ? null : promisedUntil(found.calls, today);
      const suspended = suspensionOf(found.status, await respectedOf(tx, caseId, found._count.plans, today), promised, await isInsolvent(tx, caseId));
      if (suspended) throw conflict(suspended);
      if (QUOTES_FIRST_LETTER.has(template) && (!found.firstLetterReference || !found.firstLetterOn)) throw conflict('NO_FIRST_LETTER');
      if (template === 'PAYMENT_PLAN' && !(await tx.paymentPlan.count({ where: { caseId, status: 'WAITING_DEBTOR' } }))) throw conflict('NO_PLAN_PROPOSED');
    }
    if (!streetLinesOf(found.debtorAddress) || !found.debtorPostalCode || !found.debtorCity?.trim()) throw conflict('NO_ADDRESS');
    await this.outbox.add({ queue: 'reminders', name: draft ? 'case-letter-draft' : 'case-letter-file', payload: { case: caseId, template, delay } });
  }

  /**
   * « Enregistrer le brouillon »: the PDF of the template for the case, kept in it as a draft and sent to nobody, with the
   * checks of « Télécharger seulement » and the delay of 8 days (the screen sends neither delay nor text).
   */
  async draft(body: Draft): Promise<void> {
    if (!TEMPLATES.has(body.template)) throw conflict('NOT_AVAILABLE');
    await this.offered(body.template);
    return this.file(body.caseId, body.template as Written | 'CLEARANCE', LETTER_DELAYS[0]!, true);
  }
}
