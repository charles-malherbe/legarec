import { CREDITOR_REQUEST_TOPICS, creditorRequestAsked, creditorRequestSuggestion, REQUEST_BODIES, type AskedTopic } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiConflictResponse, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { aiSettings } from '../../ai/ai.jobs';
import { CREDITOR_REQUEST_FEATURE } from '../../ai/creditor-request.jobs';
import { creditorRequestDraft } from '../../ai/prompts/creditor-request';
import { ActsOnCases } from '../../platform/access/access';
import { CONFIG, type Config } from '../../platform/config/config';
import { databaseCode } from '../../platform/database/codes';
import { Database, type Transaction } from '../../platform/database/database';
import { ApiError, conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import { readAiSetup } from '../settings/services';
import { SettingValues } from '../settings/values';

type AskBody = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/:id/creditor-requests']>;
type DraftBody = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/:id/creditor-requests/ai-draft']>;
type CancelBody = z.infer<(typeof REQUEST_BODIES)['staff']['PUT /cases/:id/creditor-requests/:requestId/cancel']>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** As the drafts of the e-mails and of the SMS (question 373): the budget is the firm's. */
const DRAFTS_PER_HOUR = 20;
/** A text, its spaces made one: the draft applied and sent as it was is the same text. */
const plain = (text: string) => text.replace(/\s+/gu, ' ').trim();

/** The accounts of the creditor's space told of a request: active, in a space open. As `app.ask_creditor` counts them. */
export async function creditorAccountsOf(tx: Transaction, creditorId: string): Promise<number> {
  return tx.user.count({ where: { creditorId, role: 'CREDITOR', status: 'ACTIVE', creditor: { portalEnabled: true } } });
}

/**
 * The main contact of a creditor, with an address: asked by e-mail when the space has no active account (question 351).
 * As `app.ask_creditor` finds it.
 */
export async function creditorContactOf(tx: Transaction, creditorId: string): Promise<{ id: string; name: string; email: string } | null> {
  const found = await tx.creditorContact.findFirst({ where: { creditorId, isMain: true }, select: { id: true, name: true, email: true } });
  return found && found.email.trim() ? found : null;
}

/**
 * Asks the creditor of a case (`app.ask_creditor`): the request waits in « Demandes », each active account of the space is
 * told by an e-mail of the outbox, and the history says « Demande au créancier », then `detail` (the topic by default).
 * Without any active account, with `accounts` 0 and the main contact the confirmation named, the request itself leaves by
 * e-mail to that contact (question 351). A case closed since, a space or a contact other than the confirmation said: 409,
 * nothing asked. From the case (« Demander au créancier ») and from the sheet of a dispute (« Demander l'avis du créancier »).
 */
export async function askCreditor(
  tx: Transaction,
  outbox: Outbox,
  request: { caseId: string; topic: AskedTopic; text: string; accounts: number; contact?: string; detail?: string },
): Promise<void> {
  type Asked = { outcome: string; asked: string | null; recipients: string[] | null; channel: string | null };
  let asked: Asked | undefined;
  try {
    [asked] = await tx.$queryRaw<Asked[]>`
      SELECT * FROM app.ask_creditor(${request.caseId}::uuid, ${request.topic}::creditor_request_topic, ${request.text}, ${request.accounts}::integer,
        ${request.contact ?? null}::uuid)`;
  } catch (error) {
    if (databaseCode(error) === '42501') throw forbidden();
    // A contact that is not one: not the one the creditor has.
    if (databaseCode(error) === '22P02') throw conflict('CHANGED');
    throw error;
  }
  if (asked?.outcome === 'CASE_CLOSED' || asked?.outcome === 'NO_CREDITOR_ACCOUNT' || asked?.outcome === 'NO_CREDITOR_CONTACT') throw conflict(asked.outcome);
  if (asked?.outcome !== 'ASKED' || !asked.asked || !asked.recipients?.length) throw conflict('CHANGED');
  const byEmail = asked.channel === 'EMAIL';
  for (const recipient of asked.recipients)
    await outbox.add(
      byEmail
        ? { queue: 'email', name: 'creditor-request-contact', payload: { request: asked.asked, case: request.caseId, contact: recipient } }
        : { queue: 'email', name: 'creditor-request', payload: { request: asked.asked, case: request.caseId, recipient } },
    );
  const topic = request.detail ?? CREDITOR_REQUEST_TOPICS[request.topic];
  const detail = byEmail ? `${topic} · par e-mail au contact principal du créancier` : topic;
  await tx.$executeRaw`SELECT app.add_case_event(${request.caseId}::uuid, 'CREDITOR_REQUEST', 'Demande au créancier', ${detail}, 'info'::event_tone, false)`;
}

/** The requests of a case, as the team reads them: open ones first, then those answered, the latest first. */
export async function creditorRequestsOf(tx: Transaction, caseId: string) {
  const person = { select: { firstName: true, lastName: true } } as const;
  const found = await tx.creditorRequest.findMany({
    where: { caseId, state: { in: ['OPEN', 'ANSWERED'] } },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: {
      id: true,
      topic: true,
      text: true,
      state: true,
      answer: true,
      answeredAt: true,
      createdAt: true,
      channel: true,
      author: person,
      answerer: person,
      _count: { select: { attachments: true } },
    },
  });
  const name = (who: { firstName: string; lastName: string } | null) => (who ? `${who.firstName} ${who.lastName}` : 'Le créancier');
  // Asked by the application when a letter came back (question 340): nobody's name.
  const asker = (who: { firstName: string; lastName: string } | null) => (who ? `${who.firstName} ${who.lastName}` : null);
  return found
    .toSorted((a, b) => Number(a.state === 'ANSWERED') - Number(b.state === 'ANSWERED'))
    .map((item) => ({
      id: item.id,
      topic: item.topic,
      text: item.text,
      author: asker(item.author),
      askedOn: dayOf(item.createdAt),
      state: item.state as 'OPEN' | 'ANSWERED',
      channel: item.channel,
      answer:
        item.state === 'ANSWERED' && item.answer && item.answeredAt
          ? { text: item.answer, author: name(item.answerer), on: dayOf(item.answeredAt), files: item._count.attachments }
          : null,
    }));
}

/**
 * « Demander au créancier » from the case (lot T, then « Demandes », 07/12/2026): a missing attachment, an agreement on a
 * plan, another question. The request waits in the tab « Demandes » of the creditor's space, where the creditor answers it;
 * each active account of that space is told by an e-mail that says nothing of the case. The formal agreement on a long plan
 * stays in the space too (Échéanciers en attente).
 */
@ApiTags('cases')
@Controller('staff/cases/:id/creditor-requests')
export class CreditorRequestsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Post()
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async ask(@Param('id') id: string, @Body({ schema: REQUEST_BODIES.staff['POST /cases/:id/creditor-requests'] }) body: AskBody) {
    const { tx } = this.database;
    const found = await this.writable(id);
    await askCreditor(tx, this.outbox, { caseId: found.id, topic: body.topic, text: body.text, accounts: body.accounts, contact: body.contact });
    if (body.draft) await this.decided(found.id, body.draft, body.text);
  }

  /** The case, known to the caller (404 otherwise) and theirs to act on (403 otherwise). */
  private async writable(id: string): Promise<{ id: string; creditorId: string; closed: boolean }> {
    const { tx } = this.database;
    const found = await tx.case.findFirst({ where: { id }, select: { id: true, creditorId: true, officerId: true, closedOn: true } });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.officerId}::uuid) AS may`;
    if (row?.may !== true) throw forbidden();
    return { id: found.id, creditorId: found.creditorId, closed: found.closedOn !== null };
  }

  /** The draft of the assistant sent as it was, changed, or left aside: said in its journal, once. An unknown one says nothing. */
  private async decided(caseId: string, draft: { id: string; applied: boolean }, text: string): Promise<void> {
    if (!UUID.test(draft.id)) return;
    const { tx } = this.database;
    const where = { askId: draft.id, caseId, outcome: 'SUGGESTED', decision: 'PENDING' } as const;
    const found = await tx.aiSuggestion.findFirst({ where, select: { output: true } });
    if (!found) return;
    const proposed = creditorRequestDraft.safeParse(found.output);
    const same = proposed.success && plain(proposed.data.text) === plain(text);
    await tx.aiSuggestion.updateMany({ where, data: { decision: !draft.applied ? 'IGNORED' : same ? 'ACCEPTED' : 'MODIFIED' } });
  }

  /**
   * « Rédiger avec l'IA » (22/12/2026): the note is kept until the worker reads it; the task carries identifiers only. 409
   * AI_OFF when the assistant is off; twenty an hour per colleague. Asking again forgets one's previous note.
   */
  @Post('ai-draft')
  @ActsOnCases()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: creditorRequestAsked })
  @ApiConflictResponse({ description: 'AI_OFF, CASE_CLOSED' })
  async askDraft(
    @Param('id') id: string,
    @Body({ schema: REQUEST_BODIES.staff['POST /cases/:id/creditor-requests/ai-draft'] }) { topic, note }: DraftBody,
  ): Promise<{ id: string }> {
    const { tx } = this.database;
    const found = await this.writable(id);
    if (found.closed) throw conflict('CASE_CLOSED');
    const on = !!(await readAiSetup(tx, this.config.NODE_ENV)) && aiSettings(await SettingValues.read(tx), CREDITOR_REQUEST_FEATURE).on;
    if (!on) throw new ApiError(409, 'AI_OFF');
    const by = (currentActor() as { userId: string }).userId;
    await this.limits.take({ name: 'ai-creditor-request', max: DRAFTS_PER_HOUR, seconds: 3600 }, by);
    await tx.creditorRequestAsk.deleteMany({});
    const made = await tx.creditorRequestAsk.create({ data: { caseId: found.id, creditorId: found.creditorId, topic, note }, select: { id: true } });
    await this.outbox.add({ queue: 'ai', name: 'creditor-request-draft', payload: { ask: made.id, by } });
    return made;
  }

  /** The draft asked: waiting while the note is there, then what the worker wrote. */
  @Get('ai-draft/:askId')
  @ActsOnCases()
  @ApiOkResponse({ standardSchema: creditorRequestSuggestion })
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  async draft(@Param('id') id: string, @Param('askId') askId: string): Promise<z.infer<typeof creditorRequestSuggestion>> {
    const { tx } = this.database;
    const found = await this.writable(id);
    if (!UUID.test(askId)) throw notFound();
    const last = await tx.aiSuggestion.findFirst({ where: { askId, caseId: found.id }, select: { outcome: true, output: true } });
    if (!last) {
      if ((await tx.creditorRequestAsk.count({ where: { id: askId, caseId: found.id } })) === 1) return { waiting: true, last: null };
      throw notFound();
    }
    const parsed = creditorRequestDraft.safeParse(last.output);
    return { waiting: false, last: { outcome: last.outcome, text: last.outcome === 'SUGGESTED' && parsed.success ? parsed.data.text : null } };
  }

  /**
   * « Annuler la demande », confirmed first on the case (question 353). `cancelled` false puts it back to wait: no screen
   * asks it any more. A request sent by e-mail is withdrawn from the case; the e-mail gone is not called back.
   */
  @Put(':requestId/cancel')
  @ActsOnCases()
  @HttpCode(204)
  @ApiNoContentResponse()
  async cancel(
    @Param('id') id: string,
    @Param('requestId') requestId: string,
    @Body({ schema: REQUEST_BODIES.staff['PUT /cases/:id/creditor-requests/:requestId/cancel'] }) body: CancelBody,
  ) {
    const { tx } = this.database;
    const found = await tx.creditorRequest.findFirst({ where: { id: requestId, caseId: id }, select: { id: true, case: { select: { officerId: true } } } });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.case.officerId}::uuid) AS may`;
    if (row?.may !== true) throw forbidden();
    let done: { outcome: string } | undefined;
    try {
      [done] = await tx.$queryRaw<{ outcome: string }[]>`SELECT app.cancel_creditor_request(${found.id}::uuid, ${body.cancelled}) AS outcome`;
    } catch (error) {
      if (databaseCode(error) === '42501') throw forbidden();
      throw error;
    }
    if (done?.outcome === 'CASE_CLOSED') throw conflict('CASE_CLOSED');
    if (done?.outcome !== 'DONE') throw conflict('CHANGED');
  }
}
