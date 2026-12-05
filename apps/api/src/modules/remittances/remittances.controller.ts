import {
  REQUEST_BODIES,
  remittanceBatch,
  remittanceBatches,
  remittanceClawbacks,
  remittanceDraft,
  remittanceLines,
  statementPdfAsked,
  type RemittanceClawback,
  type RemittanceLine,
  type RemittanceRow,
  type RemittanceState,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, StreamableFile } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { StaffOrDelegate } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { forbidden, notFound } from '../../platform/errors/api-error';
import { currentActor } from '../../platform/http/context';
import { dayOf } from '../../platform/format';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import { Outbox } from '../../platform/queue/outbox';
import type { StaffActor } from '../cases/cases.service';
import { askStatementPdf, STATEMENT_PDFS, takeStatementPdf } from '../partners/statement-pdf';
import { SettingValues } from '../settings/values';
import { keptFirm } from './firm';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
interface Row {
  creditor_id: string;
  creditor: string;
  state: RemittanceState;
  payments: number;
  collected_cents: bigint;
  fee_net_cents: bigint;
  fee_vat_cents: bigint;
  to_pay_cents: bigint;
  bank_account_id: string | null;
  account: string | null;
  invoice?: string | null;
  reason?: string | null;
  credit_cents: bigint;
  clawback_cents: bigint;
}
const rowOf = (row: Row): RemittanceRow => ({
  creditorId: row.creditor_id,
  creditor: row.creditor,
  state: row.state,
  payments: row.payments,
  collected: Number(row.collected_cents),
  feesNet: Number(row.fee_net_cents),
  feesVat: Number(row.fee_vat_cents),
  feesGross: Number(row.fee_net_cents + row.fee_vat_cents),
  credits: Number(row.credit_cents),
  clawbacks: Number(row.clawback_cents),
  toPay: Number(row.to_pay_cents),
  accountId: row.bank_account_id,
  account: row.account,
  invoice: row.invoice ?? null,
  reason: row.reason ?? null,
});
const yesterday = () => {
  const today = dayOf(new Date());
  return new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
};

/**
 * Remittances to the creditors: the Director, or the manager acting for them (docs/propositions, « Validation des
 * reversements »). Every amount comes from `app.remittance_draft()`, the same for what is shown and what is validated.
 */
