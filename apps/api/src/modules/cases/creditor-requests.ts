import { CREDITOR_REQUEST_TOPICS, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { databaseCode } from '../../platform/database/codes';
import { Database, type Transaction } from '../../platform/database/database';
import { ApiError, conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { Commits } from '../../platform/http/transaction.interceptor';
import { Outbox } from '../../platform/queue/outbox';

type Body = z.infer<(typeof REQUEST_BODIES)['staff']['POST /cases/:id/creditor-requests']>;

/** The contact of the creditor a request goes to: the main one, or the first one recorded. */
export async function creditorContactOf(tx: Transaction, creditorId: string): Promise<{ name: string; email: string } | null> {
  const found = await tx.creditorContact.findFirst({
    where: { creditorId },
    orderBy: [{ isMain: 'desc' }, { createdAt: 'asc' }],
    select: { name: true, email: true },
  });
  return found ? { name: found.name, email: found.email } : null;
}

/**
 * « Demander au créancier » from the case (lot T): a missing attachment, an agreement on a plan, another question. The
 * portal has no messaging (question 162): the request leaves as an e-mail of the colleague, from their OVH mailbox, to the
 * main contact of the creditor of the case, as any message of E-mails, and the history of the case says so. The formal
 * agreement on a long plan stays in the portal (Échéanciers en attente).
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
  async ask(@Param('id') id: string, @Body({ schema: REQUEST_BODIES.staff['POST /cases/:id/creditor-requests'] }) body: Body) {
    const { tx } = this.database;
    const found = await tx.case.findFirst({
      where: { id },
      select: { id: true, reference: true, creditorId: true, officerId: true, closedOn: true, anonymizedAt: true, debtor: { select: { name: true } } },
    });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.officerId}::uuid) AS may`;
    if (row?.may !== true) throw forbidden();
    if (found.closedOn || found.anonymizedAt) throw conflict('CASE_CLOSED');
    const contact = await creditorContactOf(tx, found.creditorId);
    if (!contact) throw conflict('NO_CREDITOR_CONTACT');
    // The address of the confirmation: another main contact since, nothing leaves.
    if (contact.email.toLowerCase() !== body.to.trim().toLowerCase()) throw conflict('CHANGED');
    const topic = CREDITOR_REQUEST_TOPICS[body.topic];
    const subject = `Dossier ${found.reference} : ${topic.toLowerCase()}`;
    const text = [`Dossier ${found.reference} · ${found.debtor.name}`, `Demande : ${topic}`, body.text.trim()].join('\n\n');
    let queued: { exchange: string | null; refusal: string | null } | undefined;
    try {
      // Outside the case on purpose: a case only writes to the contacts of its debtor.
      [queued] = await tx.$queryRaw<{ exchange: string | null; refusal: string | null }[]>`
        SELECT * FROM app.queue_staff_email(NULL::uuid, ${contact.email}::citext, ${subject}, ${text}, NULL::uuid)`;
    } catch (error) {
      const code = databaseCode(error);
      if (code === '42501') throw forbidden();
      throw error;
    }
    if (queued?.refusal === 'QUOTA') throw new ApiError(429, 'QUOTA');
    // Without a mailbox ready at OVH, nothing can leave: never through Resend.
    if (!queued?.exchange) throw conflict('NO_MAILBOX');
    await this.outbox.add({ queue: 'staff-email', name: 'staff-email', payload: { exchangeId: queued.exchange } });
    await tx.$executeRaw`SELECT app.add_case_event(${found.id}::uuid, 'CREDITOR_REQUEST', 'Demande au créancier', ${topic}, 'info'::event_tone, false)`;
  }
}
