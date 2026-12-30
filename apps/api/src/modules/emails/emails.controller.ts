import {
  caseLabel,
  creditorRequestAsked,
  creditorRequestSuggestion,
  emailCaseMatches,
  forwardRecipients,
  mailboxData,
  mailboxFound,
  mailboxRefreshed,
  recipientSuggestions,
  REQUEST_BODIES,
  ROLE_LABELS,
  type EmailThread,
  type Role,
} from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiAcceptedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { aiSettings } from '../../ai/ai.jobs';
import { EMAIL_DRAFT_SETTING } from '../../ai/email.jobs';
import { EMAIL_SUBJECT_FEATURE } from '../../ai/email-subject.jobs';
import { emailSubjectDraft } from '../../ai/prompts/email-subject';
import { emailDraftOutput } from '../../ai/prompts/email-draft';
import { emailTriageOutput } from '../../ai/prompts/email-triage';
import { readAiSetup } from '../settings/services';
import { emailConfigOf } from '../../emails/config';
import { ActsOnCases } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { CONFIG, type Config } from '../../platform/config/config';
import { databaseCode } from '../../platform/database/codes';
import { containing, joined, sql, startingWith, wordsOf, type Sql } from '../../platform/database/sql';
import { Database } from '../../platform/database/database';
import { ApiError, conflict, forbidden, invalid, notFound } from '../../platform/errors/api-error';
import { ago, daysAgo, timeOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { PortalMessages } from '../debtor-access/portal-messages';
import { ContactsService } from '../cases/contacts.service';
import { MessageCaps } from '../reminders/message-caps';
import type { StaffActor } from '../account/account.service';
import { SettingValues } from '../settings/values';
import { unreadEmails } from './unread';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const me = () => currentActor() as StaffActor;
/** Conversations shown at once, the most recent first. */
const SHOWN = 200;
const DRAFTS = 50;
const AUTOMATIC = 50;
/** One more condition for each word of a search, all to be met; none without a word. */
const each = (words: readonly string[], test: (word: string) => Sql): Sql => (words.length ? sql`AND ${joined(words.map(test), ' AND ')}` : sql``);
/** The word, in one of the texts; a number too when the text writes it in groups (« 12 500 € »), whatever its spaces. */
const holds = (word: string, ...texts: Sql[]): Sql =>
  sql`(${joined(
    texts.map((text) =>
      /^\d{3,}$/u.test(word) ? sql`translate(${text}, ${' \u00a0\u202f'}, '') LIKE ${`%${word}%`}` : sql`unaccent(${text}) ILIKE ${containing(word)}`,
    ),
    ' OR ',
  )})`;
/** The word, in what tells the case of a message apart: its debtor, its creditor, its numbers, its invoices. */
const ofCase = (id: Sql, word: string): Sql => sql`EXISTS (
  SELECT 1 FROM cases sc JOIN debtors sd ON sd.id = sc.debtor_id JOIN creditors sk ON sk.id = sc.creditor_id
  WHERE sc.id = ${id} AND (${holds(word, sql`sd.name`, sql`sk.name`, sql`sc.reference`, sql`sc.debtor_siret`, sql`sd.siren`)}
    OR EXISTS (SELECT 1 FROM case_invoices si WHERE si.case_id = sc.id AND ${holds(word, sql`si.number`)})))`;
/** The word, in a conversation of the mailboxes: who writes, every message received or sent, the case or the creditor. */
const threadFound = (word: string): Sql => sql`(${holds(word, sql`v.counterpart::text`, sql`v.counterpart_name`, sql`v.subject`)}
  OR EXISTS (SELECT 1 FROM exchanges x WHERE x.conversation_id = v.id AND ${holds(word, sql`x.subject`, sql`x.text`, sql`x.attachment_name`)})
  OR ${ofCase(sql`v.case_id`, word)}
  OR EXISTS (SELECT 1 FROM creditors vk WHERE vk.id = v.creditor_id AND ${holds(word, sql`vk.name`)}))`;
/** The word, in what a case and the team wrote to each other in the space of the debtor. */
const portalFound = (word: string): Sql => sql`(${ofCase(sql`c.id`, word)}
  OR EXISTS (SELECT 1 FROM portal_messages x WHERE x.case_id = c.id AND ${holds(word, sql`x.text`)}))`;
/** The SIREN a text writes, alone or at the head of a SIRET: « 900 100 001 », « 90010000100014 ». */
const sirensOf = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(/(?<!\d)(\d{3})[ .\u00a0\u202f]?(\d{3})[ .\u00a0\u202f]?(\d{3})(?:[ .\u00a0\u202f]?\d{5})?(?!\d)/gu)].map((found) =>
      found.slice(1, 4).join(''),
    ),
  ),
];
/** Is this number written whole in the text: « F-12 » is not in « F-123 ». A short number of digits alone (a year) says nothing. */
const quotes = (text: string, number: string): boolean =>
  (/^\d+$/u.test(number) ? number.length >= 5 : number.length >= 4) &&
  new RegExp(`(?<![\\p{L}\\p{N}])${number.replace(/[.*+?^${}()|[\]\\/]/gu, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(text);
/** Hourly quota of an MX Plan mailbox, kept under the 200 of OVH (`app.queue_staff_email`). */
export const HOURLY_QUOTA = 180;
const ZONE = 'Europe/Paris';
const fullDate = new Intl.DateTimeFormat('fr-FR', {
  timeZone: ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const shortDay = new Intl.DateTimeFormat('fr-FR', { timeZone: ZONE, day: 'numeric', month: 'short' });
/** « 09:42 », « Hier », « 19 nov. »: as the list of the mock-up. */
const listTime = (date: Date, now: Date) => {
  const day = daysAgo(date, now);
  return day === 'TODAY' ? timeOf(date) : day === 'YESTERDAY' ? 'Hier' : shortDay.format(date);
};
/** What the automatic e-mails were, by the template of their sending. */
const AUTOMATIC_LABELS: Record<string, string> = {
  FRIENDLY: 'rappel amiable',
  FIRM: 'relance ferme',
  FORMAL_NOTICE: 'mise en demeure',
  INSTALLMENT: 'Rappel avant échéance',
  PAYMENT_PLAN: 'Proposition d’échéancier',
  PORTAL_NOTICE: 'Avis de nouveau message',
};
const automaticSubject = (template: string, level: number | null) => {
  const label = AUTOMATIC_LABELS[template] ?? 'relance';
  return level ? `Relance n°${level} — ${label}` : label.charAt(0).toUpperCase() + label.slice(1);
};
/** What became of an automatic e-mail: delivered only once Resend says so. */
const automaticStatus = (sending: { status: string; deliveredAt: Date | null; undeliveredAt: Date | null }) =>
  sending.status === 'FAILED' || sending.undeliveredAt
    ? ('FAILED' as const)
    : sending.deliveredAt
      ? ('DELIVERED' as const)
      : sending.status === 'UNCERTAIN'
        ? ('UNCERTAIN' as const)
        : sending.status === 'SENT'
          ? ('SENT' as const)
          : ('PENDING' as const);
/** « 3 h 20 », « 45 min »: the time a received message waits for its first answer. */
const delayOf = (minutes: number | null) => {
  if (minutes === null) return '—';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} min`;
  const rest = rounded % 60;
  return rest ? `${Math.floor(rounded / 60)} h ${String(rest).padStart(2, '0')}` : `${Math.floor(rounded / 60)} h`;
};