@ApiTags('remittances')
@Controller('staff/remittances')
@StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR')
export class RemittancesController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  /** « Relevé » of a creditor in PDF, for a period (Facturation › Reversements), or of its remittance in a batch: written by the worker, as the portal's. */
  @Post('statements')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: statementPdfAsked })
  async askStatement(@Body({ schema: bodies['POST /remittances/statements'] }) { creditorId, from, to, batchId }: In<'POST /remittances/statements'>) {
    await this.limits.take(STATEMENT_PDFS, (currentActor() as StaffActor).userId);
    const { tx } = this.database;
    // A batch names the remittance of this creditor in it: « Relevé de reversement » (lot P).
    const remittance = batchId
      ? ((await tx.$queryRaw<{ id: string }[]>`SELECT app.batch_remittance(${batchId}::uuid, ${creditorId}::uuid) AS id`)[0]?.id ?? undefined)
      : undefined;
    return askStatementPdf(tx, this.outbox, creditorId, from, to, remittance);
  }

  /** The PDF once written, read once under the name of its period; 409 while the worker writes it. Each download audited. */
  @Get('statements/:id/file')
  @ApiOkResponse({ description: 'Le relevé de la période, en PDF.' })
  async statementFile(@Param('id') id: string) {
    const { tx } = this.database;
    // Who reads first: a delegation claimed and not held learns nothing, not even that a file exists.
    const [{ allowed }] = (await tx.$queryRaw<{ allowed: boolean }[]>`SELECT app.acts_as_director('ADMINISTRATIVE') AS allowed`) as [{ allowed: boolean }];
    if (!allowed) throw forbidden();
    const { bytes, name, creditorId, remittance } = await takeStatementPdf(tx, id);
    await this.audit.log({ action: remittance ? 'REMITTANCE_STATEMENT_DOWNLOADED' : 'STATEMENT_PDF_DOWNLOADED', entity: { type: 'creditor', id: creditorId } });
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  /** What the next batch would be, with everything settled until yesterday (R2). */
  @Get('draft')
  @ApiOkResponse({ standardSchema: remittanceDraft })
  async draft(): Promise<z.infer<typeof remittanceDraft>> {
    const until = yesterday();
    const rows = (await this.database.tx.$queryRaw<Row[]>`SELECT * FROM app.remittance_draft(${until}::date)`).map(rowOf);
    const ready = rows.filter((row) => row.state === 'READY');
    return { until, rows, total: ready.reduce((sum, row) => sum + row.toPay, 0), transfers: ready.length };
  }

  /** « Reprises »: cheques unpaid after a remittance, waiting to be taken back or taken back lately (question 297). */
  @Get('clawbacks')
  @ApiOkResponse({ standardSchema: remittanceClawbacks })
  async clawbacks(): Promise<z.infer<typeof remittanceClawbacks>> {
    const [row] = await this.database.tx.$queryRaw<{ items: RemittanceClawback[] }[]>`SELECT app.remittance_clawback_list() AS items`;
    return { items: row!.items };
  }

  /** « Détail des encaissements » of a creditor in the batch to validate: the same computation as its row, until yesterday. */
  @Get('draft/:creditorId/lines')
  @ApiOkResponse({ standardSchema: remittanceLines })
  async draftLines(@Param('creditorId') creditorId: string): Promise<z.infer<typeof remittanceLines>> {
    const [row] = await this.database.tx.$queryRaw<
      { data: RemittanceLine[] }[]
    >`SELECT app.remittance_draft_lines(${yesterday()}::date, ${creditorId}::uuid) AS data`;
    return { creditorId, lines: row!.data };
  }

  @Post()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: z.object({ id: z.string() }) })
  async validate(@Body({ schema: bodies['POST /remittances'] }) body: In<'POST /remittances'>): Promise<{ id: string }> {
    // Kept with each invoice of commission (question 249); never a refusal here: the PDF says what is left to complete.
    const firm = keptFirm(await SettingValues.read(this.database.tx));
    const [row] = await this.database.tx.$queryRaw<{ id: string }[]>`
      SELECT app.validate_remittances(${body.until}::date,
        ${JSON.stringify(body.expected.map((item) => ({ creditor_id: item.creditorId, to_pay_cents: item.toPay, bank_account_id: item.accountId })))}::jsonb,
        ${body.retained.map((item) => item.creditorId)}::uuid[], ${body.retained.map((item) => item.reason)}::text[],
        ${firm === null ? null : JSON.stringify(firm)}::jsonb) AS id`;
    return { id: row!.id };
  }

  @Get()
  @ApiOkResponse({ standardSchema: remittanceBatches })
  list(): Promise<z.infer<typeof remittanceBatches>> {
    return this.batches(null);
  }

  private async batches(wanted: string | null): Promise<z.infer<typeof remittanceBatches>> {
    const rows = await this.database.tx.$queryRaw<
      {
        id: string;
        covers_until: Date;
        status: 'VALIDATED' | 'PAID';
        total_cents: bigint;
        transfers: number;
        validated_at: Date;
        validated_by: string;
        paid_on: Date | null;
      }[]
    >`SELECT * FROM app.remittance_batches(${wanted}::uuid)`;
    return {
      items: rows.map((row) => ({
        id: row.id,
        until: dayOf(row.covers_until),
        status: row.status,
        total: Number(row.total_cents),
        transfers: row.transfers,
        validatedAt: row.validated_at.toISOString(),
        validatedBy: row.validated_by,
        paidOn: row.paid_on ? dayOf(row.paid_on) : null,
      })),
    };
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: remittanceBatch })
  async detail(@Param('id') id: string): Promise<z.infer<typeof remittanceBatch>> {
    const [batch] = (await this.batches(id)).items;
    if (!batch) throw notFound();
    const rows = await this.database.tx.$queryRaw<Row[]>`SELECT * FROM app.remittance_batch(${id}::uuid)`;
    return { ...batch, rows: rows.map(rowOf) };
  }

  /** « Détail des encaissements » of a creditor in a batch validated: the lines its remittance took (ready or paid). */
  @Get(':id/lines/:creditorId')
  @ApiOkResponse({ standardSchema: remittanceLines })
  async lines(@Param('id') id: string, @Param('creditorId') creditorId: string): Promise<z.infer<typeof remittanceLines>> {
    const { tx } = this.database;
    const [found] = await tx.$queryRaw<{ id: string }[]>`SELECT app.batch_remittance(${id}::uuid, ${creditorId}::uuid) AS id`;
    const [row] = await tx.$queryRaw<{ data: { lines: RemittanceLine[] } }[]>`SELECT app.remittance_statement(${creditorId}::uuid, ${found!.id}::uuid) AS data`;
    return { creditorId, lines: row!.data.lines };
  }

  /** The transfers made at the bank (R5). */
  @Post(':id/paid')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async paid(@Param('id') id: string, @Body({ schema: bodies['POST /remittances/:id/paid'] }) body: In<'POST /remittances/:id/paid'>) {
    const { tx } = this.database;
    await tx.$executeRaw`SELECT app.mark_remittances_paid(${id}::uuid, ${body.paidOn}::date, ${body.expectedTotal}::bigint)`;
    // « Reversement et facture » to each account of each creditor paid (lot S): queued with the request, sent by the worker.
    const recipients = await tx.$queryRaw<{ remittance_id: string; user_id: string }[]>`SELECT * FROM app.remittance_recipients(${id}::uuid)`;
    // No key of its own: a batch is marked paid once (409 after), and the request itself is idempotent.
    for (const item of recipients)
      await this.outbox.add({ queue: 'email', name: 'remittance-invoice', payload: { remittance: item.remittance_id, recipient: item.user_id } });
  }
}
