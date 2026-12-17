import { createHash } from 'node:crypto';
import {
  bankData,
  bankImported,
  bankMatched,
  commissionData,
  commissionIssued,
  commissionSwitch,
  commissionTotals,
  REQUEST_BODIES,
  type BankData,
  type BankTransaction,
  type CommissionData,
  type CommissionDraft,
  type CommissionSwitch,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiConflictResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { StaffOrDelegate } from '../../platform/access/access';
import { RequiresProof } from '../../platform/access/proof';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database } from '../../platform/database/database';
import { ApiError, conflict, forbidden, invalid } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { Commits } from '../../platform/http/transaction.interceptor';
import { Outbox } from '../../platform/queue/outbox';
import { firmToIssue } from '../remittances/firm';
import { readServices } from '../settings/services';
import { SettingValues } from '../settings/values';
import { ibanDigester } from './accounting.jobs';
import { ofDedicatedAccount, readStatement, StatementError } from './bank-files';
import { proposalsByTransaction, type Candidate } from './matching';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** « Annuler » after « Associer »: the minute `app.bank_match` waits before the worker applies it. */
export const MATCH_DELAY_MS = 60_000;

interface RawTransaction {
  id: string;
  bookedOn: string;
  amount: number;
  counterparty: string;
  text: string;
  source: 'FEED' | 'FILE';
  status: BankTransaction['status'];
  version: number;
  failure: string | null;
  matchKind: 'AUTO' | 'MANUAL' | null;
  matchMode: 'RECONCILE' | 'RECORD' | null;
  applyAfter: string | null;
  decidedBy: string | null;
  caseId: string | null;
  reference: string | null;
  debtor: string | null;
  canAct: boolean;
}

/**
 * Comptabilité (request of the user, 17/12/2026): « Commission », the commission invoiced apart from the switch-over, one
 * draft a month by creditor, issued through the series of Facturation; « Banque », the dedicated account read, its credits
 * associated with the payments of the cases. The rights of Facturation: the Director, or the holder of the administrative
 * delegation; each association, besides, on a case the person acts on (PostgreSQL decides).
 */