interface CaseRow {
  id: string;
  reference: string;
  debtor: string;
  creditor: string;
  creditor_id: string;
  can_act: boolean;
  due: bigint;
  /** The SIREN of the debtor, searched from the list of the page; empty for an individual. */
  siren: string | null;
  siret: string | null;
}
interface ThreadRow {
  id: string;
  last_message_at: Date;
  case_id: string | null;
  creditor_id: string | null;
  counterpart: string;
  counterpart_name: string;
  subject: string;
  category: EmailThread['category'];
  recategorized: boolean;
  unread: boolean;
  archived: boolean;
  can_act: boolean;
}
/** The messages of a case in the space of the debtor, one thread (question 241): its identifier is the case's. */
interface PortalRow {
  case_id: string;
  last_at: Date;
  unread: boolean;
  can_act: boolean;
}
/** A sorting or a draft of the assistant, for the last message received of a conversation (`ai_suggestions`). */
interface AiRow {
  exchangeId: string | null;
  caseId: string;
  feature: string;
  outcome: string;
  output: unknown;
  decision: string;
}
/** The text of an answer, without its marks: the draft inserted and sent as it was is the same text. */
const plain = (text: string) =>
  text
    .replace(/<[^>]*>/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
/** What a guided request of the debtor is, in the categories of the e-mails. */
const PORTAL_CATEGORIES: Record<string, EmailThread['category']> = { PLAN: 'PAYMENT_PLAN', DISPUTE: 'DISPUTE', ALREADY_PAID: 'PAYMENT', CALLBACK: 'OTHER' };
const PORTAL_SUBJECTS: Record<string, string> = {
  PLAN: 'Demande d’échéancier',
  DISPUTE: 'Contestation',
  ALREADY_PAID: 'Paiement déjà effectué',
  CALLBACK: 'Demande de rappel',
};
/** The proofs of payment a debtor joins to a message. */
const PAYMENT_PROOFS = new Set(['TRANSFER_PROOF', 'CHEQUE_COPY']);
/** The subject of an answer to a message written without the access code: nothing of a case. */
const UNVERIFIED_ANSWER = 'Votre message à Legarec';
/** A colleague a message may be forwarded to (`app.forward_recipients`). */
interface Colleague {
  id: string;
  name: string;
  address: string;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** The longest answer the space of the debtor takes (`portalMessageBody`). */
const PORTAL_TEXT = 5000;

/**
 * Messages of the team (lot R): what reached the mailboxes of legarec.fr, read by the worker (IMAP), and what a collaborator
 * writes, queued here and sent by the worker from their own OVH mailbox (SMTP), never through Resend. PostgreSQL decides who
 * reads and acts on each conversation: through its case, or, without one, the holder of the mailbox.
 */
@ApiTags('emails')
@Controller('staff/emails')
@ActsOnCases()
export class EmailsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(MessageCaps) private readonly caps: MessageCaps,
    @Inject(PortalMessages) private readonly portal: PortalMessages,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(ContactsService) private readonly contacts: ContactsService,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: mailboxData })
  async inbox(): Promise<z.infer<typeof mailboxData>> {
    const { tx } = this.database;
    const actor = me();
    const now = new Date();
    const user = await tx.user.findUniqueOrThrow({
      where: { id: actor.userId },
      select: { firstName: true, lastName: true, email: true, role: true, extension: true },
    });
    const [box] = await tx.$queryRaw<{ address: string; sent_this_hour: number; synced_at: Date | null }[]>`SELECT * FROM app.my_mailbox()`;
    const values = await SettingValues.read(tx);
    const firm = emailConfigOf(values, this.config);
    const aiOn = (await readAiSetup(tx, this.config.NODE_ENV)) !== null;
    const { threads: listed, unverified } = await this.listed(now, aiOn && aiSettings(values, EMAIL_DRAFT_SETTING).on);
    const [counts] = await tx.$queryRaw<{ total: number; todo: number; delay: number | null }[]>`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE v.archived_at IS NULL AND v.category IN ('PAYMENT_PLAN', 'DISPUTE', 'BOUNCE'))::int AS todo,
        (SELECT avg(extract(epoch FROM (o.occurred_at - i.occurred_at)) / 60)::float FROM exchanges i
          JOIN LATERAL (SELECT min(x.occurred_at) AS occurred_at FROM exchanges x WHERE x.conversation_id = i.conversation_id AND x.direction = 'OUT' AND x.occurred_at > i.occurred_at) o ON o.occurred_at IS NOT NULL
          WHERE i.direction = 'IN' AND i.channel = 'EMAIL' AND i.occurred_at > now() - interval '7 days') AS delay
      FROM conversations v
      WHERE v.kind = 'EMAIL' AND EXISTS (SELECT 1 FROM exchanges e WHERE e.conversation_id = v.id AND e.direction = 'IN')`;
    const [portalCounts] = await tx.$queryRaw<{ total: number }[]>`
      SELECT count(DISTINCT m.case_id)::int AS total
      FROM portal_messages m JOIN cases c ON c.id = m.case_id WHERE c.closed_on IS NULL AND m.side = 'DEBTOR'`;
    const unread = await unreadEmails(tx);
    const drafts = await tx.emailDraft.findMany({
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: DRAFTS,
      select: { id: true, toAddress: true, subject: true, text: true, caseId: true, creditorId: true, updatedAt: true },
    });
    const draftCreditorIds = [...new Set(drafts.flatMap((draft) => (!draft.caseId && draft.creditorId ? [draft.creditorId] : [])))];
    const draftCreditors = new Map(
      draftCreditorIds.length
        ? (await tx.creditor.findMany({ where: { id: { in: draftCreditorIds } }, select: { id: true, name: true } })).map((item) => [item.id, item.name])
        : [],
    );
    const draftCases = await this.cases([...new Set(drafts.flatMap((draft) => (draft.caseId ? [draft.caseId] : [])))]);
    const automatic = await this.automatic(now, { createdAt: { gte: new Date(now.getTime() - 30 * 86_400_000) } });
    // « Envoyés automatiquement · cette semaine »: every e-mail of the last 7 days, the list above aside.
    const sentThisWeek = await tx.sending.count({ where: { channel: 'EMAIL', createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } } });
    const templates = await tx.messageTemplate.findMany({
      orderBy: { position: 'asc' },
      select: { id: true, use: true, audience: true, name: true, subject: true, text: true },
    });
    // « À traiter » as the tab of the page: a payment plan asked, a dispute or a bounce, still in the inbox; the category
    // proposed by the assistant counts as the list shows it.
    const TODO = new Set<EmailThread['category']>(['PAYMENT_PLAN', 'DISPUTE', 'BOUNCE']);
    const proposedTodo = listed.filter((item) => item.source === 'EMAIL' && !item.archived && item.ai?.categoryProposed && TODO.has(item.category)).length;
    const portalTodo = listed.filter((item) => item.source === 'DEBTOR_PORTAL' && TODO.has(item.category)).length;
    return {
      sender: {
        name: `${user.firstName} ${user.lastName.toLocaleUpperCase('fr-FR')}`,
        address: box?.address ?? user.email,
        roleLabel: ROLE_LABELS[user.role as Role],
        phone: firm.phone,
        extension: user.extension,
        firmAddress: firm.firm_address,
        website: firm.website_label,
        sentThisHour: box?.sent_this_hour ?? 0,
        hourlyQuota: HOURLY_QUOTA,
      },
      // Never read yet: said as such, never « 0 min ».
      syncedMinutesAgo: box?.synced_at ? Math.max(0, Math.floor((now.getTime() - box.synced_at.getTime()) / 60_000)) : null,
      syncedAt: box?.synced_at?.toISOString() ?? null,
      threads: listed,
      total: (counts?.total ?? 0) + (portalCounts?.total ?? 0) + unverified,
      drafts: drafts.map((draft) => {
        const found = draft.caseId ? draftCases.get(draft.caseId) : undefined;
        return {
          id: draft.id,
          to: draft.toAddress,
          subject: draft.subject,
          text: draft.text,
          caseId: draft.caseId,
          recipient: found?.can_act ? { name: found.debtor, reference: found.reference, siret: found.siret } : null,
          // Outside any case, the creditor whose contact was picked (07/12/2026), as long as the author still reads it.
          creditor:
            !draft.caseId && draft.creditorId && draftCreditors.has(draft.creditorId)
              ? { id: draft.creditorId, name: draftCreditors.get(draft.creditorId)! }
              : null,
          updated: ago(draft.updatedAt, now),
        };
      }),
      templates: templates.map((item) => ({ ...item, audience: item.audience as 'DEBTOR' | 'CREDITOR' })),
      subjectAi: aiOn && aiSettings(values, EMAIL_SUBJECT_FEATURE).on,
      automatic,
      folders: { inbox: unread, drafts: drafts.length, automatic: automatic.length },
      stats: {
        unread,
        todo: (counts?.todo ?? 0) + proposedTodo + portalTodo,
        delay: delayOf(counts?.delay ?? null),
        automatic: sentThisWeek,
      },
    };
  }

  /**
   * The search of the page (26/12/2026), as it is typed: every conversation the author reads, not only the most recent ones
   * the page has loaded, and the automatic e-mails of the last 30 days. The text stays in the body, never in the address.
   */
  @Post('search')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: mailboxFound })
  async search(@Body({ schema: bodies['POST /emails/search'] }) { query }: In<'POST /emails/search'>): Promise<z.infer<typeof mailboxFound>> {
    const { tx } = this.database;
    const words = wordsOf(query);
    if (words.length === 0) return { threads: [], automatic: [], more: false };
    const now = new Date();
    const values = await SettingValues.read(tx);
    const draftsOn = aiSettings(values, EMAIL_DRAFT_SETTING).on && (await readAiSetup(tx, this.config.NODE_ENV)) !== null;
    const { threads } = await this.listed(now, draftsOn, words);
    const sent = await tx.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM sendings s WHERE s.channel = 'EMAIL' AND s.created_at >= now() - interval '30 days' ${each(words, (word) => ofCase(sql`s.case_id`, word))}
      ORDER BY s.created_at DESC, s.id LIMIT ${AUTOMATIC}`;
    return { threads, automatic: await this.automatic(now, { id: { in: sent.map((row) => row.id) } }), more: threads.length === SHOWN };
  }

  /**
   * The conversations of the page, the most recent first: those of the mailboxes, of the space of the debtor, and what was
   * written there without the access code. With the words of a search (26/12/2026), those that hold each of them, however
   * old: PostgreSQL looks in every message, received or sent, and in the case.
   */
  private async listed(now: Date, draftsOn: boolean, words: readonly string[] = []): Promise<{ threads: EmailThread[]; unverified: number }> {
    const { tx } = this.database;
    // Shown once the other side has written: a new message waits for its answer.
    const threads = await tx.$queryRaw<ThreadRow[]>`
      SELECT v.id, v.last_message_at, v.case_id, v.creditor_id, v.counterpart::text, v.counterpart_name, v.subject, v.category, v.recategorized, v.unread, v.archived_at IS NOT NULL AS archived,
        CASE WHEN v.case_id IS NULL THEN app.handles_mailbox(v.mailbox_id) ELSE coalesce((SELECT app.can_act_on_case(c.officer_id) FROM cases c WHERE c.id = v.case_id), false) END AS can_act
      FROM conversations v
      WHERE v.kind = 'EMAIL' AND EXISTS (SELECT 1 FROM exchanges e WHERE e.conversation_id = v.id AND e.direction = 'IN') ${each(words, threadFound)}
      ORDER BY v.last_message_at DESC, v.id LIMIT ${SHOWN}`;
    const ids = threads.map((thread) => thread.id);
    // Without a case, the creditor a message was filed with (07/12/2026).
    const filedWith = [...new Set(threads.flatMap((thread) => (!thread.case_id && thread.creditor_id ? [thread.creditor_id] : [])))];
    const creditorNames = new Map(
      filedWith.length
        ? (await tx.creditor.findMany({ where: { id: { in: filedWith } }, select: { id: true, name: true } })).map((item) => [item.id, item.name])
        : [],
    );
    const exchanges = ids.length
      ? await tx.exchange.findMany({
          where: { conversationId: { in: ids } },
          orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
          select: { id: true, conversationId: true, direction: true, state: true, subject: true, text: true, attachmentName: true, occurredAt: true },
        })
      : [];
    // The messages of the space of the debtor, by case, with the e-mails (question 241).
    const portalRows = await tx.$queryRaw<PortalRow[]>`
      SELECT m.case_id, max(m.created_at) AS last_at, bool_or(m.side = 'DEBTOR' AND m.read_by_staff_at IS NULL) AS unread,
        app.can_act_on_case(c.officer_id) AS can_act
      FROM portal_messages m JOIN cases c ON c.id = m.case_id
      WHERE c.closed_on IS NULL ${each(words, portalFound)}
      GROUP BY m.case_id, c.officer_id HAVING bool_or(m.side = 'DEBTOR')
      ORDER BY last_at DESC, m.case_id LIMIT ${SHOWN}`;
    const cases = await this.cases([
      ...new Set([...threads.flatMap((thread) => (thread.case_id ? [thread.case_id] : [])), ...portalRows.map((row) => row.case_id)]),
    ]);
    // The sorting and the draft of the assistant (docs/ia.md), for the last message received of each conversation.
    const lastReceived = new Map<string, string>();
    for (const item of exchanges) if (item.direction === 'IN') lastReceived.set(item.conversationId, item.id);
    const aiRows: AiRow[] = lastReceived.size
      ? await tx.aiSuggestion.findMany({
          where: { exchangeId: { in: [...lastReceived.values()] }, feature: { in: ['EMAIL_TRIAGE', 'EMAIL_DRAFT'] } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { exchangeId: true, caseId: true, feature: true, outcome: true, output: true, decision: true },
        })
      : [];
    const portal = await this.portalThreads(portalRows, cases, now);
    // Written in the space without the access code: no case, read by the manager alone (PostgreSQL decides).
    const unverified = await this.unverifiedThreads(now, words);
    // Most recent first, as the page lists them.
    const listed = [
      ...threads.map((thread) => {
        const own = exchanges.filter((item) => item.conversationId === thread.id);
        const received = own.filter((item) => item.direction === 'IN');
        const last = received[received.length - 1]!;
        const found = thread.case_id ? cases.get(thread.case_id) : undefined;
        const sorted = this.emailAi(aiRows, thread, last.id, found, draftsOn);
        return {
          at: thread.last_message_at,
          thread: {
            id: thread.id,
            source: 'EMAIL' as const,
            verified: true,
            category: sorted.category,
            recategorized: thread.recategorized,
            unread: thread.unread,
            from: thread.counterpart_name || thread.counterpart,
            email: thread.counterpart,
            caseId: thread.case_id ?? '',
            debtor: found?.debtor ?? '',
            creditor: found?.creditor ?? (thread.creditor_id ? (creditorNames.get(thread.creditor_id) ?? '') : ''),
            creditorId: found?.creditor_id ?? (thread.creditor_id && creditorNames.has(thread.creditor_id) ? thread.creditor_id : ''),
            reference: found?.reference ?? '',
            siren: found?.siren ?? '',
            siret: found?.siret ?? null,
            due: found ? Number(found.due) : 0,
            time: listTime(last.occurredAt, now),
            date: fullDate.format(last.occurredAt),
            subject: last.subject || thread.subject,
            body: last.text,
            attachment: last.attachmentName,
            archived: thread.archived,
            canAct: thread.can_act,
            replies: own
              .filter((item) => item.direction === 'OUT' && item.occurredAt >= received[0]!.occurredAt)
              .map((item) => ({
                id: item.id,
                text: item.text,
                status: item.state === 'FAILED' ? ('FAILED' as const) : ('SENT' as const),
                when: ago(item.occurredAt, now),
              })),
            ai: sorted.ai,
          },
        };
      }),
      ...portal,
      ...unverified,
    ]
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, SHOWN)
      .map((item) => item.thread);
    return { threads: listed, unverified: unverified.length };
  }

  private async automatic(now: Date, where: { id: { in: string[] } } | { createdAt: { gte: Date } }): Promise<z.infer<typeof mailboxData>['automatic']> {
    const sendings = await this.database.tx.sending.findMany({
      where: { channel: 'EMAIL', ...where },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: AUTOMATIC,
      select: { id: true, caseId: true, template: true, level: true, status: true, createdAt: true, sentAt: true, deliveredAt: true, undeliveredAt: true },
    });
    const cases = await this.cases([...new Set(sendings.map((sending) => sending.caseId))]);
    return sendings.flatMap((sending) => {
      const found = cases.get(sending.caseId);
      if (!found) return [];
      return [
        {
          id: sending.id,
          caseId: sending.caseId,
          debtor: found.debtor,
          creditorId: found.creditor_id,
          creditor: found.creditor,
          subject: automaticSubject(sending.template, sending.level),
          when: ago(sending.sentAt ?? sending.createdAt, now),
          status: automaticStatus(sending),
        },
      ];
    });
  }

  /**
   * « Actualiser » (23/12/2026): the worker reads the mailboxes at once, without waiting for its five minutes. Never in the
   * request: OVH is called by the worker alone. One reading for all in fifteen seconds, whoever asks.
   */
  @Post('refresh')
  @Commits()
  @HttpCode(202)
  @ApiAcceptedResponse({ standardSchema: mailboxRefreshed })
  async refresh(): Promise<z.infer<typeof mailboxRefreshed>> {
    await this.limits.take({ name: 'emails-refresh', max: 60, seconds: 3600 }, me().userId);
    const slot = createHash('sha256')
      .update(`imap-read:${Math.floor(Date.now() / 15_000)}`)
      .digest('hex');
    const key = `imap-read-now:${slot.slice(0, 8)}-${slot.slice(8, 12)}-${slot.slice(12, 16)}-${slot.slice(16, 20)}-${slot.slice(20, 32)}`;
    return { queued: await this.outbox.add({ queue: 'imap', name: 'imap-read-now', payload: {}, dedupeKey: key }) };
  }

  @Post('drafts')
  // Without an identifier, each call makes a draft: a second try must not make a second one.
  @Commits()
  @ApiOkResponse({ standardSchema: z.object({ id: z.string() }) })
  @HttpCode(200)
  async saveDraft(@Body({ schema: bodies['POST /emails/drafts'] }) body: In<'POST /emails/drafts'>): Promise<{ id: string }> {
    const { tx } = this.database;
    const caseId = body.caseId || null;
    // A case is filed with its own creditor; outside a case, the creditor whose contact was picked, among those the author reads.
    if (caseId && body.creditorId) throw invalid({ creditorId: 'Un message de dossier est déjà rattaché au créancier du dossier.' });
    if (!caseId && body.creditorId && !(await tx.creditor.findFirst({ where: { id: body.creditorId }, select: { id: true } }))) throw notFound();
    const creditorId = caseId ? (await this.actingOn(caseId)).creditorId : (body.creditorId ?? null);
    const data = { toAddress: body.to, subject: body.subject, text: body.text, caseId, creditorId };
    // Only the author's own drafts are seen: another identifier makes a new one.
    if (body.id) {
      const { count } = await tx.emailDraft.updateMany({ where: { id: body.id }, data: { ...data, updatedAt: new Date() } });
      if (count) return { id: body.id };
    }
    const made = await tx.emailDraft.create({ data, select: { id: true } });
    return made;
  }

  @Delete('drafts/:id')
  @HttpCode(204)
  @ApiNoContentResponse()
  async removeDraft(@Param('id') id: string) {
    await this.database.tx.emailDraft.deleteMany({ where: { id } });
  }

  @Post('messages')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async send(@Body({ schema: bodies['POST /emails/messages'] }) body: In<'POST /emails/messages'>) {
    const { caseId, to, subject, paragraphs, statement, capOverride, documentId, creditorId, subjectDraft } = body;
    this.caps.mayOverride(capOverride);
    if (statement && !caseId) throw invalid({ statement: 'Le relevé de compte part avec le message d’un dossier.' });
    // A creditor's contact is written to outside any case: a case is filed with its own creditor already.
    if (creditorId && caseId) throw invalid({ creditorId: 'Un message de dossier est déjà rattaché au créancier du dossier.' });
    // Its contact, among the creditors the author reads (their own rights): before anything is queued.
    if (creditorId) {
      const contact = await this.database.tx.creditorContact.findFirst({
        // citext: the comparison ignores case.
        where: { creditorId, email: to.trim() },
        select: { id: true },
      });
      if (!contact) throw new ApiError(422, 'NOT_A_CONTACT');
    }
    // An invoice or a credit note goes to its creditor, never from a case to a debtor.
    if (documentId && (caseId || statement)) throw invalid({ documentId: 'Un document de la facturation part hors de tout dossier.' });
    // Those who read the billing alone, for a document that exists: before anything is queued.
    if (documentId) await this.billingCreditor(documentId);
    if (caseId) {
      await this.actingOn(caseId);
      // From a case, only to the contacts recorded on it: neither the message nor the statement may reach a third party.
      const contact = await this.database.tx.caseContact.findFirst({
        where: { caseId, kind: 'EMAIL', invalidatedAt: null, valueNormalized: to.trim().toLowerCase() },
        select: { id: true },
      });
      if (!contact) throw new ApiError(422, 'NOT_A_CONTACT');
    }
    await this.queue(caseId, to.trim(), subject, paragraphs.join('\n\n'), null, capOverride, statement, documentId, creditorId);
    if (caseId && subjectDraft) await this.subjectDecided(caseId, subjectDraft, subject);
  }

  /** The subject of the assistant sent as it was, changed, or left aside: said in its journal, once. An unknown one says nothing. */
  private async subjectDecided(caseId: string, draft: { id: string; applied: boolean }, subject: string): Promise<void> {
    if (!UUID.test(draft.id)) return;
    const { tx } = this.database;
    const where = { askId: draft.id, caseId, feature: 'EMAIL_SUBJECT', outcome: 'SUGGESTED', decision: 'PENDING' } as const;
    const found = await tx.aiSuggestion.findFirst({ where, select: { output: true } });
    if (!found) return;
    const proposed = emailSubjectDraft.safeParse(found.output);
    const same = proposed.success && proposed.data.text === subject.trim();
    await tx.aiSuggestion.updateMany({ where, data: { decision: !draft.applied ? 'IGNORED' : same ? 'ACCEPTED' : 'MODIFIED' } });
  }

  /**
   * « Proposer un objet » (22/12/2026): the text is kept until the worker reads it; the task carries identifiers only. 409
   * AI_OFF when the assistant is off; twenty an hour per colleague. Asking again forgets one's previous text.
   */
  @Post('ai-subject')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: creditorRequestAsked })
  async askSubject(@Body({ schema: bodies['POST /emails/ai-subject'] }) { caseId, text }: In<'POST /emails/ai-subject'>): Promise<{ id: string }> {
    const { tx } = this.database;
    if (!UUID.test(caseId)) throw notFound();
    const { creditorId } = await this.actingOn(caseId);
    const on = !!(await readAiSetup(tx, this.config.NODE_ENV)) && aiSettings(await SettingValues.read(tx), EMAIL_SUBJECT_FEATURE).on;
    if (!on) throw new ApiError(409, 'AI_OFF');
    const by = me().userId;
    await this.limits.take({ name: 'ai-email-subject', max: 20, seconds: 3600 }, by);
    await tx.emailSubjectAsk.deleteMany({});
    const made = await tx.emailSubjectAsk.create({ data: { caseId, creditorId, text }, select: { id: true } });
    await this.outbox.add({ queue: 'ai', name: 'email-subject', payload: { ask: made.id, by } });
    return made;
  }

  /** The subject asked: waiting while the text is there, then what the worker wrote. One's own only. */
  @Get('ai-subject/:askId')
  @ApiOkResponse({ standardSchema: creditorRequestSuggestion })
  async subject(@Param('askId') askId: string): Promise<z.infer<typeof creditorRequestSuggestion>> {
    const { tx } = this.database;
    if (!UUID.test(askId)) throw notFound();
    const last = await tx.aiSuggestion.findFirst({ where: { askId, feature: 'EMAIL_SUBJECT' }, select: { caseId: true, outcome: true, output: true } });
    if (!last) {
      if ((await tx.emailSubjectAsk.count({ where: { id: askId } })) === 1) return { waiting: true, last: null };
      throw notFound();
    }
    await this.actingOn(last.caseId);
    const parsed = emailSubjectDraft.safeParse(last.output);
    return { waiting: false, last: { outcome: last.outcome, text: last.outcome === 'SUGGESTED' && parsed.success ? parsed.data.text : null } };
  }

  /**
   * « Destinataire » of a new message (07/12/2026): the known addresses matching what is typed (an address, a person, a
   * debtor or a creditor), at most 8 of each kind. Contacts of the cases the author acts on, open, never anonymized; contacts
   * of the creditors the author reads. The text stays in the body, never in the address.
   */
  @Post('recipients')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: recipientSuggestions })
  async recipients(
    @Body({ schema: bodies['POST /emails/recipients'] }) { query }: In<'POST /emails/recipients'>,
  ): Promise<z.infer<typeof recipientSuggestions>> {
    const { tx } = this.database;
    // Each word, wherever it stands (26/12/2026): « batiplus compta », « Ferrand Bâtiplus ».
    const words = wordsOf(query);
    if (words.length === 0) return { items: [], withheld: 0 };
    const ofDebtor = each(words, (word) => holds(word, sql`k.value`, sql`d.name`, sql`c.reference`, sql`c.debtor_siret`, sql`d.siren`));
    const starts = startingWith(words[0]!);
    const debtors = await tx.$queryRaw<{ email: string; label: string; case_id: string; reference: string; siret: string | null; creditor_id: string }[]>`
      SELECT f.* FROM (
        SELECT DISTINCT ON (k.value_normalized, c.id) k.value AS email, d.name AS label, c.id AS case_id, c.reference, c.debtor_siret AS siret, c.creditor_id
        FROM case_contacts k JOIN cases c ON c.id = k.case_id JOIN debtors d ON d.id = c.debtor_id
        WHERE k.kind = 'EMAIL' AND k.invalidated_at IS NULL AND c.closed_on IS NULL AND c.anonymized_at IS NULL AND app.can_act_on_case(c.officer_id) ${ofDebtor}
        ORDER BY k.value_normalized, c.id
      ) f ORDER BY (unaccent(f.email) ILIKE ${starts} OR unaccent(f.label) ILIKE ${starts}) DESC, f.label, f.email, f.case_id LIMIT 8`;
    // Read without acting on the case (a Director on a colleague's one): counted only, so that the field says why nothing is offered.
    const [others] = await tx.$queryRaw<{ found: number }[]>`
      SELECT count(DISTINCT k.value_normalized)::integer AS found
      FROM case_contacts k JOIN cases c ON c.id = k.case_id JOIN debtors d ON d.id = c.debtor_id
      WHERE k.kind = 'EMAIL' AND k.invalidated_at IS NULL AND c.closed_on IS NULL AND c.anonymized_at IS NULL AND NOT app.can_act_on_case(c.officer_id) ${ofDebtor}`;
    const creditors = await tx.$queryRaw<{ email: string; name: string; label: string; creditor_id: string }[]>`
      SELECT k.email::text AS email, k.name, r.name AS label, k.creditor_id
      FROM creditor_contacts k JOIN creditors r ON r.id = k.creditor_id
      WHERE true ${each(words, (word) => holds(word, sql`k.email::text`, sql`k.name`, sql`r.name`))}
      ORDER BY (unaccent(r.name) ILIKE ${starts} OR unaccent(k.name) ILIKE ${starts} OR unaccent(k.email::text) ILIKE ${starts}) DESC, r.name, k.is_main DESC, k.name, k.id LIMIT 8`;
    return {
      withheld: others?.found ?? 0,
      items: [
        ...debtors.map((row) => ({
          kind: 'DEBTOR' as const,
          email: row.email,
          name: null,
          label: row.label,
          caseId: row.case_id,
          reference: row.reference,
          siret: row.siret,
          creditorId: row.creditor_id,
        })),
        ...creditors.map((row) => ({
          kind: 'CREDITOR' as const,
          email: row.email,
          name: row.name,
          label: row.label,
          caseId: null,
          reference: null,
          siret: null,
          creditorId: row.creditor_id,
        })),
      ],
    };
  }

  @Post(':id/read')
  @HttpCode(204)
  @ApiNoContentResponse()
  async read(@Param('id') id: string) {
    const portal = await this.portalThread(id);
    if (portal) {
      if (!portal.canAct) throw forbidden();
      return this.portal.read(id);
    }
    if (await this.unverifiedThread(id)) {
      await this.database.tx.limitedMessage.updateMany({ where: { id, readAt: null }, data: { readAt: new Date() } });
      return;
    }
    await this.change(id, { unread: false });
  }

  @Put(':id/archive')
  @HttpCode(204)
  @ApiNoContentResponse()
  async archive(@Param('id') id: string, @Body({ schema: bodies['PUT /emails/:id/archive'] }) body: In<'PUT /emails/:id/archive'>) {
    await this.change(id, { archivedAt: body.archived ? new Date() : null });
  }

  @Put(':id/category')
  @HttpCode(204)
  @ApiNoContentResponse()
  async category(@Param('id') id: string, @Body({ schema: bodies['PUT /emails/:id/category'] }) body: In<'PUT /emails/:id/category'>) {
    await this.change(id, { category: body.category, recategorized: true });
    // The category the assistant proposed, kept or corrected: said in its journal (docs/ia.md), once.
    const sorting = await this.lastAi(id, 'EMAIL_TRIAGE');
    const proposed = sorting && emailTriageOutput.safeParse(sorting.output);
    if (sorting && proposed?.success)
      await this.database.tx.aiSuggestion.updateMany({
        where: { id: sorting.id, decision: 'PENDING' },
        data: { decision: proposed.data.category === body.category ? 'ACCEPTED' : 'MODIFIED' },
      });
  }

  /**
   * The cases an e-mail without one may concern (30/12/2026): those that whoever asks acts on, open, whose invoice, reference or
   * SIREN it writes, or whose contact its sender is (several cases know the address). A comparison, never the assistant
   * (question 370); nothing is linked without a click.
   */
  @Get(':id/cases')
  @ApiOkResponse({ standardSchema: emailCaseMatches })
  async matches(@Param('id') id: string): Promise<z.infer<typeof emailCaseMatches>> {
    const { tx } = this.database;
    await this.thread(id);
    const [state] = await tx.$queryRaw<{ linkable: boolean }[]>`SELECT app.email_linkable(${id}::uuid) AS linkable`;
    if (!state?.linkable) return { linkable: false, items: [] };
    const received = await tx.exchange.findMany({
      where: { conversationId: id, direction: 'IN' },
      orderBy: { occurredAt: 'desc' },
      take: 10,
      select: { subject: true, text: true, counterpart: true },
    });
    const said = received
      .map((message) => `${message.subject}\n${message.text}`)
      .join('\n')
      .slice(0, 50_000);
    const from = received[0]?.counterpart.toLowerCase() ?? '';
    const rows = await tx.$queryRaw<
      { id: string; debtor: string; creditor: string; reference: string; siret: string | null; numbers: string[]; by_siren: boolean; by_address: boolean }[]
    >`
      SELECT * FROM (
        SELECT c.id, d.name AS debtor, k.name AS creditor, c.reference, c.debtor_siret AS siret,
          ARRAY(SELECT i.number::text FROM case_invoices i WHERE i.case_id = c.id AND position(lower(i.number) IN lower(${said}::text)) > 0 ORDER BY 1) AS numbers,
          coalesce(d.siren = ANY(${sirensOf(said)}::text[]), false) AS by_siren,
          EXISTS (SELECT 1 FROM case_contacts x WHERE x.case_id = c.id AND x.kind = 'EMAIL' AND x.invalidated_at IS NULL AND x.value_normalized = ${from}) AS by_address
        FROM cases c JOIN debtors d ON d.id = c.debtor_id JOIN creditors k ON k.id = c.creditor_id
        WHERE c.closed_on IS NULL AND c.anonymized_at IS NULL AND app.can_act_on_case(c.officer_id)
      ) f WHERE f.by_siren OR f.by_address OR cardinality(f.numbers) > 0 OR position(lower(f.reference) IN lower(${said}::text)) > 0`;
    const items = rows.map((row) => ({
      caseId: row.id,
      debtor: row.debtor,
      creditor: row.creditor,
      reference: row.reference,
      siret: row.siret,
      invoices: row.numbers.filter((number) => quotes(said, number)),
      byReference: quotes(said, row.reference),
      bySiren: row.by_siren,
      byAddress: row.by_address,
    }));
    const weight = (item: (typeof items)[number]) => item.invoices.length * 2 + (item.byReference ? 4 : 0) + (item.bySiren ? 2 : 0) + (item.byAddress ? 1 : 0);
    return {
      linkable: true,
      items: items
        .filter((item) => weight(item) > 0)
        .sort((a, b) => weight(b) - weight(a) || a.debtor.localeCompare(b.debtor, 'fr'))
        .slice(0, 5),
    };
  }

  /** « Rattacher »: an e-mail without a case joins the one chosen, with its history; its sender becomes a contact when asked. */
  @Post(':id/link')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async link(@Param('id') id: string, @Body({ schema: bodies['POST /emails/:id/link'] }) { caseId, addContact }: In<'POST /emails/:id/link'>) {
    const { tx } = this.database;
    const thread = await this.thread(id);
    if (!thread.canAct) throw forbidden();
    if (thread.caseId) throw conflict('CHANGED');
    try {
      await tx.$executeRaw`SELECT app.link_email(${id}::uuid, ${caseId}::uuid)`;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      if (code === 'LG404' || code === '22P02') throw notFound();
      if (code === 'LG409') throw conflict('CHANGED');
      throw error;
    }
    // Its received messages are read again by the worker without the access code of the debtor of that case.
    await this.outbox.add({ queue: 'maintenance', name: 'linked-email-codes', payload: { conversation: id }, dedupeKey: `linked-email-codes:${id}` });
    await tx.$executeRaw`SELECT app.add_case_event(${caseId}::uuid, 'EMAIL_LINKED', 'E-mail rattaché au dossier', NULL, 'info'::event_tone, false)`;
    if (!addContact) return;
    const { counterpart } = await tx.conversation.findUniqueOrThrow({ where: { id }, select: { counterpart: true } });
    const known = await tx.caseContact.count({ where: { caseId, kind: 'EMAIL', valueNormalized: counterpart.toLowerCase(), status: { not: 'INVALID' } } });
    if (!known)
      await this.contacts.add(me(), caseId, { kind: 'EMAIL', value: counterpart, label: 'E-mail reçu', primary: false, replaces: null, source: 'DOCUMENT' });
  }

  /**
   * « Brouillon IA »: the draft of an answer to the last message received, asked to the assistant (docs/ia.md, advanced
   * model), written by the worker and shown with the message, never sent: it is inserted by a click, read and completed.
   * Only on a conversation with a case acted on (question 370); off on the server or in Paramètres › Assistant IA: 409 AI_OFF.
   */
  @Post(':id/ai-draft')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async aiDraft(@Param('id') id: string) {
    const { tx } = this.database;
    const thread = await this.thread(id);
    if (!thread.canAct) throw forbidden();
    if (!thread.caseId) throw new ApiError(422, 'NO_CASE');
    if (!(await readAiSetup(tx, this.config.NODE_ENV)) || !aiSettings(await SettingValues.read(tx), EMAIL_DRAFT_SETTING).on) throw new ApiError(409, 'AI_OFF');
    const last = await tx.exchange.findFirst({
      where: { conversationId: id, direction: 'IN' },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (!last) throw notFound();
    const by = me().userId;
    // The budget is the firm's: twenty an hour per colleague; a draft already proposed for the message, the worker does not call.
    await this.limits.take({ name: 'ai-draft', max: 20, seconds: 3600 }, by);
    await this.outbox.add({ queue: 'ai', name: 'email-draft', payload: { exchange: last.id, by } });
  }

  @Post(':id/replies')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async reply(@Param('id') id: string, @Body({ schema: bodies['POST /emails/:id/replies'] }) body: In<'POST /emails/:id/replies'>) {
    const portal = await this.portalThread(id);
    if (portal) return this.answerInPortal(id, portal.canAct, body);
    const unverified = await this.unverifiedThread(id);
    if (unverified) return this.answerUnverified(id, unverified.email, body);
    const thread = await this.thread(id);
    if (!thread.canAct) throw forbidden();
    if (body.statement && !thread.caseId) throw invalid({ statement: 'Le relevé de compte part avec le message d’un dossier.' });
    this.caps.mayOverride(body.capOverride);
    const subject = /^re\s*:/iu.test(thread.subject) ? thread.subject : `Re: ${thread.subject}`.slice(0, 300);
    await this.queue(thread.caseId, '', subject, body.text, id, body.capOverride, body.statement);
    await this.database.tx.conversation.updateMany({ where: { id }, data: { unread: false } });
    // The draft of the assistant for this message, used as it was, changed, or left aside: said in its journal, once.
    const draft = await this.lastAi(id, 'EMAIL_DRAFT');
    if (draft) {
      const proposed = emailDraftOutput.safeParse(draft.output);
      const same = proposed.success && plain(proposed.data.text) === plain(body.text);
      await this.database.tx.aiSuggestion.updateMany({
        where: { id: draft.id, decision: 'PENDING' },
        data: { decision: body.aiDraft ? (same ? 'ACCEPTED' : 'MODIFIED') : 'IGNORED' },
      });
    }
  }

  /** The last sorting or draft proposed for the last message received of a conversation, while nobody has decided on it. */
  private async lastAi(id: string, feature: 'EMAIL_TRIAGE' | 'EMAIL_DRAFT') {
    const { tx } = this.database;
    const last = await tx.exchange.findFirst({
      where: { conversationId: id, direction: 'IN' },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: { id: true, caseId: true },
    });
    if (!last?.caseId) return null;
    return tx.aiSuggestion.findFirst({
      where: { exchangeId: last.id, caseId: last.caseId, feature, outcome: 'SUGGESTED', decision: 'PENDING' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, output: true },
    });
  }

  /**
   * What the assistant proposed for the last message received: its sorting, with « Dossier rattaché » written from the case
   * itself, and the last draft asked. The category it proposes is shown only while the conversation has none of its own
   * (« Autre », never chosen by a colleague), marked as proposed; it is never recorded (docs/ia.md: the AI suggests).
   */
  private emailAi(
    rows: AiRow[],
    thread: ThreadRow,
    exchange: string,
    found: CaseRow | undefined,
    draftsOn: boolean,
  ): { category: EmailThread['category']; ai: EmailThread['ai'] } {
    // A conversation moved to another case since: what was proposed with the first case is not shown with the second.
    const own = found ? rows.filter((row) => row.exchangeId === exchange && row.caseId === thread.case_id) : [];
    const sortingRow = own.find((row) => row.feature === 'EMAIL_TRIAGE' && row.outcome === 'SUGGESTED' && row.decision !== 'REPORTED');
    const sorting = sortingRow ? emailTriageOutput.safeParse(sortingRow.output) : null;
    const lastDraft = own.find((row) => row.feature === 'EMAIL_DRAFT');
    const written = lastDraft?.outcome === 'SUGGESTED' ? emailDraftOutput.safeParse(lastDraft.output) : null;
    const draft = written?.success ? written.data.text : null;
    // Refused by a guard, or the budget spent: no other draft for this message.
    const refused = lastDraft?.outcome === 'REFUSED_BY_GUARD' || lastDraft?.outcome === 'OVER_BUDGET';
    const draftable = draftsOn && thread.can_act && found !== undefined && draft === null && !refused;
    if (!sorting?.success && draft === null && !draftable) return { category: thread.category, ai: null };
    const proposed =
      sorting?.success && !thread.recategorized && thread.category === 'OTHER' && sorting.data.category !== 'OTHER' ? sorting.data.category : null;
    return {
      category: proposed ?? thread.category,
      ai: {
        summary: sorting?.success ? sorting.data.summary : '',
        facts:
          sorting?.success && found
            ? [{ k: 'Dossier rattaché', v: `${found.debtor} · ${caseLabel(found.siret, found.reference)}` }, ...sorting.data.facts]
            : [],
        actions: sorting?.success ? sorting.data.actions : [],
        draft,
        categoryProposed: proposed !== null,
        draftable,
      },
    };
  }

  @Get(':id/forward-recipients')
  @ApiOkResponse({ standardSchema: forwardRecipients })
  async forwardRecipients(@Param('id') id: string): Promise<z.infer<typeof forwardRecipients>> {
    const thread = await this.thread(id);
    if (!thread.canAct) throw forbidden();
    return { items: await this.colleagues(id) };
  }

  /**
   * « Transférer »: the last message received in the conversation, as the page shows it, forwarded from the author's own
   * mailbox to a colleague who may read its case (`app.forward_recipients`), or to an address outside the firm (question
   * 291, 07/12/2026), with the author's note above it. Never to the debtor (an address a case knows: 422
   * `DEBTOR_ADDRESS`), never to an address of legarec.fr typed by hand (422 `NOT_OUTSIDE`: a colleague is chosen in the
   * list). No cap of contacts, the quota of the mailbox counts. The attachment is not forwarded: it stays in Legarec. Sent
   * by the worker (`staff-email`), never here; outside the firm, written to the audit log as well as to the history.
   */
  @Post(':id/forward')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async forward(@Param('id') id: string, @Body({ schema: bodies['POST /emails/:id/forward'] }) body: In<'POST /emails/:id/forward'>) {
    const { tx } = this.database;
    const thread = await this.thread(id);
    if (!thread.canAct) throw forbidden();
    let colleague: Colleague | undefined;
    const outside = body.address?.toLowerCase();
    if (outside === undefined) {
      colleague = (await this.colleagues(id)).find((item) => item.id === body.to);
      if (!colleague) throw new ApiError(422, 'NOT_A_COLLEAGUE');
    } else if (outside.endsWith('@legarec.fr')) throw new ApiError(422, 'NOT_OUTSIDE');
    const to = colleague?.address ?? outside!;
    const [conversation] = await tx.$queryRaw<{ counterpart: string; counterpart_name: string }[]>`
      SELECT counterpart::text, counterpart_name FROM conversations WHERE id = ${id}::uuid`;
    const last = await tx.exchange.findFirst({
      where: { conversationId: id, direction: 'IN' },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: { subject: true, text: true, attachmentName: true, occurredAt: true },
    });
    if (!last || !conversation) throw notFound();
    const subject = last.subject || thread.subject;
    const found = thread.caseId ? (await this.cases([thread.caseId])).get(thread.caseId) : undefined;
    const sender = conversation.counterpart_name ? `${conversation.counterpart_name} <${conversation.counterpart}>` : conversation.counterpart;
    const text = [
      ...(body.note ? [body.note, ''] : []),
      '---------- Message transféré ----------',
      `De : ${sender}`,
      `Date : ${fullDate.format(last.occurredAt)}`,
      `Objet : ${subject}`,
      ...(found ? [`Dossier : ${found.debtor} · ${caseLabel(found.siret, found.reference)}`] : []),
      ...(last.attachmentName ? [`Pièce jointe non transférée : ${last.attachmentName}, à ouvrir dans Legarec`] : []),
      '',
      last.text,
    ].join('\n');
    await this.queue(null, to, `Tr: ${subject}`.slice(0, 300), text, null, undefined, false, null, null, outside !== undefined);
    if (outside !== undefined) {
      // Who, when, for whom, from where; neither the address nor the subject (no free text in the audit).
      await this.audit.log({ action: 'EMAIL_FORWARDED_OUTSIDE', entity: thread.caseId ? { type: 'case', id: thread.caseId } : { type: 'conversation', id } });
    }
    const recipient = colleague ? colleague.name : `${outside!} (hors du cabinet)`;
    if (thread.caseId)
      await tx.$executeRaw`SELECT app.add_case_event(${thread.caseId}::uuid, 'EMAIL_FORWARDED', 'E-mail transféré', ${`À ${recipient} · Objet : ${subject}`.slice(0, 300)}, 'info'::event_tone, false)`;
  }

  private async colleagues(id: string): Promise<Colleague[]> {
    return this.database.tx.$queryRaw<Colleague[]>`SELECT id::text, name, address FROM app.forward_recipients(${id}::uuid)`;
  }

  /**
   * An answer to a message written without the access code: an e-mail from the mailbox of the manager to the address the
   * sender gave, in a new conversation, never in the space nor on a case they named. Nothing says who they are: no
   * statement, and the rules of a message outside a case (an address a case knows goes with that case, and its cap).
   */
  private async answerUnverified(id: string, email: string | null, body: In<'POST /emails/:id/replies'>) {
    if (!email) throw new ApiError(422, 'NO_ADDRESS');
    if (body.statement) throw invalid({ statement: 'Le relevé de compte part avec le message d’un dossier.' });
    this.caps.mayOverride(body.capOverride);
    await this.queue(null, email, UNVERIFIED_ANSWER, body.text, null, body.capOverride, false);
    await this.database.tx.limitedMessage.updateMany({ where: { id, readAt: null }, data: { readAt: new Date() } });
  }

  /** A message written without the access code, as whoever asks reads it (the manager alone): null otherwise. */
  private async unverifiedThread(id: string): Promise<{ email: string | null } | null> {
    if (!UUID.test(id)) return null;
    const found = await this.database.tx.limitedMessage.findUnique({ where: { id }, select: { senderEmail: true } });
    return found ? { email: found.senderEmail } : null;
  }

  /**
   * The messages written without the access code, for whoever reads them: the name and the address the sender gave, the
   * reference they named (never checked nor linked to a case), the answers sent since to that address.
   */
  private async unverifiedThreads(now: Date, words: readonly string[] = []): Promise<{ at: Date; thread: EmailThread }[]> {
    const { tx } = this.database;
    const found = words.length
      ? await tx.$queryRaw<{ id: string }[]>`
          SELECT l.id FROM limited_messages l
          WHERE true ${each(words, (word) => holds(word, sql`l.sender_name`, sql`l.sender_email::text`, sql`l.claimed_reference`, sql`l.text`))}
          ORDER BY l.created_at DESC, l.id LIMIT ${SHOWN}`
      : null;
    const rows = await tx.limitedMessage.findMany({
      where: found ? { id: { in: found.map((row) => row.id) } } : {},
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: SHOWN,
      select: { id: true, senderName: true, senderEmail: true, claimedReference: true, text: true, readAt: true, createdAt: true },
    });
    const addresses = [...new Set(rows.flatMap((row) => (row.senderEmail ? [row.senderEmail.toLowerCase()] : [])))];
    const answers = addresses.length
      ? await tx.$queryRaw<{ id: string; counterpart: string; text: string; state: string; occurred_at: Date }[]>`
          SELECT e.id, lower(e.counterpart::text) AS counterpart, e.text, e.state::text, e.occurred_at FROM exchanges e
          WHERE e.channel = 'EMAIL' AND e.direction = 'OUT' AND lower(e.counterpart::text) = ANY(${addresses}::text[]) AND e.subject = ${UNVERIFIED_ANSWER}
          ORDER BY e.occurred_at, e.id`
      : [];
    return rows.map((row) => ({
      at: row.createdAt,
      thread: {
        id: row.id,
        source: 'DEBTOR_PORTAL' as const,
        verified: false,
        category: 'OTHER' as const,
        recategorized: false,
        unread: row.readAt === null,
        from: row.senderName,
        email: row.senderEmail ?? '',
        caseId: '',
        debtor: row.senderName,
        creditor: '',
        creditorId: '',
        reference: row.claimedReference ?? '',
        due: 0,
        time: listTime(row.createdAt, now),
        date: fullDate.format(row.createdAt),
        subject: 'Message sans code d’accès',
        body: row.text,
        attachment: null,
        archived: false,
        canAct: true,
        replies: answers
          .filter((item) => row.senderEmail && item.counterpart === row.senderEmail.toLowerCase() && item.occurred_at >= row.createdAt)
          .map((item) => ({
            id: item.id,
            text: item.text,
            status: item.state === 'FAILED' ? ('FAILED' as const) : ('SENT' as const),
            when: ago(item.occurred_at, now),
          })),
        ai: null,
      },
    }));
  }

  /**
   * An answer in the space of the debtor, as from their case: no e-mail, so no mailbox, quota nor cap of contacts (an answer
   * to the debtor, read there), and no statement joined.
   */
  private async answerInPortal(caseId: string, canAct: boolean, body: In<'POST /emails/:id/replies'>) {
    if (!canAct) throw forbidden();
    if (body.statement) throw new ApiError(422, 'STATEMENT_UNAVAILABLE');
    this.caps.mayOverride(body.capOverride);
    if (body.capOverride) throw invalid({ capOverride: 'Une réponse dans l’espace paiement ne compte pas dans le plafond de contacts.' });
    if (body.text.length > PORTAL_TEXT) throw invalid({ text: `${PORTAL_TEXT} caractères au plus.` });
    await this.portal.answer(caseId, body.text);
    await this.portal.read(caseId);
  }

  /** Queued with the transaction, sent by the worker from the author's own mailbox: never twice. */
  private async queue(
    caseId: string | null,
    to: string,
    subject: string,
    text: string,
    thread: string | null,
    capOverride?: string,
    statement = false,
    documentId: string | null = null,
    creditorId: string | null = null,
    /** Forwarded outside the firm (question 291): an address a case knows is a debtor's, refused before anything else. */
    outside = false,
  ) {
    const { tx } = this.database;
    let row: { exchange: string | null; refusal: string | null } | undefined;
    try {
      [row] = await tx.$queryRaw<{ exchange: string | null; refusal: string | null }[]>`
        SELECT * FROM app.queue_staff_email(${caseId}::uuid, ${to}::citext, ${subject}, ${text}, ${thread}::uuid)`;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      if (code === 'LG404') throw notFound();
      if (code === '22023') throw new ApiError(422, 'NOT_A_CONTACT');
      throw error;
    }
    if (row?.refusal === 'QUOTA') throw new ApiError(429, 'QUOTA');
    // Without a mailbox ready at OVH, nothing can leave: never through Resend.
    if (!row?.exchange) throw conflict('NO_MAILBOX');
    if (outside) {
      // The request is taken back whole: nothing leaves.
      const [filed] = await tx.$queryRaw<{ case_id: string | null }[]>`SELECT case_id FROM exchanges WHERE id = ${row.exchange}::uuid`;
      if (filed?.case_id) throw new ApiError(422, 'DEBTOR_ADDRESS');
    }
    // The cap of e-mails of the debtor, with the reminders (question 241): beyond it, the request is taken back whole.
    await this.caps.check(row.exchange, 'EMAIL', capOverride);
    // The statement of its case, written by the worker as it leaves (question 240).
    if (statement) await tx.$executeRaw`SELECT app.attach_statement(${row.exchange}::uuid)`;
    // The PDF of an invoice or a credit note, to a contact of its creditor only (lot S, V3).
    if (documentId) {
      try {
        await tx.$executeRaw`SELECT app.attach_billing_document(${row.exchange}::uuid, ${documentId}::uuid)`;
      } catch (error) {
        const code = databaseCode(error);
        if (code === '42501') throw forbidden();
        if (code === 'LG404' || code === '22P02') throw notFound();
        if (code === '22023') throw new ApiError(422, 'NOT_A_CONTACT');
        throw error;
      }
    }
    // Filed with the creditor whose contact was picked (07/12/2026): an address of a debtor stays with its case.
    if (creditorId) {
      const [filed] = await tx.$queryRaw<{ case_id: string | null }[]>`SELECT case_id FROM exchanges WHERE id = ${row.exchange}::uuid`;
      if (!filed?.case_id)
        try {
          await tx.$executeRaw`SELECT app.link_email_creditor(${row.exchange}::uuid, ${creditorId}::uuid)`;
        } catch (error) {
          const code = databaseCode(error);
          if (code === '42501') throw forbidden();
          if (code === '22023') throw new ApiError(422, 'NOT_A_CONTACT');
          throw error;
        }
    }
    await this.outbox.add({ queue: 'staff-email', name: 'staff-email', payload: { exchangeId: row.exchange } });
    if (caseId ?? thread) {
      const [found] = await tx.$queryRaw<{ case_id: string | null }[]>`SELECT case_id FROM exchanges WHERE id = ${row.exchange}::uuid`;
      if (found?.case_id)
        await tx.$executeRaw`SELECT app.add_case_event(${found.case_id}::uuid, 'EMAIL_SENT', 'E-mail envoyé', ${`Objet : ${subject}`.slice(0, 300)}, 'info'::event_tone, false)`;
    }
  }

  /**
   * The threads of the space of the debtor: the last message of the debtor, the answers of the team written since their
   * first one. A message sent without the access code is not here: it has no case.
   */
  private async portalThreads(rows: PortalRow[], cases: Map<string, CaseRow>, now: Date): Promise<{ at: Date; thread: EmailThread }[]> {
    if (!rows.length) return [];
    const messages = await this.database.tx.portalMessage.findMany({
      where: { caseId: { in: rows.map((row) => row.case_id) } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        caseId: true,
        side: true,
        text: true,
        requestKind: true,
        requestData: true,
        createdAt: true,
        attachments: { select: { document: { select: { originalName: true } } } },
      },
    });
    return rows.flatMap((row) => {
      const found = cases.get(row.case_id);
      const own = messages.filter((message) => message.caseId === row.case_id);
      const received = own.filter((message) => message.side === 'DEBTOR');
      const last = received[received.length - 1];
      if (!found || !last) return [];
      const proof = (last.requestData as { attachmentKind?: string } | null)?.attachmentKind;
      const category = last.requestKind ? (PORTAL_CATEGORIES[last.requestKind] ?? 'OTHER') : proof && PAYMENT_PROOFS.has(proof) ? 'PAYMENT' : 'OTHER';
      return [
        {
          at: row.last_at,
          thread: {
            id: row.case_id,
            source: 'DEBTOR_PORTAL' as const,
            // Written once signed in with the access code.
            verified: true,
            category,
            recategorized: false,
            unread: row.unread,
            from: found.debtor,
            email: '',
            caseId: row.case_id,
            debtor: found.debtor,
            creditor: found.creditor,
            creditorId: found.creditor_id,
            reference: found.reference,
            siren: found.siren ?? '',
            siret: found.siret,
            due: Number(found.due),
            time: listTime(last.createdAt, now),
            date: fullDate.format(last.createdAt),
            subject: last.requestKind ? (PORTAL_SUBJECTS[last.requestKind] ?? 'Message de l’espace paiement') : 'Message de l’espace paiement',
            body: last.text,
            attachment: last.attachments[0]?.document.originalName ?? null,
            archived: false,
            canAct: row.can_act,
            replies: own
              .filter((message) => message.side === 'STAFF' && message.createdAt >= received[0]!.createdAt)
              .map((message) => ({ id: message.id, text: message.text, status: 'SENT' as const, when: ago(message.createdAt, now) })),
            ai: null,
          },
        },
      ];
    });
  }

  /** The thread of the space of the debtor of an open case, as whoever asks reads it: null when there is none. */
  private async portalThread(id: string): Promise<{ canAct: boolean } | null> {
    const [row] = await this.database.tx.$queryRaw<{ can_act: boolean }[]>`
      SELECT app.can_act_on_case(c.officer_id) AS can_act FROM cases c
      WHERE c.id = ${id}::uuid AND c.closed_on IS NULL AND EXISTS (SELECT 1 FROM portal_messages m WHERE m.case_id = c.id AND m.side = 'DEBTOR')`;
    return row ? { canAct: row.can_act } : null;
  }

  /** A conversation read by whoever asks: 404 otherwise. */
  private async thread(id: string) {
    const [row] = await this.database.tx.$queryRaw<{ case_id: string | null; subject: string; can_act: boolean }[]>`
      SELECT v.case_id, v.subject,
        CASE WHEN v.case_id IS NULL THEN app.handles_mailbox(v.mailbox_id) ELSE coalesce((SELECT app.can_act_on_case(c.officer_id) FROM cases c WHERE c.id = v.case_id), false) END AS can_act
      FROM conversations v WHERE v.id = ${id}::uuid AND v.kind = 'EMAIL'`;
    if (!row) throw notFound();
    return { caseId: row.case_id, subject: row.subject, canAct: row.can_act };
  }

  /** Read and acted on by whoever asks: 404 when not read, 403 when only read (the Director, on the cases of others). */
  private async change(id: string, data: { unread?: boolean; archivedAt?: Date | null; category?: EmailThread['category']; recategorized?: boolean }) {
    const thread = await this.thread(id);
    if (!thread.canAct) throw forbidden();
    const { count } = await this.database.tx.conversation.updateMany({ where: { id }, data });
    if (!count) throw forbidden();
  }

  /** The creditor of an invoice or a credit note, for those who read the billing: 403 for the others, 404 when unknown. */
  private async billingCreditor(documentId: string): Promise<string> {
    try {
      const [row] = await this.database.tx.$queryRaw<{ creditor: string }[]>`SELECT app.billing_creditor(${documentId}::uuid) AS creditor`;
      return row!.creditor;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      if (code === 'LG404' || code === '22P02') throw notFound();
      throw error;
    }
  }

  /** A case read and acted on by whoever asks. */
  private async actingOn(caseId: string) {
    const [row] = await this.database.tx.$queryRaw<{ creditor_id: string; can_act: boolean }[]>`
      SELECT creditor_id, app.can_act_on_case(officer_id) AS can_act FROM cases WHERE id = ${caseId}::uuid`;
    if (!row) throw notFound();
    if (!row.can_act) throw forbidden();
    return { creditorId: row.creditor_id };
  }

  /** The cases named, as whoever asks reads them. */
  private async cases(ids: string[]): Promise<Map<string, CaseRow>> {
    if (!ids.length) return new Map();
    const rows = await this.database.tx.$queryRaw<CaseRow[]>`
      SELECT c.id, c.reference, d.name AS debtor, d.siren, c.debtor_siret AS siret, k.name AS creditor, c.creditor_id, app.can_act_on_case(c.officer_id) AS can_act,
        coalesce((SELECT sum(i.principal_cents - i.principal_paid_cents) FROM case_invoices i WHERE i.case_id = c.id), 0)::bigint AS due
      FROM cases c JOIN debtors d ON d.id = c.debtor_id JOIN creditors k ON k.id = c.creditor_id
      WHERE c.id = ANY(${ids}::uuid[])`;
    return new Map(rows.map((row) => [row.id, row]));
  }
}
