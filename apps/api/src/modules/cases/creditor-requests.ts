import { CREDITOR_REQUEST_TOPICS, REQUEST_BODIES, type AskedTopic } from '@legarec/contracts';
import { Body, Controller, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { databaseCode } from '../../platform/database/codes';
import { Database, type Transaction } from '../../platform/database/database';
import { conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { Commits } from '../../platform/http/transaction.interceptor';
import { Outbox } from '../../platform/queue/outbox';

type AskBody = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/:id/creditor-requests']>;
type CancelBody = z.infer<(typeof REQUEST_BODIES)['staff']['PUT /cases/:id/creditor-requests/:requestId/cancel']>;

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
  ) {}

  @Post()
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async ask(@Param('id') id: string, @Body({ schema: REQUEST_BODIES.staff['POST /cases/:id/creditor-requests'] }) body: AskBody) {
    const { tx } = this.database;
    const found = await tx.case.findFirst({ where: { id }, select: { id: true, officerId: true } });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.officerId}::uuid) AS may`;
    if (row?.may !== true) throw forbidden();
    await askCreditor(tx, this.outbox, { caseId: found.id, topic: body.topic, text: body.text, accounts: body.accounts, contact: body.contact });
  }

  /**
   * « Annuler la demande », confirmed first on the case (question 353). `cancelled` false puts it back to wait: no screen
   * asks it any more. A request sent by e-mail is withdrawn from the case; the e-mail gone is not called back.
   */
  @Put(':requestId/cancel')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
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