@ApiTags('accounting')
@Controller('staff/accounting')
@StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR')
export class AccountingController {
  private readonly ibanDigest: (iban: string) => string;

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(CONFIG) private readonly config: Config,
  ) {
    this.ibanDigest = ibanDigester(config);
  }

  /** Who acts first, as PostgreSQL knows it: a delegation claimed and not held learns nothing. */
  private async allowed() {
    const [row] = await this.database.tx.$queryRaw<{ allowed: boolean }[]>`SELECT app.acts_as_director('ADMINISTRATIVE') AS allowed`;
    if (row?.allowed !== true) throw forbidden();
  }

  // ---------------------------------------------------------------- Commission

  @Get('commissions')
  @ApiOkResponse({ standardSchema: commissionData })
  async commissions(): Promise<CommissionData> {
    const [row] = await this.database.tx.$queryRaw<
      { data: Omit<CommissionData, 'drafts'> & { drafts: Omit<CommissionDraft, 'net' | 'vat' | 'gross' | 'count'>[] } }[]
    >`
      SELECT app.commission_overview() AS data`;
    const data = row!.data;
    return { ...data, drafts: data.drafts.map((draft) => ({ ...draft, ...commissionTotals(draft.lines) })) };
  }

  /**
   * « Émettre la facture »: the live lines of the draft, as confirmed (gross and number of lines; 409 CHANGED otherwise),
   * numbered in the series of the invoices, then in Facturation as any other: PDF, sending, credit note, « Marquer réglée ».
   */
  @Post('commissions/:id/issue')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: commissionIssued })
  @ApiConflictResponse({ description: 'CHANGED, FIRM_INCOMPLETE, NOTHING_TO_INVOICE' })
  async issue(@Param('id') id: string, @Body({ schema: bodies['POST /accounting/commissions/:id/issue'] }) body: In<'POST /accounting/commissions/:id/issue'>) {
    await this.allowed();
    if (!UUID.test(id)) throw conflict('CHANGED');
    const { tx } = this.database;
    const firm = firmToIssue(await SettingValues.read(tx));
    const [made] = await tx.$queryRaw<{ id: string; number: string }[]>`
      SELECT invoice AS id, invoice_number AS number FROM app.issue_commission(${id}::uuid, ${body.expectedGross}::bigint, ${body.expectedLines}::integer,
        ${JSON.stringify(firm)}::jsonb)`;
    return made!;
  }

  /** « Date de bascule » (Paramètres › Facturation), with what bounds it. */
  @Get('switch')
  @ApiOkResponse({ standardSchema: commissionSwitch })
  async switchState(): Promise<CommissionSwitch> {
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<{ data: Omit<CommissionSwitch, 'canChange'>; director: boolean }[]>`
      SELECT app.commission_switch_state() AS data, app.staff_role() = 'DIRECTOR' AND app.on_behalf_of() IS NULL AS director`;
    const data = row!.data;
    const day = (value: string | null) => (value ? value.slice(0, 10) : null);
    return { ...data, switchOn: day(data.switchOn), earliest: day(data.earliest), latest: day(data.latest), canChange: row!.director === true };
  }

  /**
   * The Director alone, never under a delegation, with a proof of identity: from that day, the remittances withhold no
   * commission any more and the commission is invoiced each month. Refused (409) when a payment would fall in both regimes.
   */
  @Put('switch')
  @Commits()
  @RequiresProof()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'CHANGED' })
  async setSwitch(@Body({ schema: bodies['PUT /accounting/switch'] }) body: In<'PUT /accounting/switch'>) {
    // Not in the past: what was remitted before stays as it was.
    if (body.switchOn !== null && body.switchOn < dayOf(new Date())) throw invalid({ fields: ['switchOn'] });
    await this.database.tx.$executeRaw`SELECT app.set_commission_switch(${body.switchOn}::date, ${body.expected}::date)`;
  }

  // ---------------------------------------------------------------- Bank

  @Get('bank')
  @ApiOkResponse({ standardSchema: bankData })
  async bank(): Promise<BankData> {
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<
      { data: { connection: BankData['connection'] & { createdAt?: string }; imports: number; transactions: RawTransaction[] } }[]
    >`
      SELECT app.bank_overview() AS data`;
    const data = row!.data;
    const waiting = data.transactions.filter((item) => item.status === 'TO_MATCH' && item.amount > 0).map((item) => item.id);
    const candidates = waiting.length ? await tx.$queryRaw<Candidate[]>`SELECT * FROM app.bank_candidates(${waiting}::uuid[])` : [];
    const proposals = proposalsByTransaction(candidates);
    const services = await readServices(tx, this.config.NODE_ENV);
    const connection = data.connection
      ? {
          id: data.connection.id,
          provider: data.connection.provider,
          institution: data.connection.institution,
          status: data.connection.status,
          link: data.connection.link,
          consentUntil: data.connection.consentUntil,
          lastSyncedAt: data.connection.lastSyncedAt,
          failure: data.connection.failure,
        }
      : null;
    return {
      connection,
      provider: services.bank ? 'GOCARDLESS' : 'SIMULATED',
      imports: data.imports,
      transactions: data.transactions.map((item) => ({
        id: item.id,
        bookedOn: item.bookedOn,
        amount: item.amount,
        counterparty: item.counterparty,
        text: item.text,
        source: item.source,
        status: item.status,
        version: item.version,
        failure: item.failure,
        match:
          item.caseId && item.matchKind && item.matchMode
            ? {
                caseId: item.caseId,
                reference: item.reference ?? '',
                debtor: item.debtor,
                kind: item.matchKind,
                mode: item.matchMode,
                applyAfter: item.applyAfter,
                decidedBy: item.decidedBy,
                canAct: item.canAct,
              }
            : null,
        proposals: proposals.get(item.id) ?? [],
      })),
    };
  }

  /**
   * « Connecter la banque » (Director or delegate, with a proof of identity): the worker asks the provider for the page of
   * the bank where the Director gives the consent, read-only, for 90 days. GoCardless in « Production » of Paramètres
   * techniques › Banque; simulated otherwise.
   */
  @Post('bank/connection')
  @Commits()
  @RequiresProof()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'CHANGED: a connection is already in force' })
  async connect(@Body({ schema: bodies['POST /accounting/bank/connection'] }) body: In<'POST /accounting/bank/connection'>) {
    const { tx } = this.database;
    const services = await readServices(tx, this.config.NODE_ENV);
    const provider = services.bank ? 'GOCARDLESS' : 'SIMULATED';
    const [row] = await tx.$queryRaw<{ id: string }[]>`SELECT app.bank_connect(${provider}, ${body.institution}) AS id`;
    await this.outbox.add({ queue: 'maintenance', name: 'bank-connect', payload: { connection: row!.id } });
  }

  /** « Déconnecter »: nothing more is read; the worker withdraws the consent at the provider. */
  @Post('bank/disconnection')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async disconnect(@Body({ schema: bodies['POST /accounting/bank/disconnection'] }) body: In<'POST /accounting/bank/disconnection'>) {
    if (!UUID.test(body.connectionId)) throw conflict('CHANGED');
    await this.database.tx.$executeRaw`SELECT app.bank_disconnect(${body.connectionId}::uuid)`;
  }

  /**
   * « Importer un relevé » (CAMT.053 or OFX), when no connection reads the account: only the statement of the dedicated
   * account, each line once whatever the number of imports.
   */
  @Post('bank/imports')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: bankImported })
  @ApiConflictResponse({ description: 'STATEMENT_OTHER_ACCOUNT (409); STATEMENT_UNREADABLE, STATEMENT_TOO_LONG (422)' })
  async importStatement(@Body({ schema: bodies['POST /accounting/bank/imports'] }) bytes: Uint8Array) {
    await this.allowed();
    let statement;
    try {
      statement = readStatement(bytes);
    } catch (error) {
      if (error instanceof StatementError) throw new ApiError(422, error.code === 'TOO_MANY' ? 'STATEMENT_TOO_LONG' : 'STATEMENT_UNREADABLE');
      throw error;
    }
    const values = await SettingValues.read(this.database.tx);
    if (!ofDedicatedAccount(statement, values.text('firm', 'cabinet', 'iban'))) throw conflict('STATEMENT_OTHER_ACCOUNT');
    const rows = statement.lines.map((line) => ({
      fingerprint: line.fingerprint,
      bookedOn: line.bookedOn,
      amount: line.amount,
      counterparty: line.counterparty,
      text: line.text,
      key: line.iban ? this.ibanDigest(line.iban) : null,
    }));
    const sha = createHash('sha256').update(bytes).digest();
    const [row] = await this.database.tx.$queryRaw<{ data: { added: number; duplicates: number } }[]>`
      SELECT app.bank_import(${statement.format}, ${sha}, ${JSON.stringify(rows)}::jsonb) AS data`;
    return { added: row!.data.added, duplicates: row!.data.duplicates };
  }

  /**
   * « Associer »: the credit to a case the person acts on, as the proposal said (its transfer « À rapprocher », or a new
   * transfer). Applied by the worker a minute later, in their name, through the same code as the case: « Annuler » until then.
   */
  @Post('bank/transactions/:id/match')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: bankMatched })
  @ApiConflictResponse({ description: 'CHANGED' })
  async match(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /accounting/bank/transactions/:id/match'] }) body: In<'POST /accounting/bank/transactions/:id/match'>,
  ) {
    if (!UUID.test(id) || !UUID.test(body.caseId)) throw conflict('CHANGED');
    const { tx } = this.database;
    const [row] = await tx.$queryRaw<{ after: Date }[]>`
      SELECT app.bank_match(${id}::uuid, ${body.caseId}::uuid, ${body.mode}, ${body.expectedAmount}::bigint, ${body.version}::integer) AS after`;
    await this.outbox.add({ queue: 'maintenance', name: 'bank-apply', payload: { transaction: id }, runAt: row!.after });
    return { applyAfter: row!.after.toISOString() };
  }

  /** « Annuler », within the minute (or the ten minutes of an automatic association): back to associate. */
  @Post('bank/transactions/:id/undo')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async undo(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /accounting/bank/transactions/:id/undo'] }) body: In<'POST /accounting/bank/transactions/:id/undo'>,
  ) {
    if (!UUID.test(id)) throw conflict('CHANGED');
    await this.database.tx.$executeRaw`SELECT app.bank_unmatch(${id}::uuid, ${body.version}::integer)`;
  }

  /** « Hors recouvrement »: a debit, or a credit that is no payment of a debtor; kept, never associated. */
  @Post('bank/transactions/:id/out-of-scope')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async outOfScope(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /accounting/bank/transactions/:id/out-of-scope'] }) body: In<'POST /accounting/bank/transactions/:id/out-of-scope'>,
  ) {
    if (!UUID.test(id)) throw conflict('CHANGED');
    await this.database.tx.$executeRaw`SELECT app.bank_set_scope(${id}::uuid, true, ${body.version}::integer)`;
  }

  /** « Remettre à associer ». */
  @Post('bank/transactions/:id/restore')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async restore(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /accounting/bank/transactions/:id/restore'] }) body: In<'POST /accounting/bank/transactions/:id/restore'>,
  ) {
    if (!UUID.test(id)) throw conflict('CHANGED');
    await this.database.tx.$executeRaw`SELECT app.bank_set_scope(${id}::uuid, false, ${body.version}::integer)`;
  }
}
