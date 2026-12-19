import { caseComments, REQUEST_BODIES, type CaseComments } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsOnCases, StaffOrDelegate } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import type { StaffActor } from './cases.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
/** Whoever reads the case reads its comments: the team, and the Developer for the Director (question 275). */
const ReadsCases = () => StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER');
/** The comments of a case shown at most: far beyond what a case gathers. */
const SHOWN = 500;
const person = { select: { firstName: true, lastName: true } } as const;
const nameOf = (who: { firstName: string; lastName: string } | null) => (who ? `${who.firstName} ${who.lastName}`.trim() : null);

/**
 * « Commentaires » of a case (17/12/2026): internal comments on the debtor in general, or on one invoice of the case.
 * PostgreSQL decides (case_comments): read with the case, written on a case one acts on, changed by its author alone.
 * Nothing here reaches the debtor, an e-mail, an export or the AI; the
 * creditor reads only those chosen one by one for the file prepared for it (question 485, `creditor-files.ts`). The history says that a comment
 * was written, never what it says; the audit notes each change, without its text.
 */
@ApiTags('cases')
@Controller('staff/cases/:id/comments')
export class CaseCommentsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  @Get()
  @ReadsCases()
  @ApiOkResponse({ standardSchema: caseComments })
  async list(@Param('id') id: string): Promise<CaseComments> {
    const { tx } = this.database;
    const found = await this.caseOf(id);
    const me = (currentActor() as StaffActor).userId;
    const [colleagues, invoices, items] = await Promise.all([
      this.colleaguesOf(found.id),
      tx.caseInvoice.findMany({ where: { caseId: found.id }, orderBy: [{ issuedOn: 'asc' }, { number: 'asc' }], select: { id: true, number: true } }),
      tx.caseComment.findMany({
        where: { caseId: found.id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: SHOWN,
        select: {
          id: true,
          invoiceId: true,
          text: true,
          authorId: true,
          createdAt: true,
          editedAt: true,
          invoice: { select: { number: true } },
          author: person,
          onBehalfOf: person,
        },
      }),
    ]);
    return {
      canWrite: found.canAct,
      invoices,
      colleagues: colleagues.map(({ id: colleague, name }) => ({ id: colleague, name })),
      items: items.map((item) => ({
        id: item.id,
        invoiceId: item.invoiceId,
        invoiceNumber: item.invoice?.number ?? null,
        text: item.text,
        author: nameOf(item.author) ?? '',
        onBehalfOf: nameOf(item.onBehalfOf),
        createdAt: item.createdAt.toISOString(),
        editedAt: item.editedAt?.toISOString() ?? null,
        mine: found.canAct && item.authorId === me,
      })),
    };
  }

  @Post()
  @ActsOnCases()
  @Commits()
  @ApiCreatedResponse({ description: 'Identifiant du commentaire.' })
  async add(@Param('id') id: string, @Body({ schema: bodies['POST /cases/:id/comments'] }) body: In<'POST /cases/:id/comments'>): Promise<{ id: string }> {
    const { tx } = this.database;
    const found = await this.caseOf(id);
    if (!found.canAct) throw forbidden();
    let number: string | null = null;
    if (body.invoiceId) {
      const invoice = await tx.caseInvoice.findFirst({ where: { id: body.invoiceId, caseId: found.id }, select: { number: true } });
      // Another case's invoice, or one gone since the form was shown.
      if (!invoice) throw conflict('CHANGED');
      number = invoice.number;
    }
    const { id: made } = await tx.caseComment.create({
      data: { caseId: found.id, creditorId: found.creditorId, invoiceId: body.invoiceId, text: body.text },
      select: { id: true },
    });
    const about = number ? `Sur la facture ${number}` : 'Sur le débiteur';
    await tx.$executeRaw`SELECT app.add_case_event(${found.id}::uuid, 'CASE_COMMENT', 'Commentaire interne', ${about}, 'info'::event_tone, false)`;
    await this.audit.log({ action: 'CASE_COMMENT_ADDED', entity: { type: 'case', id: found.id } });
    await this.tell(found.id, body.mentions, body.text);
    return { id: made };
  }

  /** « Modifier » of one's own comment: the text only. */
  @Put(':commentId')
  @ActsOnCases()
  @HttpCode(204)
  @ApiNoContentResponse()
  async change(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body({ schema: bodies['PUT /cases/:id/comments/:commentId'] }) body: In<'PUT /cases/:id/comments/:commentId'>,
  ) {
    const comment = await this.ownComment(id, commentId);
    if (comment.deletedAt) throw conflict('CHANGED');
    if (comment.text === body.text) return;
    await this.database.tx.caseComment.update({ where: { id: comment.id }, data: { text: body.text, editedAt: new Date() } });
    await this.audit.log({ action: 'CASE_COMMENT_CHANGED', entity: { type: 'case', id: comment.caseId } });
    // Only who is newly cited is told: a colleague already named before the change has had their notice.
    await this.tell(comment.caseId, body.mentions, body.text, comment.text);
  }

  /** « Supprimer » of one's own comment, and the « Annuler » of its toast (`deleted` false). */
  @Put(':commentId/deleted')
  @ActsOnCases()
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(
    @Param('id') id: string,
    @Param('commentId') commentId: string,
    @Body({ schema: bodies['PUT /cases/:id/comments/:commentId/deleted'] }) { deleted }: In<'PUT /cases/:id/comments/:commentId/deleted'>,
  ) {
    const comment = await this.ownComment(id, commentId);
    if ((comment.deletedAt !== null) === deleted) throw conflict('CHANGED');
    await this.database.tx.caseComment.update({ where: { id: comment.id }, data: { deletedAt: deleted ? new Date() : null } });
    await this.audit.log({ action: deleted ? 'CASE_COMMENT_DELETED' : 'CASE_COMMENT_RESTORED', entity: { type: 'case', id: comment.caseId } });
  }

  /** Who may be cited on the case (`app.case_colleagues`): nobody for who does not act on it. */
  private async colleaguesOf(caseId: string): Promise<{ id: string; name: string }[]> {
    const rows = await this.database.tx.$queryRaw<{ id: string; first_name: string; last_name: string }[]>`
      SELECT id, first_name, last_name FROM app.case_colleagues(${caseId}::uuid)`;
    return rows.map((row) => ({ id: row.id, name: `${row.first_name} ${row.last_name}`.trim() }));
  }

  /**
   * The notice of the colleagues cited with « @ »: those whose name is in the text, and was not in `before` (a change). PostgreSQL
   * leaves out whoever may not be cited.
   */
  private async tell(caseId: string, mentions: string[] | undefined, text: string, before?: string) {
    if (!mentions?.length) return;
    const named = (await this.colleaguesOf(caseId)).filter(
      (colleague) => mentions.includes(colleague.id) && text.includes(`@${colleague.name}`) && !before?.includes(`@${colleague.name}`),
    );
    if (named.length === 0) return;
    const ids = named.map((colleague) => colleague.id);
    await this.database.tx.$executeRaw`SELECT app.tell_comment_mention(${caseId}::uuid, ${ids}::uuid[])`;
  }

  /** The case as the reader sees it, and whether they act on it; a case they do not read is not found. */
  private async caseOf(id: string) {
    const { tx } = this.database;
    const found = await tx.case.findFirst({ where: { id }, select: { id: true, creditorId: true, officerId: true } });
    if (!found) throw notFound();
    const [row] = await tx.$queryRaw<{ may: boolean }[]>`SELECT app.can_act_on_case(${found.officerId}::uuid) AS may`;
    return { ...found, canAct: row?.may === true };
  }

  /** A comment of the case one acts on, written by oneself; another's is refused, as PostgreSQL would. */
  private async ownComment(id: string, commentId: string) {
    const found = await this.caseOf(id);
    const comment = await this.database.tx.caseComment.findFirst({
      where: { id: commentId, caseId: found.id },
      select: { id: true, caseId: true, authorId: true, text: true, deletedAt: true },
    });
    if (!comment) throw notFound();
    if (!found.canAct || comment.authorId !== (currentActor() as StaffActor).userId) throw forbidden();
    return comment;
  }
}
