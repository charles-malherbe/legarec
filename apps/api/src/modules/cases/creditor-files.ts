import { creditorFileAsked, creditorFileFailure, creditorFileState, REQUEST_BODIES, type CreditorFileState } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { ActsOnCases } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import type { StaffActor } from './cases.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
/** Chromium writes each one: a few dozen an hour for an account, never hundreds. */
const CREDITOR_FILES: RateLimit = { name: 'creditor-files', max: 60, seconds: 3_600 };

/** What the chosen comments say, in one print: the worker compares it before writing anything. */
export const commentsDigest = (comments: readonly { id: string; text: string }[]): string =>
  createHash('sha256')
    .update(JSON.stringify(comments.map(({ id, text }) => [id, text]).toSorted(([a], [b]) => (a! < b! ? -1 : 1))))
    .digest('hex');

/**
 * « Dossier remis au créancier » (question 485, 18/12/2026): asked by whoever acts on the case, written by the worker
 * (`creditor-file-pdf`) and filed among the documents of the case, unshared. The internal comments stay out unless each is
 * chosen here; the creditor reads the PDF only once it is shared, never the comments themselves.
 */
@ApiTags('cases')
@Controller('staff/cases/:id/creditor-files')
export class CreditorFilesController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  @Post()
  @ActsOnCases()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: creditorFileAsked })
  async ask(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /cases/:id/creditor-files'] }) { comments }: In<'POST /cases/:id/creditor-files'>,
  ): Promise<{ id: string }> {
    const { tx } = this.database;
    const found = await tx.case.findFirst({ where: { id }, select: { id: true, creditorId: true, officerId: true, anonymizedAt: true } });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.officerId}::uuid) AS may`;
    if (!row?.may) throw forbidden();
    if (found.anonymizedAt) throw conflict('CHANGED');
    await this.limits.take(CREDITOR_FILES, (currentActor() as StaffActor).userId);
    const chosen = comments.length
      ? await tx.caseComment.findMany({
          where: { id: { in: comments.map((comment) => comment.id) }, caseId: found.id, deletedAt: null },
          select: { id: true, text: true, editedAt: true },
        })
      : [];
    // Each as it was read on the screen: of this case, neither deleted nor changed since.
    const shown = new Map(comments.map((comment) => [comment.id, comment.editedAt && Date.parse(comment.editedAt)]));
    if (chosen.length !== comments.length || chosen.some((comment) => (comment.editedAt?.getTime() ?? null) !== shown.get(comment.id)))
      throw conflict('CHANGED');
    const made = await tx.creditorFile.create({
      data: { caseId: found.id, creditorId: found.creditorId, commentIds: chosen.map((comment) => comment.id), commentsDigest: commentsDigest(chosen) },
      select: { id: true },
    });
    const count = chosen.length;
    const detail = count === 0 ? 'Sans commentaire interne' : `Avec ${count} ${count > 1 ? 'commentaires internes' : 'commentaire interne'}`;
    await tx.$executeRaw`SELECT app.add_case_event(${found.id}::uuid, 'CREDITOR_FILE_ASKED', 'Préparation du dossier pour le créancier', ${detail}, 'info'::event_tone, false)`;
    await this.audit.log({ action: 'CREDITOR_FILE_ASKED', entity: { type: 'case', id: found.id }, params: { count } });
    await this.outbox.add({ queue: 'pdf', name: 'creditor-file-pdf', payload: { file: made.id } });
    return made;
  }

  /** Where it stands: written in a few seconds, then found among the documents of the case. */
  @Get(':fileId')
  @ActsOnCases()
  @ApiOkResponse({ standardSchema: creditorFileState })
  async state(@Param('id') id: string, @Param('fileId') fileId: string): Promise<CreditorFileState> {
    const found = await this.database.tx.creditorFile.findFirst({
      where: { id: fileId, caseId: id },
      select: { status: true, failure: true, documentId: true },
    });
    if (!found) throw notFound();
    return {
      status: creditorFileState.shape.status.parse(found.status),
      failure: found.failure === null ? null : creditorFileFailure.parse(found.failure),
      documentId: found.documentId,
    };
  }
}
