import { CREDITOR_REQUEST_TOPICS, portalRequests, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Partner } from '../../platform/access/access';
import { Database } from '../../platform/database/database';
import { conflict } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { Commits } from '../../platform/http/transaction.interceptor';
import { shownName } from './portal.service';

type Answer = z.infer<(typeof REQUEST_BODIES)['partner']['POST /portal/requests/:id/answer']>;

/**
 * « Demandes » of partenaires.legarec.fr (07/12/2026): what the firm asks this creditor from its cases, and its answers.
 * PostgreSQL gives it its own requests only, and none cancelled; nothing else is written here (question 162).
 */
@ApiTags('partner')
@Controller('partner/portal/requests')
export class PortalRequestsController {
  constructor(@Inject(Database) private readonly database: Database) {}

  /** Open ones first, then those answered, the latest first. */
  @Get()
  @Partner()
  @ApiOkResponse({ standardSchema: portalRequests })
  async list(): Promise<z.infer<typeof portalRequests>> {
    const found = await this.database.tx.creditorRequest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        topic: true,
        text: true,
        state: true,
        answer: true,
        answeredAt: true,
        createdAt: true,
        case: { select: { reference: true, closedOn: true, anonymizedAt: true, depositedName: true, debtor: { select: { name: true } } } },
        _count: { select: { attachments: true } },
      },
    });
    return {
      items: found
        .filter((item) => item.state !== 'CANCELLED')
        .toSorted((a, b) => Number(a.state === 'ANSWERED') - Number(b.state === 'ANSWERED'))
        .map((item) => ({
          id: item.id,
          reference: item.case.reference,
          debtor: shownName(item.case),
          topic: item.topic,
          text: item.text,
          askedOn: dayOf(item.createdAt),
          state: item.state === 'ANSWERED' ? ('ANSWERED' as const) : ('OPEN' as const),
          closed: item.case.closedOn !== null || item.case.anonymizedAt !== null,
          answer:
            item.state === 'ANSWERED' && item.answer && item.answeredAt
              ? { text: item.answer, on: dayOf(item.answeredAt), files: item._count.attachments }
              : null,
        })),
    };
  }

  /**
   * The answer, with the files sent before (`POST /partner/portal/attachments`, analysed by ClamAV): told to the colleague
   * of the case, or to the collection manager for a case without one, and written in its history.
   */
  @Post(':id/answer')
  @Partner()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async answer(@Param('id') id: string, @Body({ schema: REQUEST_BODIES.partner['POST /portal/requests/:id/answer'] }) body: Answer) {
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<{ outcome: string }[]>`
      SELECT app.answer_creditor_request(${id}::uuid, ${body.text}, ${body.attachments}::uuid[]) AS outcome`;
    if (row?.outcome === 'CASE_CLOSED') throw conflict('CASE_CLOSED');
    // Answered or cancelled meanwhile, or a file that is not one of its own waiting: nothing is recorded.
    if (row?.outcome !== 'ANSWERED') throw conflict('CHANGED');
    const asked = await tx.creditorRequest.findFirst({ where: { id }, select: { caseId: true, topic: true } });
    if (asked)
      await tx.$executeRaw`SELECT app.add_case_event(${asked.caseId}::uuid, 'CREDITOR_ANSWER', 'Réponse du créancier', ${CREDITOR_REQUEST_TOPICS[asked.topic]}, 'info'::event_tone, false)`;
  }
}
