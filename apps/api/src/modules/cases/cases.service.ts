import { directs, CASE_KEY, historyTopicOf, phoneE164 } from '@legarec/contracts';
import {
  CASE_NOTE_KIND,
  CASE_NOTE_TITLES,
  casesBlocks,
  type Block,
  formatPhone,
  hasDelegation,
  INVOICE_STATE_LABELS,
  invoiceStatesFor,
  isInvoiceClosed,
  isValidSiret,
  LEGAL_FORMS,
  SCENARIO_STEPS_MAX,
  sirenOfNumber,
  type CaseCheckResult,
  type CaseDetail,
  type CaseFilter,
  type CaseGap,
  type CaseInvoice,
  type CaseListItem,
  type NewCase,
} from '@legarec/contracts';
import type {
  addedInvoices,
  addressConfirmation,
  InvoiceState,
  caseChoices,
  caseList,
  caseSearchQuery,
  debtorCorrection,
  debtorDetails,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { handlesAsManager } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import type { Actor } from '../../platform/database/actor';
import { Database, type Transaction } from '../../platform/database/database';
import { takenIndex } from '../../platform/database/codes';
import { containing, joined, nothing, sql, startingWith, wordsOf, type Sql } from '../../platform/database/sql';
import { ApiError, conflict, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { dayOf, longDay, timeOf } from '../../platform/format';
import { callExchanges } from '../calls/recap';
import { conversationExchanges } from './conversation-exchanges';
import { noteDraftDecided } from './case-notes';
import { creditorAccountsOf, creditorContactOf, creditorRequestsOf } from './creditor-requests';
import { importedEmailExchanges, invalidEmailsOf, letterExchanges, noticeExchanges, proofsOf, reminderExchanges, shownExchange } from './deliveries';
import { AccessCodes } from '../debtor-access/access-codes';
import { withoutCodes } from '../debtor-access/code-out';
import { currentOf, dayText, hasContract, signedOn, termsOf } from '../creditors/mandates';
import { lateDays } from '../creditors/late';
import { STATUS_LABELS } from './labels';
import { SHOWN_STATUS } from './shown-status';
import { brokenPromises, riskOf } from './risk';
import { scenarioSteps } from './scenario';
import { ScenariosService, type ScenarioChoice } from '../reminders/scenarios.service';
import { aiSettings } from '../../ai/ai.jobs';
import { CASE_NOTE_FEATURE } from '../../ai/case-note.jobs';
import { CREDITOR_REQUEST_FEATURE } from '../../ai/creditor-request.jobs';
import { aiSetup } from '../../ai/provider';
import { SettingValues } from '../settings/values';
import { readServices } from '../settings/services';
import { CONFIG, type Config } from '../../platform/config/config';
import { INSOLVENCY_LIFTERS, insolvencyOf } from '../insolvency/insolvency';
import { companyOf } from '../companies/company-records';
import { bodaccOf } from '../insolvency/debtor-bodacc';
import { figuresOf, Ledgers, owedOf, type InvoiceFigures } from '../payments/ledger';

export type StaffActor = Extract<Actor, { kind: 'staff' }>;
type Query = z.infer<typeof caseSearchQuery>;

const date = (value: string) => new Date(`${value}T00:00:00Z`);
const digits = (value: string) => value.replace(/\D/gu, '');
const spaced = (value: string) =>
  value.replace(/(\d{3})(\d{3})(\d{3})(\d{5})?/u, (_whole, a: string, b: string, c: string, d?: string) => [a, b, c, d].filter(Boolean).join(' '));
const fullName = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`;
const plural = (count: number) => `${count} facture${count > 1 ? 's' : ''}`;
const SHOWN = 500;

/** Statuses behind each tab. */
const GROUPS: Record<Exclude<CaseFilter, 'all' | 'unassigned'>, CaseListItem['status'][]> = {
  overdue: ['OVERDUE', 'FORMAL_NOTICE'],
  reminder: ['REMINDER'],
  promise: ['PROMISE', 'PLAN'],
  // What holds the collection (21/12/2026): the tab « Contestés / bloqués ».
  dispute: ['DISPUTE', 'INSOLVENCY', 'UNREACHABLE', 'ON_HOLD'],
  settled: ['SETTLED', 'LOST'],
};
const FILTERS: CaseFilter[] = ['all', 'overdue', 'reminder', 'promise', 'dispute', 'settled', 'unassigned'];
const AGES: Record<string, [number, number]> = { '0-30': [0, 30], '31-60': [31, 60], '61-90': [61, 90], '90+': [91, 100_000] };

interface Row {
  id: string;
  reference: string;
  creditor_id: string;
  creditor: string;
  name: string;
  kind: 'COMPANY' | 'SOLE_TRADER' | 'INDIVIDUAL';
  siren: string | null;
  siret: string | null;
  status: CaseListItem['status'];
  first_letter_on: Date | null;
  officer_id: string | null;
  officer: string | null;
  can_act: boolean;
  anonymized: boolean;
  version: number;
  invoices: number;
  amount: bigint;
  oldest: Date | null;
  /** The score of the debtor drawn from the BODACC, read with its SIREN as it is (17/12/2026). */
  bodacc_score: number | null;
  bodacc_level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | null;
  company_ceased: boolean;
  no_address: boolean;
  no_email: boolean;
  no_phone: boolean;
}

/** What the team reads and does of the cases. PostgreSQL decides which ones: nothing here filters by role. */
@Injectable()
export class CasesService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(AccessCodes) private readonly codes: AccessCodes,
    @Inject(Ledgers) private readonly ledgers: Ledgers,
    @Inject(ScenariosService) private readonly scenarios: ScenariosService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** The whole list as the screen filters it, without its limit: written in the audit log. */
  async export(query: string, filters: Query): Promise<Block[]> {
    const { items } = await this.search(query, filters, Number.POSITIVE_INFINITY);
    await this.audit.log({
      action: 'CASES_EXPORTED',
      params: { count: items.length },
      ...(filters.creditor === 'all' ? {} : { entity: { type: 'creditor', id: filters.creditor } }),
    });
    return casesBlocks(items);
  }

  async search(query: string, { creditor, status, officer, age, score, missing }: Query, shown = SHOWN): Promise<z.infer<typeof caseList>> {
    const all = await this.rows(creditor === 'all' ? nothing : sql`AND c.creditor_id = ${creditor}::uuid`);
    const now = dayOf(new Date());
    const late = (row: Row) => lateDays(row.oldest, now);
    const inTab = (row: Row, tab: CaseFilter) => tab === 'all' || (tab === 'unassigned' ? row.officer_id === null : GROUPS[tab].includes(row.status));
    const range = AGES[age];
    const matching = await this.matching(query, all);
    const found = all.filter((row) => {
      const days = late(row);
      return (
        inTab(row, status) &&
        (officer === 'all' || row.officer_id === officer) &&
        (!range || (days !== null && days >= range[0] && days <= range[1])) &&
        // « Score BODACC » (17/12/2026): a level, or the debtors without a score.
        (!score || (score === 'NONE' ? row.bodacc_level === null : row.bodacc_level === score)) &&
        // « Fiche » (23/12/2026): what an open case still lacks.
        (!missing || (missing === 'ANY' ? gapsOf(row).length > 0 : gapsOf(row).includes(missing))) &&
        (!matching || matching.has(row.id))
      );
    });
    const open = all.filter((row) => Number(row.amount) > 0);
    const old = open.filter((row) => (late(row) ?? 0) > 60);
    // Recovered this month, as the dashboard counts it: the payments received since the 1st, a bounced cheque apart.
    const paid = await this.database.tx.payment.aggregate({
      _sum: { amountCents: true },
      where: { status: { not: 'BOUNCED' }, receivedOn: { gte: new Date(`${now.slice(0, 7)}-01`) }, ...(creditor === 'all' ? {} : { creditorId: creditor }) },
    });
    return {
      items: found.slice(0, shown).map((row) => itemOf(row, now)),
      total: found.length,
      counts: Object.fromEntries(FILTERS.map((tab) => [tab, all.filter((row) => inTab(row, tab)).length])) as Record<CaseFilter, number>,
      stats: {
        outstanding: sum(open),
        invoices: open.reduce((total, row) => total + row.invoices, 0),
        overdue: open.filter((row) => (late(row) ?? 0) > 0).length,
        overdueAmount: sum(old),
        // Promises of the day and the goal: with their own modules.
        promises: all.filter((row) => row.status === 'PROMISE').length,
        promisesToday: 0,
        recovered: paid._sum.amountCents ?? 0,
        targetRatio: null,
      },
    };
  }

  /** The last summary of the assistant, unless it was reported: always shown as « Proposé par l'IA ». */
  private async aiSummary(id: string): Promise<CaseDetail['aiSummary']> {
    const last = await this.database.tx.aiSuggestion.findFirst({
      where: { caseId: id, feature: 'CASE_SUMMARY', outcome: 'SUGGESTED' },
      orderBy: { createdAt: 'desc' },
      select: { output: true, events: true, createdAt: true, decision: true },
    });
    // Reported, nothing is shown: never an older one in its place.
    if (last?.decision === 'REPORTED') return null;
    const lines = (last?.output as { lines?: { k: string; v: string }[] } | null)?.lines;
    if (!last || !lines) return null;
    return { events: last.events, updated: `le ${dayOf(last.createdAt).slice(8, 10)}/${dayOf(last.createdAt).slice(5, 7)} à ${timeOf(last.createdAt)}`, lines };
  }

  /**
   * The name and the kind of the debtor of a case, for all its cases (question 138). PostgreSQL checks who may, from a case
   * they act on, that the name is still the one shown, and notes it in the history of each case of the debtor.
   */
  async correctDebtor(id: string, body: z.infer<typeof debtorCorrection>): Promise<void> {
    const { tx } = this.database;
    const found = await tx.case.findUnique({ where: { id }, select: { debtorId: true, debtor: { select: { siren: true } } } });
    if (!found) throw notFound();
    if (body.kind === 'INDIVIDUAL' && found.debtor.siren) throw invalid({ fields: ['kind'] });
    const [row] = await tx.$queryRaw<{ done: string | null }[]>`
      SELECT app.correct_debtor(${id}::uuid, ${body.kind}::debtor_kind, ${body.name}, ${body.seen}) AS done`;
    if (!row?.done) throw notFound();
    if (row.done !== 'DONE') throw conflict('CHANGED');
    // The debtor, which all its cases share; never its name.
    await this.audit.log({ action: 'DEBTOR_CORRECTED', entity: { type: 'debtor', id: found.debtorId } });
  }

  async changeDebtorDetails(id: string, body: z.infer<typeof debtorDetails>): Promise<void> {
    const { tx } = this.database;
    const blank = (value: string) => value.trim() || null;
    const siret = body.siret ? digits(body.siret) : null;
    const [row] = await tx.$queryRaw<{ done: string | null }[]>`
      SELECT app.change_debtor_details(${id}::uuid, ${siret}, ${body.address.trim()}, ${body.postalCode}, ${body.city.trim()},
        ${blank(body.contactName)}, ${blank(body.contactTitle)}) AS done`;
    if (!row?.done) throw notFound();
    // Of another company than the debtor's: the SIRET is refused, with its field.
    if (row.done !== 'DONE') throw invalid({ fields: ['siret'] });
    await this.audit.log({ action: 'DEBTOR_DETAILS_CHANGED', entity: { type: 'case', id } });
  }

  /**
   * « Confirmer l'adresse » (lot 7, 07/12/2026): the address a letter came back from is right after all, and letters may
   * leave for it again. PostgreSQL checks who may, from a case they act on, that the letter is still the one shown, and
   * notes it in the history of the case.
   */
  async confirmAddress(id: string, body: z.infer<typeof addressConfirmation>): Promise<void> {
    const [row] = await this.database.tx.$queryRaw<{ done: string | null }[]>`
      SELECT app.confirm_debtor_address(${id}::uuid, ${body.sending}::uuid) AS done`;
    if (!row?.done) throw notFound();
    // Confirmed or changed by someone else meanwhile, or another letter came back: what was shown no longer applies.
    if (row.done !== 'DONE') throw conflict('CHANGED');
    await this.audit.log({ action: 'DEBTOR_ADDRESS_CONFIRMED', entity: { type: 'case', id } });
  }

  /** The letter that made the address « à vérifier » (lot 7): the day it came back and why; null when nothing is to check. */
  private async addressCheck(since: Date | null, sending: string | null, caseId: string): Promise<CaseDetail['addressCheck']> {
    if (!since || !sending) return null;
    const line = await this.database.tx.sending.findFirst({ where: { id: sending, caseId }, select: { undeliveredReason: true } });
    return { since: dayOf(since), reason: line?.undeliveredReason === 'WRONG_ADDRESS' ? 'WRONG_ADDRESS' : 'RETURNED', sending };
  }

  /**
   * The scenario of a case, as its card shows it (13/12/2026): the one it follows (its own, else its mandate's, else the one
   * of the catalogue of its code), its active steps proven by the story of the case (the e-mails of each level, the SMS, the
   * calls, the simple letters, the formal notice), counted from the oldest due date not paid.
   */
  private async scenario(
    id: string,
    found: {
      status: string;
      openedOn: Date;
      closedOn: Date | null;
      formalNoticeOn: Date | null;
      firstLetterOn: Date | null;
      scenario: ScenarioChoice['scenario'] | null;
      scenarioId: string | null;
      mandate: ScenarioChoice | null;
      invoices: readonly { dueOn: Date; principalCents: number; principalPaidCents: number }[];
    },
    today: string,
  ): Promise<{ scenarioName: string; scenario: CaseDetail['scenario'] }> {
    const { tx } = this.database;
    const followed = await this.scenarios.followed([found, found.mandate]);
    const suspend = (await SettingValues.read(tx))
      .section('firm', 'scenarios')
      ?.blocks.flatMap((block) => block.fields)
      .find((field) => field.id === 'suspend');
    // A step is proven at most once per channel and rank: twelve of each are more than any scenario has.
    const sent = await tx.sending.findMany({
      where: { caseId: id, status: 'SENT', OR: [{ channel: 'EMAIL', level: { not: null } }, { template: 'FORMAL_NOTICE' }, { channel: 'LETTER' }] },
      select: { channel: true, level: true, template: true, sentAt: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: 60,
    });
    const when = (line: { sentAt: Date | null; createdAt: Date }) => dayOf(line.sentAt ?? line.createdAt);
    const emails = new Map<number, string>();
    for (const line of sent) if (line.channel === 'EMAIL' && line.level !== null && !emails.has(line.level)) emails.set(line.level, when(line));
    const notice = sent.find((line) => line.template === 'FORMAL_NOTICE');
    const [sms, calls] = await Promise.all([
      tx.exchange.findMany({
        where: { caseId: id, channel: 'SMS', direction: 'OUT', state: 'SENT' },
        orderBy: { occurredAt: 'asc' },
        select: { occurredAt: true },
        take: SCENARIO_STEPS_MAX,
      }),
      tx.call.findMany({ where: { caseId: id, direction: 'OUTBOUND' }, orderBy: { startedAt: 'asc' }, select: { startedAt: true }, take: SCENARIO_STEPS_MAX }),
    ]);
    const unpaid = found.invoices.find((invoice) => invoice.principalPaidCents < invoice.principalCents);
    return {
      scenarioName: followed.name,
      scenario: scenarioSteps(followed.steps, {
        today,
        openedOn: dayText(found.openedOn),
        oldestDue: unpaid ? dayText(unpaid.dueOn) : null,
        firstLetter: found.firstLetterOn !== null,
        stopped: found.closedOn !== null || ['SETTLED', 'LOST', 'LITIGATION'].includes(found.status),
        suspended: found.status === 'ON_HOLD' || (suspend?.kind === 'switch' && suspend.checked && ['PROMISE', 'PLAN', 'DISPUTE'].includes(found.status)),
        emails,
        sms: sms.map((line) => dayOf(line.occurredAt)),
        calls: calls.map((line) => dayOf(line.startedAt)),
        letters: sent.filter((line) => line.channel === 'LETTER' && line.template !== 'FORMAL_NOTICE').map(when),
        formalNotice: found.formalNoticeOn ? dayText(found.formalNoticeOn) : notice ? when(notice) : null,
      }),
    };
  }

  /**
   * The case an address names: its identifier, or the SIRET of its company, with its reference when there are several
   * (`CASE_KEY`). Among the cases this person reads, by the SIRET alone the open one opened last; else the case of someone
   * else, refused by `detail` (20/12/2026).
   */
  private async addressed(key: string): Promise<string> {
    const [, siret, reference] = CASE_KEY.exec(key) ?? [];
    if (!siret) return key;
    const found = await this.database.tx.case.findFirst({
      where: { debtorSiret: siret, ...(reference ? { reference } : {}) },
      orderBy: [{ closedOn: { sort: 'desc', nulls: 'first' } }, { openedOn: 'desc' }, { reference: 'desc' }],
      select: { id: true },
    });
    if (found) return found.id;
    // A case of someone else, by its SIRET: « Accès refusé », as by its identifier (20/12/2026), for those told it exists.
    const [other] = await this.database.tx.$queryRaw<{ id: string | null }[]>`SELECT app.case_by_siret(${siret}, ${reference ?? null}) AS id`;
    if (other?.id) return other.id;
    throw notFound();
  }

  async detail(actor: StaffActor, key: string): Promise<CaseDetail> {
    const { tx } = this.database;
    const id = await this.addressed(key);
    const [row] = await this.rows(sql`AND c.id = ${id}::uuid`);
    if (!row) {
      // « Accès refusé » for a case of someone else, as the firm wants it (question 141): the team alone is told that it exists.
      const [known] = await tx.$queryRaw<{ found: boolean }[]>`SELECT app.case_exists(${id}::uuid) AS found`;
      throw known?.found ? forbidden() : notFound();
    }
    // The Director reads a case of someone else: noted once an hour, in the journal.
    await tx.$executeRaw`SELECT app.note_consultation(${id}::uuid)`;
    // First of the cases offered under the search box (DECISIONS.md, 28/11/2026).
    await tx.$executeRaw`SELECT app.note_recent_case(${id}::uuid)`;
    const found = await tx.case.findUniqueOrThrow({
      where: { id },
      select: {
        externalReference: true,
        closedOn: true,
        status: true,
        openedOn: true,
        formalNoticeOn: true,
        scenario: true,
        scenarioId: true,
        anonymizedAt: true,
        debtorId: true,
        debtorSiret: true,
        debtorAddress: true,
        debtorPostalCode: true,
        debtorCity: true,
        contactName: true,
        contactTitle: true,
        firstLetterReference: true,
        firstLetterOn: true,
        addressCheckSince: true,
        addressCheckSending: true,
        mandate: true,
        creditor: { select: { sector: true } },
        debtor: { select: { name: true, kind: true, siren: true, anonymizedAt: true, legalFormCode: true } },
        invoices: { orderBy: [{ dueOn: 'asc' }, { number: 'asc' }] },
        contacts: { where: { status: { not: 'INVALID' } }, orderBy: [{ kind: 'desc' }, { isPrimary: 'desc' }, { createdAt: 'asc' }] },
        // A case read is in the journal, never here (30/12/2026): the lines of before are kept, and shown no more.
        events: {
          where: { kind: { not: 'CASE_VIEWED' } },
          orderBy: { occurredAt: 'desc' },
          take: SHOWN,
          include: { onBehalfOf: { select: { firstName: true, lastName: true } } },
        },
      },
    });
    const now = dayOf(new Date());
    const main = (kind: 'PHONE' | 'EMAIL') => found.contacts.find((contact) => contact.kind === kind)?.value ?? '';
    const others = await this.others(found.debtorId, id);
    // The number of a person, sole trader included, never goes into an address.
    const siret =
      found.debtor.kind === 'COMPANY' && !found.anonymizedAt && !found.debtor.anonymizedAt && /^\d{14}$/u.test(found.debtorSiret ?? '')
        ? found.debtorSiret
        : null;
    const several = siret !== null && (await tx.case.count({ where: { debtorSiret: siret } })) > 1;
    const ledger = await this.ledgers.read(id, now, directs(actor.role));
    const owed = ledger ? owedOf(ledger) : { principal: Number(row.amount), interest: 0, fees: 0 };
    // Principal + interest + fees = total; total − paid = left (17/12/2026): the ledger's, else the principal alone.
    const figures = ledger
      ? figuresOf(ledger)
      : { invoices: new Map<string, InvoiceFigures>(), total: sumOf(found.invoices.map((invoice) => plainFigures(invoice))) };
    const item = itemOf(row, now);
    // Watch of the BODACC: the collective procedure of the debtor not lifted for this open case; lifted by the manager, or
    // by the Director on a case of their own (PostgreSQL asks it again).
    const shut = Boolean(found.closedOn || found.anonymizedAt);
    const insolvency = shut ? null : await insolvencyOf(tx, id, found.debtor.siren, INSOLVENCY_LIFTERS.has(actor.role) && row.can_act);
    // A company whose legal form is known, never a sole trader (questions 62 and 80), while the case is open.
    const form = found.debtor.legalFormCode;
    const scored = !shut && found.debtor.kind === 'COMPANY' && form !== null && !form.startsWith('1');
    const services = await readServices(tx, this.config.NODE_ENV);
    return {
      ...item,
      path: siret === null ? id : several ? `${siret}-${item.reference}` : siret,
      creditorRef: found.externalReference ?? '—',
      disputeHeld: found.status === 'DISPUTE',
      isIndividual: row.kind === 'INDIVIDUAL',
      principal: owed.principal,
      interest: owed.interest,
      fees: owed.fees,
      // What has left for the debtor from this case (lot Q), as the caps count it: a sending that failed before leaving
      // does not count, one that Resend has shown to have left after all does (question 223).
      remindersSent: await tx.sending.count({ where: { caseId: id, OR: [{ status: { not: 'FAILED' } }, { confirmedAt: { not: null } }] } }),
      remindersTotal: 0,
      risk: riskOf({
        scored,
        broken: scored ? await brokenPromises(tx, id, now) : 0,
        daysLate: item.daysLate ?? 0,
        amount: item.amount,
        insolvent: insolvency !== null,
      }),
      contacts: found.contacts.map(({ id: contactId, kind, value, status, label, isPrimary, source }) => ({
        id: contactId,
        kind,
        value,
        verified: status === 'VERIFIED',
        label,
        primary: isPrimary,
        source,
      })),
      invalidEmails: await invalidEmailsOf(tx, id),
      mainContact: {
        name: found.contactName ?? 'Aucun interlocuteur',
        title: found.contactTitle ?? '',
        phone: main('PHONE'),
        email: main('EMAIL'),
        address: [found.debtorAddress, [found.debtorPostalCode, found.debtorCity].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      },
      aiSummary: await this.aiSummary(id),
      invoices: found.invoices.map((invoice) => ({
        id: invoice.id,
        number: invoice.number,
        reference: invoice.reference,
        issued: dayText(invoice.issuedOn),
        due: dayText(invoice.dueOn),
        amount: invoice.principalCents - invoice.principalPaidCents,
        daysLate: lateDays(invoice.dueOn, now) ?? 0,
        state: invoice.state,
        waived: invoice.waivedCents,
        figures: figures.invoices.get(invoice.id) ?? plainFigures(invoice),
      })),
      totals: figures.total,
      history: found.events.map((event) => ({
        id: event.id,
        topic: historyTopicOf(event.kind),
        title: event.title,
        detail: event.detail ?? '',
        date: longDay(event.occurredAt),
        actor: event.actorKind === 'SYSTEM' ? 'automatique' : event.actorLabel,
        onBehalfOf: event.onBehalfOf ? fullName(event.onBehalfOf) : null,
        tone: event.tone,
      })),
      // From a case one acts on, not forgotten (the Director changes nothing from a case of someone else); the delegated
      // Developer as the manager, for the Director (question 410).
      correctable:
        (directs(actor.role) || handlesAsManager(actor)) && row.can_act && !found.anonymizedAt && !found.debtor.anonymizedAt
          ? {
              name: found.debtor.name,
              kind: found.debtor.kind,
              hasSiren: found.debtor.siren !== null,
              details: {
                siret: found.debtorSiret ?? '',
                address: found.debtorAddress ?? '',
                postalCode: found.debtorPostalCode ?? '',
                city: found.debtorCity ?? '',
                contactName: found.contactName ?? '',
                contactTitle: found.contactTitle ?? '',
              },
            }
          : null,
      addressCheck: await this.addressCheck(found.addressCheckSince, found.addressCheckSending, id),
      // The register is read by the browser, from the SIRET alone (06/12/2026).
      register:
        found.debtor.kind !== 'INDIVIDUAL' && found.debtorSiret && /^\d{14}$/u.test(found.debtorSiret) && !found.anonymizedAt && !found.debtor.anonymizedAt
          ? { kind: found.debtor.kind, siret: found.debtorSiret }
          : null,
      // Messages, payments, documents and scenarios: with their own modules.
      // The calls (lot T) and the messages of the space of the debtor, the most recent first.
      exchanges: [
        ...(
          await tx.portalMessage.findMany({
            where: { caseId: id },
            orderBy: { createdAt: 'desc' },
            take: SHOWN,
            select: { id: true, side: true, text: true, createdAt: true },
          })
        ).map((message) => ({
          id: message.id,
          channel: message.side === 'DEBTOR' ? ('PORTAL_IN' as const) : ('PORTAL_OUT' as const),
          title: message.side === 'DEBTOR' ? 'Message dans l’espace paiement' : 'Réponse du cabinet',
          text: message.text,
          when: longDay(message.createdAt),
          delivery: message.side === 'STAFF' ? ('SENT' as const) : null,
          acknowledgmentId: null,
          verified: true,
          at: message.createdAt,
        })),
        // « Écouter » for the Director and the manager, as Équipe › Appels passés (question 385), and the delegated Developer
        // for the Director (question 410).
        ...(await callExchanges(tx, id, SHOWN, directs(actor.role) || handlesAsManager(actor))),
        // The e-mail reminders, with what Resend said of each (question 226).
        ...(await reminderExchanges(tx, id, SHOWN)),
        ...(await importedEmailExchanges(tx, id, SHOWN)),
        // The letters, with what MySendingBox and La Poste said of each (06/12/2026).
        ...(await letterExchanges(tx, id, SHOWN)),
        // The e-mails of the team and of the other side, and the SMS, sent or received (10/12/2026).
        ...(await conversationExchanges(tx, id, SHOWN)),
        // The notices of a new message by SMS, which only the history tells (11/12/2026).
        ...(await noticeExchanges(tx, id, SHOWN)),
      ]
        .toSorted((a, b) => b.at.getTime() - a.at.getTime())
        .slice(0, SHOWN)
        .map(shownExchange),
      payments: ledger?.payments ?? [],
      proofs: await proofsOf(tx, id, SHOWN),
      documentCount: await tx.document.count({ where: { caseId: id } }),
      mandate: { sector: found.creditor.sector ?? '', terms: found.mandate ? termsOf(found.mandate, 'case') : [] },
      otherClaims: others,
      ...(await this.scenario(id, found, now)),
      firstLetter: found.firstLetterReference && found.firstLetterOn ? { reference: found.firstLetterReference, date: dayText(found.firstLetterOn) } : null,
      contactLimit: null,
      insolvency,
      // The BODACC of the debtor and the score drawn from it (17/12/2026); « Actualiser » for whoever acts on the open case.
      bodacc: await bodaccOf(
        tx,
        { id: found.debtorId, kind: found.debtor.kind, siren: found.debtor.siren },
        { open: !shut, canAct: row.can_act, setup: services.bodacc },
      ),
      company: found.debtor.kind === 'COMPANY' ? await companyOf(tx, found.debtor.siren, 'debtor') : null,
      creditorAccounts: await creditorAccountsOf(tx, row.creditor_id),
      creditorContact: await creditorContactOf(tx, row.creditor_id),
      creditorRequests: await creditorRequestsOf(tx, id),
      creditorRequestAi: aiSetup(services.ai) !== null && aiSettings(await SettingValues.read(tx), CREDITOR_REQUEST_FEATURE).on,
      noteAi: aiSetup(services.ai) !== null && aiSettings(await SettingValues.read(tx), CASE_NOTE_FEATURE).on,
    };
  }

  async assign(ids: string[], officerId: string): Promise<void> {
    const { tx } = this.database;
    const officer = await tx.user.findFirst({
      where: { id: officerId, status: 'ACTIVE', role: { in: ['DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'] } },
      select: { id: true },
    });
    if (!officer) throw new ApiError(422, 'INVALID_OFFICER');
    const wanted = [...new Set(ids)];
    // Only what the actor sees; one that is missing stops the whole.
    if ((await tx.case.count({ where: { id: { in: wanted } } })) !== wanted.length) throw forbidden();
    const [row] = await tx.$queryRaw<{ changed: number }[]>`SELECT app.assign_cases(${wanted}::uuid[], ${officerId}::uuid) AS changed`;
    if (row!.changed) await this.audit.log({ action: 'CASES_ASSIGNED', params: { count: row!.changed, officer: officerId } });
  }

  // ---------------------------------------------------------------- Opening

  async choices(actor: StaffActor): Promise<z.infer<typeof caseChoices>> {
    const { tx } = this.database;
    const [creditors, officers] = [
      await tx.creditor.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      await tx.user.findMany({
        where: { status: 'ACTIVE', role: { in: ['DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'] }, id: { not: actor.userId } },
        select: { id: true, firstName: true, lastName: true },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      }),
    ];
    return {
      creditors,
      officers: officers.map((officer) => ({ id: officer.id, name: fullName(officer) })),
      mayAssign: directs(actor.role) || hasDelegation({ role: actor.role, activeDelegations: [...actor.delegations], userId: actor.userId }, 'ADMINISTRATIVE'),
    };
  }

  /** What the person may know before they open a case: the cases that PostgreSQL does not show them are not told of. */
  async check(creditorId: string, number: string): Promise<CaseCheckResult> {
    const { tx } = this.database;
    const creditor = await tx.creditor.findUnique({ where: { id: creditorId }, select: { mandates: { orderBy: { startsOn: 'asc' } } } });
    if (!creditor) throw notFound();
    const current = currentOf(creditor.mandates);
    const next = creditor.mandates.find((mandate) => dayText(mandate.startsOn) > dayOf(new Date()));
    const siren = sirenOfNumber(number);
    const known = /^\d{9}$/u.test(siren) ? await tx.debtor.findFirst({ where: { siren }, select: { id: true, name: true, kind: true } }) : null;
    const [open] = known ? await this.rows(sql`AND c.creditor_id = ${creditorId}::uuid AND c.debtor_id = ${known.id}::uuid AND c.closed_on IS NULL`) : [];
    return {
      mandate: current
        ? {
            id: current.id,
            since: dayText(current.startsOn),
            scenario: current.scenario,
            scenarioId: current.scenarioId,
            fixedIndemnity: current.fixedIndemnity,
            hasContract: hasContract(current, await signedOn(tx, creditorId)),
            terms: termsOf(current, 'opening'),
          }
        : null,
      known: known ? { name: known.name, kind: known.kind } : null,
      startsOn: !current && next ? dayText(next.startsOn) : null,
      open: open ? { id: open.id, reference: open.reference, name: open.name, version: open.version, officer: open.officer, canAct: open.can_act } : null,
      others: known ? (await this.others(known.id, null, creditorId)).map(({ creditor: name, invoices }) => ({ creditor: name, invoices })) : [],
    };
  }

  async open(actor: StaffActor, body: NewCase): Promise<{ id: string; reference: string }> {
    const { tx } = this.database;
    // An amendment of the mandate waits.
    await tx.$executeRaw`SELECT 1 FROM creditors WHERE id = ${body.creditorId}::uuid FOR SHARE`;
    const creditor = await tx.creditor.findFirst({
      where: { id: body.creditorId, status: 'ACTIVE' },
      select: { id: true, mandates: { orderBy: { startsOn: 'asc' } } },
    });
    if (!creditor) throw notFound();
    const mandate = currentOf(creditor.mandates);
    if (!mandate) throw conflict('NO_MANDATE');
    // What was shown is what applies.
    if (mandate.id !== body.mandateId) throw conflict('CHANGED');
    // A scenario of the firm hidden since stays offered to the cases of a mandate that follows it.
    const scenario = await this.scenarios.choice({ scenario: body.scenario, scenarioId: body.scenarioId }, mandate.scenarioId);
    const individual = body.kind === 'INDIVIDUAL';
    const [debtor] = await tx.$queryRaw<{ id: string | null }[]>`
      SELECT app.open_debtor(${body.kind}::debtor_kind, ${body.name}, ${individual ? null : sirenOfNumber(body.number)}, ${body.legalForm || null}) AS id`;
    if (!debtor?.id) throw conflict('DEBTOR_MISMATCH');
    // The Director (and the Developer, 19/12/2026) opens it for themselves, then gives it up: nobody else may write in it.
    const officerId = body.toMe || directs(actor.role) ? actor.userId : null;
    const [drawn] = await tx.$queryRaw<{ for_year: number; number: number }[]>`SELECT * FROM app.next_number('CASE')`;
    const id = randomUUID();
    const reference = `LGR-${drawn!.for_year}-${String(drawn!.number).padStart(5, '0')}`;
    try {
      await tx.case.create({
        data: {
          id,
          reference,
          creditorId: body.creditorId,
          debtorId: debtor.id,
          officerId,
          mandateId: mandate.id,
          externalReference: body.externalReference || null,
          debtorSiret: isValidSiret(body.number) ? digits(body.number) : null,
          debtorAddress: body.address,
          debtorPostalCode: body.postalCode,
          debtorCity: body.city,
          contactName: body.contactName || null,
          contactTitle: body.contactTitle || null,
          ...scenario,
          createdBy: actor.userId,
        },
        select: { id: true },
      });
    } catch (error) {
      // One open case for a creditor and a debtor, whether or not this person sees the other one.
      if (takenIndex(error) === 'cases_one_open') throw conflict('CASE_EXISTS');
      throw error;
    }
    await this.addInvoices(tx, actor, id, body.creditorId, body.invoices, reference);
    for (const contact of body.contacts)
      await this.addContact(tx, actor, { caseId: id, creditorId: body.creditorId, ...contact, source: 'CREDITOR', status: 'UNVERIFIED' });
    await this.event(
      id,
      'CASE_OPENED',
      'Dossier ouvert',
      `${plural(body.invoices.length)} · ${individual ? 'particulier' : (LEGAL_FORMS[body.legalForm] ?? 'entreprise')}`,
    );
    await this.codes.ensure(id);
    // The Developer holds no case: his is always given up.
    if (directs(actor.role) && (!body.toMe || actor.role === 'DEVELOPER')) await tx.$executeRaw`SELECT app.assign_cases(ARRAY[${id}]::uuid[], NULL)`;
    await this.audit.log({ action: 'CASE_OPENED', entity: { type: 'case', id } });
    return { id, reference };
  }

  /** A note of the team, kept from the creditor; whoever acts on the case writes it, and the audit notes it without its text. */
  /**
   * Kept in the team, or written for the creditor too (21/12/2026): in its space and its monthly report. The access code of the
   * debtor never leaves with it: it opens the cases of every creditor.
   */
  async addNote(id: string, text: string, visibleToCreditor: boolean, draft?: { id: string; applied: boolean }): Promise<void> {
    const { tx } = this.database;
    const [row] = await this.rows(sql`AND c.id = ${id}::uuid`);
    if (!row) throw notFound();
    if (!row.can_act) throw forbidden();
    const { code } = visibleToCreditor ? await this.codes.show(id) : { code: null };
    const written = visibleToCreditor ? withoutCodes(text, code ? [code] : []) : text;
    const title = visibleToCreditor ? CASE_NOTE_TITLES.creditor : CASE_NOTE_TITLES.team;
    await tx.$executeRaw`SELECT app.add_case_event(${id}::uuid, ${CASE_NOTE_KIND}, ${title}, ${written}, 'info'::event_tone, ${visibleToCreditor})`;
    await this.audit.log({ action: 'CASE_NOTE_ADDED', entity: { type: 'case', id }, ...(visibleToCreditor ? { params: { visibleToCreditor } } : {}) });
    if (draft) await noteDraftDecided(tx, id, draft, text);
  }

  /**
   * The status of an invoice (17/12/2026), from a case one acts on: PostgreSQL refuses it on any other (policy
   * staff_update). A line in the history of the case; « Annuler » sends back the status before.
   */
  async changeInvoiceState(id: string, invoiceId: string, state: InvoiceState): Promise<void> {
    const { tx } = this.database;
    const [row] = await this.rows(sql`AND c.id = ${id}::uuid`);
    if (!row) throw notFound();
    if (!row.can_act) throw forbidden();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(invoiceId)) throw notFound();
    const invoice = await tx.caseInvoice.findFirst({
      where: { id: invoiceId, caseId: id },
      select: { number: true, reference: true, state: true, principalCents: true, principalPaidCents: true },
    });
    if (!invoice) throw notFound();
    if (invoice.state === state) return;
    const paid = invoice.principalPaidCents;
    if (!invoiceStatesFor({ state: invoice.state, left: invoice.principalCents - paid, paid }).includes(state)) throw conflict('NOT_AVAILABLE');
    // The installments of a plan count what it covers: the plan ends first.
    if (isInvoiceClosed(state) !== isInvoiceClosed(invoice.state)) {
      const plans = await tx.paymentPlan.count({ where: { caseId: id, status: { in: ['PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', 'ACTIVE'] } } });
      if (plans > 0) throw conflict('PLAN_IN_PROGRESS');
    }
    const { count } = await tx.caseInvoice.updateMany({ where: { id: invoiceId, caseId: id }, data: { state } });
    if (!count) throw forbidden();
    await this.event(
      id,
      'INVOICE_STATE_CHANGED',
      'Statut de facture modifié',
      `${invoice.number} (${invoice.reference}) : ${INVOICE_STATE_LABELS[invoice.state]} → ${INVOICE_STATE_LABELS[state]}`,
    );
    await this.audit.log({ action: 'INVOICE_STATE_CHANGED', entity: { type: 'case', id }, params: { invoiceId } });
  }

  async addToCase(actor: StaffActor, id: string, { version, invoices }: z.infer<typeof addedInvoices>): Promise<void> {
    const { tx } = this.database;
    const [row] = await this.rows(sql`AND c.id = ${id}::uuid`);
    if (!row) throw notFound();
    if (!row.can_act) throw forbidden();
    if (row.status === 'SETTLED' || row.status === 'LOST') throw conflict('CASE_CLOSED');
    const { count } = await tx.case.updateMany({ where: { id, version }, data: { version: { increment: 1 } } });
    if (!count) throw conflict('CHANGED');
    await this.addInvoices(tx, actor, id, row.creditor_id, invoices, row.reference);
    await this.event(id, 'INVOICES_ADDED', 'Factures ajoutées', plural(invoices.length));
    await this.audit.log({ action: 'CASE_INVOICES_ADDED', entity: { type: 'case', id }, params: { count: invoices.length } });
  }

  // ---------------------------------------------------------------- Shared

  /** The case, for whoever may act on it. */
  async acting(id: string): Promise<Row> {
    const [row] = await this.rows(sql`AND c.id = ${id}::uuid`);
    if (!row) throw notFound();
    if (!row.can_act) throw forbidden();
    // Anonymized (retention, erasure): nothing is added to it any more.
    if (row.anonymized) throw conflict('CHANGED');
    return row;
  }

  async event(id: string, kind: string, title: string, detail: string, tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' = 'info'): Promise<void> {
    await this.database.tx.$executeRaw`SELECT app.add_case_event(${id}::uuid, ${kind}, ${title}, ${detail || null}, ${tone}::event_tone, false)`;
  }

  async addContact(
    tx: Transaction,
    actor: StaffActor,
    contact: {
      caseId: string;
      creditorId: string;
      kind: 'PHONE' | 'EMAIL';
      label: string;
      value: string;
      primary: boolean;
      source: 'CALL' | 'IMPORT' | 'DOCUMENT' | 'CREDITOR' | 'DIRECTORY';
      status: 'UNVERIFIED' | 'NEW';
    },
  ): Promise<string> {
    const { id } = await tx.caseContact.create({
      data: {
        caseId: contact.caseId,
        creditorId: contact.creditorId,
        kind: contact.kind,
        label: contact.label,
        value: contact.kind === 'PHONE' ? formatPhone(contact.value) : contact.value.trim(),
        valueNormalized: normalized(contact.kind, contact.value),
        isPrimary: contact.primary,
        source: contact.source,
        status: contact.status,
        createdBy: actor.userId,
      },
      select: { id: true },
    });
    await tx.$executeRaw`SELECT app.note_contact(${id}::uuid, 'ADDED')`;
    return id;
  }

  /**
   * A number left empty is drawn from the reference of the case; one this creditor already has (in any case, or twice in
   * the list) is kept as the reference of the creditor of the invoice, and a number is drawn instead (06/12/2026).
   */
  private async addInvoices(tx: Transaction, actor: StaffActor, caseId: string, creditorId: string, invoices: CaseInvoice[], reference: string): Promise<void> {
    const typed = invoices.map((invoice) => invoice.number).filter(Boolean);
    const [found] = typed.length
      ? await tx.$queryRaw<{ taken: string[] }[]>`SELECT app.taken_invoice_numbers(${creditorId}::uuid, ${typed}::text[]) AS taken`
      : [{ taken: [] }];
    const used = new Set([
      ...(found?.taken ?? []),
      ...(await tx.caseInvoice.findMany({ where: { caseId }, select: { number: true } })).map((invoice) => invoice.number.toLowerCase()),
    ]);
    let next = 1;
    const drawn = () => {
      while (used.has(`${reference}-f${next}`.toLowerCase())) next += 1;
      return `${reference}-F${next}`;
    };
    const moved: string[] = [];
    const numbered = invoices.map((invoice) => {
      const taken = invoice.number !== '' && used.has(invoice.number.toLowerCase());
      const number = invoice.number === '' || taken ? drawn() : invoice.number;
      used.add(number.toLowerCase());
      if (!taken) return { ...invoice, number };
      moved.push(`${invoice.number} → ${number}`);
      const kept = invoice.externalRef ? `${invoice.externalRef} · ${invoice.number}` : invoice.number;
      return { ...invoice, number, externalRef: kept.slice(0, 60) };
    });
    if (moved.length)
      await tx.$executeRaw`SELECT app.add_case_event(${caseId}::uuid, 'INVOICES_RENUMBERED', 'N° de facture déjà enregistré', ${`Gardé en Réf. créancier, nouveau n° : ${moved.join(', ')}`}, 'info'::event_tone, false)`;
    await tx.caseInvoice.createMany({
      data: numbered.map((invoice) => ({
        caseId,
        creditorId,
        number: invoice.number,
        externalRef: invoice.externalRef || null,
        issuedOn: date(invoice.issuedOn),
        dueOn: date(invoice.dueOn),
        claimedCents: invoice.amount,
        principalCents: invoice.left,
        createdBy: actor.userId,
      })),
    });
  }

  /** Same debtor, other creditors: what this person sees of them. */
  private async others(
    debtorId: string,
    except: string | null,
    exceptCreditor: string | null = null,
  ): Promise<{ creditor: string; invoices: number; amount: number }[]> {
    const rows = await this.rows(sql`AND c.debtor_id = ${debtorId}::uuid AND c.closed_on IS NULL`);
    return rows
      .filter((row) => row.id !== except && row.creditor_id !== exceptCreditor)
      .map((row) => ({ creditor: row.creditor, invoices: row.invoices, amount: Number(row.amount) }));
  }

  /**
   * The last cases this person opened, the latest first (DECISIONS.md, 28/11/2026): among them, those the policies still
   * show, and not anonymized.
   */
  async recent(): Promise<CaseListItem[]> {
    const [list] = await this.database.tx.$queryRaw<{ ids: string[] }[]>`SELECT app.recent_cases() AS ids`;
    const ids = list?.ids ?? [];
    if (!ids.length) return [];
    const found = new Map((await this.rows(sql`AND c.id = ANY (${ids}::uuid[]) AND c.anonymized_at IS NULL`)).map((row) => [row.id, row]));
    const now = dayOf(new Date());
    return ids.flatMap((id) => {
      const row = found.get(id);
      return row ? [itemOf(row, now)] : [];
    });
  }

  /** Name, reference, number of the company or of an invoice, creditor. Null without any query. */
  /** Under the search box; `where` keeps some of them only (the open cases one acts on, for a document to file). */
  /**
   * The cases a search finds (19/12/2026): every word typed must be found, in any order, in the debtor, the creditor, a
   * reference, a SIREN or SIRET, or an invoice; or a whole phone number of the debtor (26/12/2026). PostgreSQL picks them first, so that only the cases found are read in
   * full; a reference typed whole comes first, then a debtor whose name starts with the first word, then the latest case.
   */
  async named(query: string, limit: number, where: Sql = nothing): Promise<CaseListItem[]> {
    const words = wordsOf(query);
    if (words.length === 0) return [];
    const first = words[0]!;
    const found = await this.database.tx.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM cases c JOIN debtors d ON d.id = c.debtor_id JOIN creditors k ON k.id = c.creditor_id
      WHERE ${caseFound(query, words)} ${where}
      ORDER BY (c.reference ILIKE ${query.trim()}) DESC, (unaccent(d.name) ILIKE ${containing(query)}) DESC,
        (${joined(
          words.map((word) => sql`unaccent(d.name) ILIKE ${containing(word)}`),
          ' AND ',
        )}) DESC, (unaccent(d.name) ILIKE ${startingWith(first)}) DESC, c.created_at DESC, c.id
      LIMIT ${limit}`;
    if (found.length === 0) return [];
    const ids = found.map((row) => row.id);
    const rows = new Map((await this.rows(sql`AND c.id = ANY (${ids}::uuid[])`)).map((row) => [row.id, row]));
    const now = dayOf(new Date());
    return ids.flatMap((id) => {
      const row = rows.get(id);
      return row ? [itemOf(row, now)] : [];
    });
  }

  async invoicesNamed(query: string, limit: number) {
    const words = wordsOf(query);
    if (words.length === 0) return [];
    return this.database.tx.$queryRaw<{ id: string; number: string; reference: string; case_id: string; debtor: string; creditor: string; left: bigint }[]>`
      SELECT i.id, i.number, i.reference, i.case_id, d.name AS debtor, k.name AS creditor, i.principal_cents - i.principal_paid_cents AS left
      FROM case_invoices i JOIN cases c ON c.id = i.case_id JOIN debtors d ON d.id = c.debtor_id JOIN creditors k ON k.id = c.creditor_id
      WHERE ${joined(
        words.map(
          (word) =>
            sql`(unaccent(i.number) ILIKE ${containing(word)} OR unaccent(i.external_ref) ILIKE ${containing(word)} OR i.reference ILIKE ${containing(word)})`,
        ),
        ' AND ',
      )}
      ORDER BY (i.number ILIKE ${query.trim()}) DESC, i.number, i.id LIMIT ${limit}`;
  }

  /** The cases of `all` that a search finds, each word anywhere (19/12/2026); null without a search. */
  private async matching(query: string, all: Row[]): Promise<Set<string> | null> {
    const words = wordsOf(query);
    if (words.length === 0) return null;
    const found = await this.database.tx.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM cases c JOIN debtors d ON d.id = c.debtor_id JOIN creditors k ON k.id = c.creditor_id
      WHERE c.id = ANY (${all.map((row) => row.id)}::uuid[]) AND ${caseFound(query, words)}`;
    return new Set(found.map((row) => row.id));
  }

  /** Cases that the policies show to this person, with what their invoices amount to. */
  private rows(where: Sql): Promise<Row[]> {
    return this.database.tx.$queryRaw<Row[]>`
      SELECT c.id, c.reference, c.creditor_id, k.name AS creditor, d.name, d.kind, d.siren, c.debtor_siret AS siret, ${SHOWN_STATUS} AS status, c.first_letter_on, c.officer_id, c.version,
        CASE WHEN u.id IS NOT NULL THEN u.first_name || ' ' || u.last_name END AS officer, app.can_act_on_case(c.officer_id) AS can_act, c.anonymized_at IS NOT NULL AS anonymized,
        coalesce(i.invoices, 0)::int AS invoices, coalesce(i.amount, 0)::bigint AS amount, i.oldest,
        b.score AS bodacc_score, b.level::text AS bodacc_level, r.active IS FALSE AS company_ceased,
        coalesce(btrim(c.debtor_address), '') = '' OR coalesce(btrim(c.debtor_postal_code), '') = '' OR coalesce(btrim(c.debtor_city), '') = '' AS no_address,
        NOT EXISTS (SELECT 1 FROM case_contacts m WHERE m.case_id = c.id AND m.kind = 'EMAIL' AND m.status <> 'INVALID') AS no_email,
        NOT EXISTS (SELECT 1 FROM case_contacts m WHERE m.case_id = c.id AND m.kind = 'PHONE' AND m.status <> 'INVALID') AS no_phone
      FROM cases c JOIN creditors k ON k.id = c.creditor_id JOIN debtors d ON d.id = c.debtor_id LEFT JOIN users u ON u.id = c.officer_id
      LEFT JOIN debtor_bodacc b ON b.debtor_id = d.id AND b.siren = d.siren AND d.kind = 'COMPANY'
      LEFT JOIN company_records r ON r.siren = d.siren AND d.kind = 'COMPANY'
      LEFT JOIN LATERAL (
        SELECT count(*) FILTER (WHERE principal_paid_cents < principal_cents) AS invoices, sum(principal_cents - principal_paid_cents) AS amount,
          min(due_on) FILTER (WHERE principal_paid_cents < principal_cents) AS oldest
        FROM case_invoices WHERE case_id = c.id
      ) i ON true
      WHERE true ${where} ORDER BY amount DESC, c.reference`;
  }
}

export function normalized(kind: 'PHONE' | 'EMAIL', value: string): string {
  return kind === 'PHONE' ? digits(value).replace(/^33(?=\d{9}$)/u, '0') : value.trim().toLowerCase();
}
function sum(rows: Row[]): number {
  return rows.reduce((total, row) => total + Number(row.amount), 0);
}
/** What an open case lacks (23/12/2026): nothing is asked for a closed one, nor the SIRET of an individual. */
function gapsOf(row: Row): CaseGap[] {
  if (row.anonymized || row.status === 'SETTLED' || row.status === 'LOST') return [];
  return [
    ...(row.kind !== 'INDIVIDUAL' && !row.siret ? (['SIRET'] as const) : []),
    ...(row.no_address ? (['ADDRESS'] as const) : []),
    ...(row.no_email ? (['EMAIL'] as const) : []),
    ...(row.no_phone ? (['PHONE'] as const) : []),
  ];
}
function itemOf(row: Row, today: string): CaseListItem {
  return {
    id: row.id,
    reference: row.reference,
    name: row.name,
    // A company is known by its SIRET (06/12/2026): without one, it is asked for.
    identifier: row.kind === 'INDIVIDUAL' ? 'Particulier' : row.siret ? `SIRET ${spaced(row.siret)}` : 'SIRET à compléter',
    creditorId: row.creditor_id,
    creditor: row.creditor,
    invoicesLabel: plural(row.invoices),
    amount: Number(row.amount),
    daysLate: lateDays(row.oldest, today),
    status: row.status,
    statusLabel: STATUS_LABELS[row.status],
    nextAction: row.first_letter_on === null && row.status === 'NEW' ? 'Envoyer le premier courrier' : '—',
    nextDate: '—',
    officerId: row.officer_id,
    officer: row.officer,
    canAct: row.can_act,
    bodaccScore: row.bodacc_score,
    bodaccLevel: row.bodacc_level,
    companyCeased: row.company_ceased,
    missing: gapsOf(row),
  };
}

/** An invoice without its ledger: its principal alone, as paid. */
const plainFigures = (invoice: { principalCents: number; principalPaidCents: number }): InvoiceFigures => ({
  principal: invoice.principalCents,
  interest: 0,
  fees: 0,
  total: invoice.principalCents,
  paid: invoice.principalPaidCents,
  left: invoice.principalCents - invoice.principalPaidCents,
});
const sumOf = (all: InvoiceFigures[]): InvoiceFigures =>
  all.reduce(
    (total, one) => ({
      principal: total.principal + one.principal,
      interest: total.interest + one.interest,
      fees: total.fees + one.fees,
      total: total.total + one.total,
      paid: total.paid + one.paid,
      left: total.left + one.left,
    }),
    { principal: 0, interest: 0, fees: 0, total: 0, paid: 0, left: 0 },
  );

/**
 * What a search finds: every word of it, or the debtor a whole phone number belongs to (26/12/2026), however it is written:
 * who is calling, read on a phone that rings. Never a part of a number, nor one set aside as invalid.
 */
function caseFound(query: string, words: string[]): Sql {
  const every = joined(words.map(caseWord), ' AND ');
  // A SIREN could pass for a number of France without its 0.
  const phone = /^\s*(?:\+|\(?0)/u.test(query) ? phoneE164(query) : null;
  if (!phone) return every;
  return sql`((${every}) OR EXISTS (SELECT 1 FROM case_contacts m
    WHERE m.case_id = c.id AND m.kind = 'PHONE' AND m.status <> 'INVALID' AND m.value_normalized = ${normalized('PHONE', phone)}))`;
}
/** One word of a search, anywhere in a case; digits also as the start of a SIREN or SIRET. */
function caseWord(word: string): Sql {
  const number = word.replace(/\s/gu, '');
  const identifier = /^\d{3,14}$/u.test(number);
  return sql`(unaccent(d.name) ILIKE ${containing(word)} OR c.reference ILIKE ${containing(word)} OR unaccent(c.external_reference) ILIKE ${containing(word)}
    OR unaccent(k.name) ILIKE ${containing(word)}
    OR (${identifier} AND (d.siren LIKE ${`${number.slice(0, 9)}%`} OR c.debtor_siret LIKE ${`${number}%`}))
    OR EXISTS (SELECT 1 FROM case_invoices i WHERE i.case_id = c.id AND (unaccent(i.number) ILIKE ${containing(word)} OR i.reference ILIKE ${containing(word)})))`;
}
