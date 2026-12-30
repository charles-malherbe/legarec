import { portalLabel, REQUEST_BODIES, smsData, smsTemplates, type SmsThread } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { aiSettings } from '../../ai/ai.jobs';
import { smsDraftOutput } from '../../ai/prompts/sms-draft';
import { SMS_DRAFT_SETTING } from '../../ai/sms.jobs';
import { ActsOnCases } from '../../platform/access/access';
import { CONFIG, type Config } from '../../platform/config/config';
import { databaseCode } from '../../platform/database/codes';
import { Database } from '../../platform/database/database';
import { ApiError, conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { dayOf, daysAgo, timeOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { Ledgers } from '../payments/ledger';
import { MessageCaps } from '../reminders/message-caps';
import { smsTemplateTexts } from '../reminders/sms-reminder';
import type { StaffActor } from '../account/account.service';
import { readAiSetup } from '../settings/services';
import { SettingValues } from '../settings/values';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const me = () => currentActor() as StaffActor;
/** Conversations shown at once, the most recent first; the messages of each, the last ones. */
const SHOWN = 200;
const MESSAGES = 50;
/** What the screen says of the STOP, as the mock-up shows it. */
export const STOP_NOTICE = 'STOP : répondez STOP';
const ZONE = 'Europe/Paris';
const dayMonth = new Intl.DateTimeFormat('fr-FR', { timeZone: ZONE, day: '2-digit', month: '2-digit' });
const shortDay = new Intl.DateTimeFormat('fr-FR', { timeZone: ZONE, day: 'numeric', month: 'short' });
/** « 10:42 », « Hier 16:20 », « 20/11 18:02 ». */
const when = (date: Date, now: Date) => {
  const day = daysAgo(date, now);
  return day === 'TODAY' ? timeOf(date) : day === 'YESTERDAY' ? `Hier ${timeOf(date)}` : `${dayMonth.format(date)} ${timeOf(date)}`;
};
const listTime = (date: Date, now: Date) => {
  const day = daysAgo(date, now);
  return day === 'TODAY' ? timeOf(date) : day === 'YESTERDAY' ? 'Hier' : shortDay.format(date);
};
/** « 06 12 •• •• 48 »: never the whole number on the list. */
const masked = (phone: string) =>
  /^0[1-9][0-9]{8}$/u.test(phone) ? `${phone.slice(0, 2)} ${phone.slice(2, 4)} •• •• ${phone.slice(8)}` : `${phone.slice(0, 4)} •• •• ${phone.slice(-2)}`;
const STATES = { QUEUED: 'envoi en cours', SENT: 'envoyé', FAILED: 'non distribué', RECEIVED: '' } as const;
/** As the mock-up says it, once SMS Partner reported the delivery. */
const DELIVERED = 'distribué';
const statusOf = (status: string): SmsThread['status'] => {
  if (status === 'OVERDUE') return 'OVERDUE';
  if (status === 'PROMISE' || status === 'PLAN') return 'PROMISE';
  if (status === 'SETTLED' || status === 'LOST') return 'SETTLED';
  return 'REMINDER';
};

/** The drafts of the assistant for the last SMS received of each conversation (`ai_suggestions`), the most recent first. */
interface AiRow {
  exchangeId: string | null;
  caseId: string;
  outcome: string;
  output: unknown;
}
/** Twenty drafts an hour per colleague, as for the e-mails (question 373): the budget is the firm's. */
const DRAFTS_PER_HOUR = 20;
/** The text of an SMS, its spaces made one: the draft applied and sent as it was is the same text. */
const plain = (text: string) => text.replace(/\s+/gu, ' ').trim();

interface ThreadRow {
  id: string;
  case_id: string | null;
  counterpart: string;
  last_message_at: Date;
  unread_count: number;
  stopped: boolean;
  can_act: boolean;
  can_lift: boolean;
  debtor: string | null;
  contact: string | null;
  creditor: string | null;
  creditor_id: string | null;
  status: string | null;
  due: bigint | null;
  late: number | null;
}

/**
 * SMS of the team (lot R): the answers SMS Partner posts, filed by the worker, and the answers of the collaborators,
 * sent by the worker. PostgreSQL decides who reads and acts on each conversation: through its case, or, without one, the
 * manager alone, who links it to a case. A number that answered STOP receives nothing more.
 */
@ApiTags('sms')
@Controller('staff/sms')
@ActsOnCases()
export class SmsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(MessageCaps) private readonly caps: MessageCaps,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(Ledgers) private readonly ledgers: Ledgers,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: smsData })
  async list(): Promise<z.infer<typeof smsData>> {
    const { tx } = this.database;
    const now = new Date();
    const threads = await tx.$queryRaw<ThreadRow[]>`
      SELECT v.id, v.case_id, v.counterpart::text, v.last_message_at,
        CASE WHEN v.unread THEN (SELECT count(*)::int FROM exchanges e WHERE e.conversation_id = v.id AND e.direction = 'IN' AND e.occurred_at > coalesce(v.read_at, '-infinity')) ELSE 0 END AS unread_count,
        EXISTS (SELECT 1 FROM phone_opt_outs o WHERE o.phone = v.counterpart::text AND o.lifted_at IS NULL) AS stopped,
        CASE WHEN v.case_id IS NULL THEN app.staff_role() = 'COLLECTION_MANAGER' ELSE coalesce(app.can_act_on_case(c.officer_id), false) END AS can_act,
        coalesce(app.staff_role() IN ('COLLECTION_MANAGER', 'DIRECTOR') OR app.reads_as_delegate(NULL), false) AS can_lift,
        d.name AS debtor, nullif(btrim(c.contact_name), '') AS contact, k.name AS creditor, c.creditor_id, c.status::text AS status,
        (SELECT sum(i.principal_cents - i.principal_paid_cents) FROM case_invoices i WHERE i.case_id = c.id)::bigint AS due,
        (SELECT max(current_date - i.due_on) FROM case_invoices i WHERE i.case_id = c.id AND i.principal_cents > i.principal_paid_cents) AS late
      FROM conversations v
      LEFT JOIN cases c ON c.id = v.case_id LEFT JOIN debtors d ON d.id = c.debtor_id LEFT JOIN creditors k ON k.id = c.creditor_id
      WHERE v.kind = 'SMS'
      ORDER BY v.last_message_at DESC, v.id LIMIT ${SHOWN}`;
    const ids = threads.map((thread) => thread.id);
    const messages = ids.length
      ? await tx.$queryRaw<
          {
            id: string;
            conversation_id: string;
            direction: 'IN' | 'OUT';
            state: keyof typeof STATES;
            text: string;
            occurred_at: Date;
            delivered_at: Date | null;
            author: string | null;
          }[]
        >`
          SELECT * FROM (
            SELECT e.id, e.conversation_id, e.direction, e.state, e.text, e.occurred_at, e.delivered_at, u.first_name || ' ' || u.last_name AS author,
              row_number() OVER (PARTITION BY e.conversation_id ORDER BY e.occurred_at DESC, e.id DESC) AS position
            FROM exchanges e LEFT JOIN users u ON u.id = e.author_id
            WHERE e.conversation_id = ANY(${ids}::uuid[])
          ) m WHERE m.position <= ${MESSAGES} ORDER BY m.occurred_at, m.id`
      : [];
    // The drafts of the assistant (question 376), for the last SMS received of each conversation with a case.
    const lastReceived = new Map<string, string>();
    // Answered since (an SMS sent after it): its draft is no longer offered.
    for (const item of messages)
      if (item.direction === 'IN') lastReceived.set(item.conversation_id, item.id);
      else lastReceived.delete(item.conversation_id);
    const aiRows: AiRow[] = lastReceived.size
      ? await tx.aiSuggestion.findMany({
          where: { exchangeId: { in: [...lastReceived.values()] }, feature: 'SMS_DRAFT' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { exchangeId: true, caseId: true, outcome: true, output: true },
        })
      : [];
    const draftsOn = lastReceived.size > 0 && (await this.draftsOn());
    const actor = me();
    const [stats] =
      actor.role === 'CLAIMS_OFFICER'
        ? []
        : // The answer rate: the conversations written to in 30 days (an SMS that failed does not count) that answered
          // after the first SMS sent to them.
          await tx.$queryRaw<{ sent: number; done: number; delivered: number; written: number; answered: number; stops: number }[]>`
            WITH recent AS (
              SELECT conversation_id, direction, state, delivered_at, occurred_at FROM exchanges
              WHERE channel = 'SMS' AND occurred_at > now() - interval '30 days'
            ), written AS (
              SELECT conversation_id, min(occurred_at) AS first_sent FROM recent
              WHERE direction = 'OUT' AND state <> 'FAILED' AND conversation_id IS NOT NULL GROUP BY conversation_id
            )
            SELECT count(*) FILTER (WHERE direction = 'OUT')::int AS sent,
              count(*) FILTER (WHERE direction = 'OUT' AND (delivered_at IS NOT NULL OR state = 'FAILED'))::int AS done,
              count(*) FILTER (WHERE direction = 'OUT' AND delivered_at IS NOT NULL)::int AS delivered,
              (SELECT count(*)::int FROM written) AS written,
              (SELECT count(*)::int FROM written w WHERE EXISTS (
                SELECT 1 FROM recent r WHERE r.conversation_id = w.conversation_id AND r.direction = 'IN' AND r.occurred_at > w.first_sent
              )) AS answered,
              (SELECT count(*)::int FROM phone_opt_outs o WHERE o.lifted_at IS NULL AND o.stopped_at > now() - interval '30 days') AS stops
            FROM recent`;
    return {
      threads: threads.map((thread) => {
        const linked = thread.case_id !== null;
        return {
          id: thread.id,
          linked,
          stopped: thread.stopped,
          caseId: thread.case_id,
          name: thread.debtor ?? 'Numéro inconnu',
          contact: thread.contact ?? (linked ? (thread.debtor ?? '') : 'Numéro inconnu'),
          phone: masked(thread.counterpart),
          creditor: thread.creditor ?? 'À rattacher',
          creditorId: thread.creditor_id,
          due: linked ? Number(thread.due ?? 0) : null,
          late: thread.late && thread.late > 0 ? `${thread.late} j` : '—',
          status: thread.status ? statusOf(thread.status) : null,
          time: listTime(thread.last_message_at, now),
          unread: thread.unread_count,
          canAct: thread.can_act,
          canLift: thread.stopped && thread.can_act && thread.can_lift,
          ai: this.smsAi(aiRows, thread, lastReceived.get(thread.id), draftsOn),
          next: thread.stopped ? 'Aucun : réponse STOP' : linked ? 'Selon le scénario' : '—',
          messages: messages
            .filter((item) => item.conversation_id === thread.id)
            .map((item) => ({
              id: item.id,
              direction: item.direction,
              text: item.text,
              meta:
                item.direction === 'IN'
                  ? when(item.occurred_at, now)
                  : [when(item.occurred_at, now), item.delivered_at ? DELIVERED : STATES[item.state], item.author].filter(Boolean).join(' · '),
              automatic: null,
              failed: item.state === 'FAILED',
            })),
        };
      }),
      total: threads.length,
      // Added by the screen to the text typed, which leaves as it is: never a value between brackets.
      portalLink: portalLabel(this.config.DEBTOR_PORTAL_URL),
      stopNotice: STOP_NOTICE,
      stats: stats
        ? {
            sent: stats.sent,
            delivered: stats.done ? Math.round((stats.delivered / stats.done) * 1000) / 10 : 0,
            answerRate: stats.written ? Math.round((stats.answered / stats.written) * 1000) / 10 : 0,
            stops: stats.stops,
            stopRate: stats.sent ? Math.round((stats.stops / stats.sent) * 1000) / 10 : 0,
          }
        : null,
    };
  }

  /** « Modèle » (30/12/2026): the texts to start from, filled with the case; the colleague reads and sends one as any SMS. */
  @Get(':id/templates')
  @ApiOkResponse({ standardSchema: smsTemplates })
  async templates(@Param('id') id: string): Promise<z.infer<typeof smsTemplates>> {
    const thread = await this.thread(id);
    if (!thread.canAct) throw forbidden();
    if (!thread.caseId) return { items: [] };
    const facts = { caseId: thread.caseId, today: dayOf(new Date()), portal: this.config.DEBTOR_PORTAL_URL };
    return { items: await smsTemplateTexts(this.database.tx, this.ledgers, facts) };
  }

  @Post(':id/read')
  @HttpCode(204)
  @ApiNoContentResponse()
  async read(@Param('id') id: string) {
    const thread = await this.thread(id);
    if (!thread.canAct) throw forbidden();
    const { count } = await this.database.tx.conversation.updateMany({ where: { id }, data: { unread: false, readAt: new Date() } });
    if (!count) throw forbidden();
  }

  @Post(':id/messages')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async send(@Param('id') id: string, @Body({ schema: bodies['POST /sms/:id/messages'] }) body: In<'POST /sms/:id/messages'>) {
    const thread = await this.thread(id);
    if (!thread.canAct) throw forbidden();
    this.caps.mayOverride(body.capOverride);
    const { tx } = this.database;
    let row: { exchange: string | null; refusal: string | null } | undefined;
    try {
      [row] = await tx.$queryRaw<{ exchange: string | null; refusal: string | null }[]>`SELECT * FROM app.queue_staff_sms(${id}::uuid, ${body.text})`;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      if (code === 'LG404') throw notFound();
      throw error;
    }
    // The number answered STOP: nothing leaves for it any more.
    if (!row?.exchange) throw conflict(row?.refusal ?? 'STOPPED');
    // The cap of SMS of the debtor (question 241): beyond it, the request is taken back whole.
    await this.caps.check(row.exchange, 'SMS', body.capOverride);
    await this.outbox.add({ queue: 'sms', name: 'staff-sms', payload: { exchangeId: row.exchange } });
    if (thread.caseId) await tx.$executeRaw`SELECT app.add_case_event(${thread.caseId}::uuid, 'SMS_SENT', 'SMS envoyé', NULL, 'info'::event_tone, false)`;
    // The draft of the assistant for the SMS answered, sent as it was, changed, or left aside: said in its journal, once.
    const draft = await this.lastDraft(id);
    if (draft) {
      const proposed = smsDraftOutput.safeParse(draft.output);
      const same = proposed.success && plain(proposed.data.text) === plain(this.typed(body.text));
      await tx.aiSuggestion.updateMany({
        where: { id: draft.id, decision: 'PENDING' },
        data: { decision: body.aiDraft ? (same ? 'ACCEPTED' : 'MODIFIED') : 'IGNORED' },
      });
    }
  }

  /**
   * « Brouillon IA » (question 376): the draft of an answer to the last SMS received, asked to the assistant (docs/ia.md,
   * advanced model), written by the worker and shown with the conversation, never sent: « Appliquer » puts it in the field,
   * a colleague reads it and sends it through the confirmation. Only on a conversation with a case acted on, never to a
   * number that answered STOP; off on the server or in Paramètres › Assistant IA: 409 AI_OFF.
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
    if (!(await this.draftsOn())) throw new ApiError(409, 'AI_OFF');
    const [stop] = await tx.$queryRaw<{ stopped: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM phone_opt_outs o JOIN conversations v ON o.phone = v.counterpart::text WHERE v.id = ${id}::uuid AND o.lifted_at IS NULL) AS stopped`;
    if (stop?.stopped) throw conflict('STOPPED');
    const last = await tx.exchange.findFirst({
      where: { conversationId: id, direction: 'IN' },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (!last) throw notFound();
    // Refused by a guard, or the budget spent: no other draft for this SMS, as the screen says.
    const refused = await tx.aiSuggestion.findFirst({
      where: { exchangeId: last.id, feature: 'SMS_DRAFT' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { outcome: true },
    });
    if (refused?.outcome === 'REFUSED_BY_GUARD' || refused?.outcome === 'OVER_BUDGET') throw conflict('AI_REFUSED');
    const by = me().userId;
    await this.limits.take({ name: 'ai-sms-draft', max: DRAFTS_PER_HOUR, seconds: 3600 }, by);
    // A draft already proposed for this SMS: the worker does not call again.
    await this.outbox.add({ queue: 'ai', name: 'sms-draft', payload: { exchange: last.id, by } });
  }

  @Post(':id/link')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async link(@Param('id') id: string, @Body({ schema: bodies['POST /sms/:id/link'] }) body: In<'POST /sms/:id/link'>) {
    const thread = await this.thread(id);
    if (thread.caseId) throw conflict('CHANGED');
    try {
      await this.database.tx.$executeRaw`SELECT app.link_sms(${id}::uuid, ${body.caseId}::uuid)`;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      if (code === 'LG404') throw notFound();
      if (code === 'LG409') throw conflict('CHANGED');
      if (code === '22P02') throw notFound();
      throw error;
    }
    // Its received messages are read again by the worker without the access code of the debtor of that case (07/12/2026).
    await this.outbox.add({ queue: 'maintenance', name: 'linked-sms-codes', payload: { conversation: id }, dedupeKey: `linked-sms-codes:${id}` });
    // A line of history only where the manager acts (never on a case of the Director): a refusal would end the transaction.
    await this.database.tx.$executeRaw`
      SELECT app.add_case_event(c.id, 'SMS_LINKED', 'SMS rattaché au dossier', NULL, 'info'::event_tone, false)
      FROM cases c WHERE c.id = ${body.caseId}::uuid AND app.can_act_on_case(c.officer_id)`;
  }

  /**
   * Lifting the STOP of a number, once the debtor asked again for SMS: the manager, or the Director on a case of their own
   * (as the cap of contacts), and the Developer under the administrative delegation for the Director, on a case he acts on
   * (question 410). Who and when stay on the STOP and in the audit; a new STOP received stops the number again.
   */
  @Post(':id/stop-lift')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async liftStop(@Param('id') id: string, @Body({ schema: bodies['POST /sms/:id/stop-lift'] }) _body: In<'POST /sms/:id/stop-lift'>) {
    const thread = await this.thread(id);
    if (!thread.canAct) throw forbidden();
    const { tx } = this.database;
    let row: { lifted: boolean } | undefined;
    try {
      [row] = await tx.$queryRaw<{ lifted: boolean }[]>`SELECT app.lift_sms_stop(${id}::uuid) AS lifted`;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      if (code === 'LG404') throw notFound();
      throw error;
    }
    // No STOP in force any more: lifted meanwhile, or never given.
    if (!row?.lifted) throw conflict('CHANGED');
    if (thread.caseId)
      await tx.$executeRaw`SELECT app.add_case_event(${thread.caseId}::uuid, 'SMS_STOP_LIFTED', 'STOP levé : SMS rétablis à la demande du débiteur', NULL, 'info'::event_tone, false)`;
  }

  /** The assistant is set up on the server and « Brouillons de réponse » switched on (Paramètres › Assistant IA). */
  private async draftsOn(): Promise<boolean> {
    const { tx } = this.database;
    return (await readAiSetup(tx, this.config.NODE_ENV)) !== null && aiSettings(await SettingValues.read(tx), SMS_DRAFT_SETTING).on;
  }

  /** What the colleague typed: the SMS sent, without the link of the debtor's space and the STOP notice the screen adds. */
  private typed(text: string): string {
    let typed = plain(text);
    if (typed.endsWith(STOP_NOTICE)) typed = typed.slice(0, -STOP_NOTICE.length).trim();
    const link = portalLabel(this.config.DEBTOR_PORTAL_URL);
    if (typed.endsWith(link)) typed = typed.slice(0, -link.length).trim();
    return typed;
  }

  /** The last draft proposed for the last SMS received of a conversation, while nobody has decided on it. */
  private async lastDraft(id: string) {
    const { tx } = this.database;
    const last = await tx.exchange.findFirst({
      where: { conversationId: id, direction: 'IN' },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: { id: true, caseId: true },
    });
    if (!last?.caseId) return null;
    return tx.aiSuggestion.findFirst({
      where: { exchangeId: last.id, caseId: last.caseId, feature: 'SMS_DRAFT', outcome: 'SUGGESTED', decision: 'PENDING' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, output: true },
    });
  }

  /**
   * The draft of the assistant for the last SMS received: the last one asked, or whether one may be asked. Refused by a
   * guard or the budget spent: no other one for this SMS, which its colleague is shown. A conversation moved to another case since shows nothing.
   */
  private smsAi(rows: AiRow[], thread: ThreadRow, exchange: string | undefined, draftsOn: boolean): SmsThread['ai'] {
    if (!thread.case_id || !exchange) return null;
    const last = rows.find((row) => row.exchangeId === exchange && row.caseId === thread.case_id);
    const written = last?.outcome === 'SUGGESTED' ? smsDraftOutput.safeParse(last.output) : null;
    const draft = written?.success ? written.data.text : null;
    const refused = last?.outcome === 'REFUSED_BY_GUARD' || last?.outcome === 'OVER_BUDGET';
    const draftable = draftsOn && thread.can_act && !thread.stopped && draft === null && !refused;
    // Refused for this SMS: said by « Brouillon IA indisponible », rather than a button that goes away.
    return draft === null && !draftable && !(refused && thread.can_act) ? null : { draft, draftable };
  }

  /** A conversation read by whoever asks: 404 otherwise. */
  private async thread(id: string) {
    const [row] = await this.database.tx.$queryRaw<{ case_id: string | null; can_act: boolean }[]>`
      SELECT v.case_id,
        CASE WHEN v.case_id IS NULL THEN app.staff_role() = 'COLLECTION_MANAGER' ELSE coalesce((SELECT app.can_act_on_case(c.officer_id) FROM cases c WHERE c.id = v.case_id), false) END AS can_act
      FROM conversations v WHERE v.id = ${id}::uuid AND v.kind = 'SMS'`;
    if (!row) throw notFound();
    return { caseId: row.case_id, canAct: row.can_act };
  }
}
