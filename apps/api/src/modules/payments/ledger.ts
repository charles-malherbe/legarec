import { isInvoiceClosed, type InvoiceState, type NewPayment, type Payment } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { Audit } from '../../platform/audit/audit';
import { Database, type Transaction } from '../../platform/database/database';
import { conflict, invalid } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { dayText } from '../creditors/mandates';
import {
  accruedInterest,
  allocate,
  byAge,
  indemnities,
  type Day,
  type InterestMode,
  type InvoiceDue,
  type PrincipalPaid,
  type Rate,
  type Terms,
} from './money';

/** What a case owes today, and how its payments were allocated. */
export interface Ledger {
  caseId: string;
  creditorId: string;
  status: string;
  terms: Terms;
  invoices: (InvoiceDue & { reference: string; state: InvoiceState; principalLeft: number; interestDue: number; feesDue: number; feesPaid: number })[];
  interestAccrued: number;
  interestPaid: number;
  /** Semesters during which interest ran without any rate typed. */
  missingRates: Day[];
  payments: Payment[];
  /** Sum of the payments that count (not bounced), by day received: for the installments of a plan. */
  counted: { on: Day; amount: number }[];
}
export const owedOf = (ledger: Ledger) => ({
  principal: ledger.invoices.reduce((sum, invoice) => sum + invoice.principalLeft, 0),
  interest: Math.max(ledger.interestAccrued - ledger.interestPaid, 0),
  fees: ledger.invoices.reduce((sum, invoice) => sum + Math.max(invoice.feesDue - invoice.feesPaid, 0), 0),
});
/** What one invoice amounts to, in cents: principal + interest + fees = total; total − paid = left. */
export interface InvoiceFigures {
  principal: number;
  interest: number;
  fees: number;
  total: number;
  paid: number;
  left: number;
}
/**
 * The figures of each invoice and of the case (17/12/2026), from the ledger alone: the principal as the case was opened,
 * the interest accrued on it and the fees due (rules of `money.ts`), and what the payments that count paid of each. The
 * interest paid is kept for the case, not for an invoice: it is told to the invoices oldest first, up to the interest of
 * each, as a payment is allocated. The case is the sum of its invoices; its « left » is what `balanceOf` says.
 */
export function figuresOf(ledger: Ledger): { invoices: Map<string, InvoiceFigures>; total: InvoiceFigures } {
  let interestPaid = Math.min(ledger.interestPaid, ledger.interestAccrued);
  const invoices = new Map<string, InvoiceFigures>();
  const total: InvoiceFigures = { principal: 0, interest: 0, fees: 0, total: 0, paid: 0, left: 0 };
  for (const invoice of [...ledger.invoices].sort(byAge)) {
    const interestOf = Math.min(Math.max(interestPaid, 0), invoice.interestDue);
    interestPaid -= interestOf;
    const paid = invoice.principal - invoice.principalLeft + interestOf + Math.min(Math.max(invoice.feesPaid, 0), invoice.feesDue);
    const sum = invoice.principal + invoice.interestDue + invoice.feesDue;
    const figures = { principal: invoice.principal, interest: invoice.interestDue, fees: invoice.feesDue, total: sum, paid, left: sum - paid };
    invoices.set(invoice.id, figures);
    for (const key of Object.keys(total) as (keyof InvoiceFigures)[]) total[key] += figures[key];
  }
  return { invoices, total };
}
/** What a reminder claims of one invoice, in cents: principal − paid + interest + fees = total. */
export interface ClaimedInvoice {
  id: string;
  principal: number;
  paid: number;
  interest: number;
  fees: number;
  total: number;
}
/**
 * What a reminder of this level claims, invoice by invoice (30/12/2026): the indemnities from the second one on, the interest
 * in the last one only, as `reminderAmount` counts the case. The interest paid is told to the invoices as in `figuresOf`, so
 * that the totals add up to the amount of the reminder. An invoice of which nothing is claimed is left out.
 */
export function claimedOf(ledger: Ledger, level: number): ClaimedInvoice[] {
  let interestPaid = Math.min(ledger.interestPaid, ledger.interestAccrued);
  const claimed = new Map<string, ClaimedInvoice>();
  for (const invoice of [...ledger.invoices].sort(byAge)) {
    const interestOf = Math.min(Math.max(interestPaid, 0), invoice.interestDue);
    interestPaid -= interestOf;
    const interest = level >= 3 ? invoice.interestDue - interestOf : 0;
    const fees = level >= 2 ? Math.max(invoice.feesDue - invoice.feesPaid, 0) : 0;
    const total = invoice.principalLeft + interest + fees;
    if (total > 0)
      claimed.set(invoice.id, { id: invoice.id, principal: invoice.principal, paid: invoice.principal - invoice.principalLeft, interest, fees, total });
  }
  return ledger.invoices.flatMap((invoice) => claimed.get(invoice.id) ?? []);
}
export const balanceOf = (ledger: Ledger) => {
  const owed = owedOf(ledger);
  return owed.principal + owed.interest + owed.fees;
};

/**
 * What a reminder may claim (21/12/2026): the ledger without the invoices the debtor disputes (« Contestée »), nor their
 * interest and indemnities. They stay owed: the balance of the case, its plans and its payments read the whole ledger.
 */
export function claimableOf(ledger: Ledger): Ledger {
  const disputed = ledger.invoices.filter((invoice) => invoice.state === 'DISPUTED');
  if (disputed.length === 0) return ledger;
  return {
    ...ledger,
    invoices: ledger.invoices.filter((invoice) => invoice.state !== 'DISPUTED'),
    interestAccrued: ledger.interestAccrued - disputed.reduce((sum, invoice) => sum + invoice.interestDue, 0),
  };
}
/** Why a reminder has nothing to claim: what is left is disputed, or nothing is left. */
export const nothingToClaim = (ledger: Ledger | null) =>
  ledger?.invoices.some((invoice) => invoice.state === 'DISPUTED' && invoice.principalLeft > 0) ? 'CASE_DISPUTED' : 'NOTHING_DUE';

/** An IBAN as it may be typed: any case, spaces or dashes between groups that start with a digit (a word after it stays). */
const IBAN = /\b[A-Z]{2}\d{2}(?:[\s-]*\d[0-9A-Z]{0,3}){3,10}/giu;
/** The IBAN typed in the label of a transfer: its last four characters only, but for the Director (tests « fuites »). */
export const maskedLabel = (label: string, director: boolean) =>
  director
    ? label
    : label.replace(IBAN, (iban) => {
        const plain = iban.replace(/[\s-]/gu, '').toUpperCase();
        return `${plain.slice(0, 4)} •••• ${plain.slice(-4)}`;
      });

type CaseSelect = NonNullable<NonNullable<Parameters<Transaction['case']['findMany']>[0]>['select']>;
/** What a ledger reads of a case; a debtor does not read the details of a cheque nor the label of a transfer. */
const ledgerSelect = (debtor: boolean) =>
  ({
    id: true,
    creditorId: true,
    status: true,
    formalNoticeOn: true,
    debtor: { select: { kind: true } },
    mandate: { select: { interestMode: true, contractRateBp: true, fixedIndemnity: true } },
    invoices: { select: { id: true, number: true, reference: true, dueOn: true, principalCents: true, principalPaidCents: true, state: true } },
    payments: {
      // Identifiers in the order of their creation (UUID v7): what a debtor may read.
      orderBy: [{ receivedOn: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        method: true,
        amountCents: true,
        status: true,
        receivedOn: true,
        // What a debtor does not read: the details of the cheque, the label of the transfer.
        ...(debtor ? {} : { depositedOn: true, chequeNumber: true, bank: true, label: true, collectedBy: true, version: true }),
        allocations: { select: { id: true, component: true, amountCents: true, invoiceId: true, reversesId: true } },
        receipt: { select: { id: true } },
      },
    },
  }) satisfies CaseSelect;
/** Read with the select above: what `ledgerOf` is given, a case at a time. */
const findLedgers = (tx: Transaction, ids: string[], debtor: boolean) => tx.case.findMany({ where: { id: { in: ids } }, select: ledgerSelect(debtor) });
type Found = Awaited<ReturnType<typeof findLedgers>>[number];

/** The amounts of a case as of `today`, from what was read of it. */
function ledgerOf(found: Found, rates: Rate[], today: Day, director: boolean): Ledger {
  const mode: InterestMode =
    found.mandate?.interestMode === 'CONTRACT' && found.mandate.contractRateBp !== null
      ? { kind: 'CONTRACT', rateBp: found.mandate.contractRateBp }
      : found.mandate?.interestMode === 'NONE'
        ? { kind: 'NONE' }
        : { kind: 'ECB_PLUS_TEN' };
  const terms: Terms = {
    individual: found.debtor.kind === 'INDIVIDUAL',
    mode,
    formalNoticeOn: found.formalNoticeOn ? dayText(found.formalNoticeOn) : null,
    fixedIndemnity: found.mandate?.fixedIndemnity ?? false,
  };
  const invoices = found.invoices
    .map((invoice) => ({
      id: invoice.id,
      number: invoice.number,
      reference: invoice.reference,
      dueOn: dayText(invoice.dueOn),
      principal: invoice.principalCents,
      paid: invoice.principalPaidCents,
      state: invoice.state,
    }))
    .sort(byAge);
  // A bounced payment is as if it had never been received: its entries cancel each other.
  const live = found.payments.filter((payment) => payment.status !== 'BOUNCED');
  const net = (component: string, invoiceId?: string) =>
    live
      .flatMap((payment) => payment.allocations)
      .filter((entry) => entry.component === component && (invoiceId === undefined || entry.invoiceId === invoiceId))
      .reduce((sum, entry) => sum + entry.amountCents, 0);
  const paid: PrincipalPaid[] = live.flatMap((payment) =>
    payment.allocations
      .filter((entry) => entry.component === 'PRINCIPAL' && entry.reversesId === null && entry.invoiceId)
      .map((entry) => ({ invoiceId: entry.invoiceId!, on: dayText(payment.receivedOn), amount: entry.amountCents })),
  );
  // An invoice cancelled or written off bears neither interest nor indemnity.
  const owing = invoices.filter((invoice) => !isInvoiceClosed(invoice.state));
  const accrued = accruedInterest(owing, paid, rates, terms, today);
  const fees = indemnities(owing, terms, today);
  return {
    caseId: found.id,
    creditorId: found.creditorId,
    status: found.status,
    terms,
    invoices: invoices.map((invoice) => ({
      id: invoice.id,
      number: invoice.number,
      reference: invoice.reference,
      state: invoice.state,
      dueOn: invoice.dueOn,
      principal: invoice.principal,
      principalLeft: invoice.principal - invoice.paid,
      interestDue: accrued.byInvoice.get(invoice.id) ?? 0,
      feesDue: fees.get(invoice.id) ?? 0,
      feesPaid: net('FEES', invoice.id),
    })),
    interestAccrued: accrued.total,
    interestPaid: net('INTEREST'),
    missingRates: accrued.missing,
    payments: found.payments.map((payment) => {
      const first = (component: string) =>
        payment.allocations.filter((entry) => entry.component === component && entry.reversesId === null).reduce((sum, entry) => sum + entry.amountCents, 0);
      return {
        id: payment.id,
        method: payment.method,
        amount: payment.amountCents,
        status: payment.status,
        receivedOn: dayText(payment.receivedOn),
        depositedOn: 'depositedOn' in payment && payment.depositedOn ? dayText(payment.depositedOn) : null,
        chequeNumber: 'chequeNumber' in payment ? (payment.chequeNumber ?? null) : null,
        bank: 'bank' in payment ? (payment.bank ?? null) : null,
        label: 'label' in payment && payment.label ? maskedLabel(payment.label, director) : null,
        collectedBy: 'collectedBy' in payment ? (payment.collectedBy ?? 'FIRM') : 'FIRM',
        // A cheque unpaid, even after it was cashed: no receipt stands for it.
        receiptId: payment.status === 'BOUNCED' ? null : (payment.receipt?.id ?? null),
        allocation: { interest: first('INTEREST'), principal: first('PRINCIPAL'), fees: first('FEES') },
        version: 'version' in payment ? (payment.version ?? 1) : 1,
      };
    }),
    counted: live.map((payment) => ({ on: dayText(payment.receivedOn), amount: payment.amountCents })),
  };
}

/**
 * The ledger of a case in a transaction of the worker, with the rights of whoever it runs for (the account statement of a
 * message, question 240): what a debtor may read of it, never the details of a cheque nor the label of a transfer.
 */
export async function ledgerIn(tx: Transaction, caseId: string, today: Day): Promise<Ledger | null> {
  const [found] = await findLedgers(tx, [caseId], true);
  if (!found) return null;
  const rates = (await tx.interestRate.findMany({ select: { kind: true, validFrom: true, rateBp: true } })).map((rate) => ({
    kind: rate.kind,
    validFrom: dayText(rate.validFrom),
    rateBp: rate.rateBp,
  }));
  return ledgerOf(found, rates, today, false);
}

/** Money of the cases. PostgreSQL decides which cases are shown and acted on; the rules of the amounts are in `money.ts`. */
@Injectable()
export class Ledgers {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  /** Null when the case is not shown to this person. */
  async read(caseId: string, today: Day = dayOf(new Date()), director = false, debtor = false): Promise<Ledger | null> {
    const { tx } = this.database;
    const found = await tx.case.findUnique({ where: { id: caseId }, select: ledgerSelect(debtor) });
    if (!found) return null;
    return ledgerOf(found, await this.rates(), today, director);
  }

  /**
   * The ledgers of several cases, in two queries whatever their number (Rédaction lists fifty): those not shown to
   * this person are left out.
   */
  async readMany(caseIds: readonly string[], today: Day = dayOf(new Date())): Promise<Map<string, Ledger>> {
    if (caseIds.length === 0) return new Map();
    const { tx } = this.database;
    const found = await findLedgers(tx, [...caseIds], false);
    const rates = await this.rates();
    return new Map(found.map((item) => [item.id, ledgerOf(item, rates, today, false)]));
  }

  private async rates(): Promise<Rate[]> {
    return (await this.database.tx.interestRate.findMany({ select: { kind: true, validFrom: true, rateBp: true } })).map((rate) => ({
      kind: rate.kind,
      validFrom: dayText(rate.validFrom),
      rateBp: rate.rateBp,
    }));
  }

  /** One change of money at a time per case: two payments typed together are allocated one after the other. */
  async lock(caseId: string): Promise<void> {
    await this.database.tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`money:${caseId}`}, 0))`;
  }

  /**
   * Records a payment, allocated as of the day it was received. The case is one the person acts on (checked before). Its
   * identifier back: a credit of the dedicated account names the payment it became (Trésorerie › Banque, 17/12/2026).
   */
  async record(caseId: string, body: NewPayment, today: Day = dayOf(new Date())): Promise<string> {
    const { tx } = this.database;
    if (body.receivedOn > today) throw invalid({ fields: ['receivedOn'] });
    if (body.method === 'CHEQUE' && body.depositedOn && (body.collectedBy === 'CREDITOR' || body.depositedOn < body.receivedOn || body.depositedOn > today))
      throw invalid({ fields: ['depositedOn'] });
    await this.lock(caseId);
    const asOf = await this.read(caseId, body.receivedOn);
    const now = await this.read(caseId, today);
    if (!asOf || !now) throw conflict('CHANGED');
    if (now.status === 'LOST') throw conflict('CASE_CLOSED');
    const owed = {
      interest: Math.max(asOf.interestAccrued - asOf.interestPaid, 0),
      invoices: now.invoices.map((invoice) => ({
        id: invoice.id,
        principal: invoice.principalLeft,
        fees: Math.max((asOf.invoices.find((item) => item.id === invoice.id)?.feesDue ?? 0) - invoice.feesPaid, 0),
      })),
    };
    const parts = allocate(body.amount, owed).map((part) => ({ component: part.component, invoice: part.invoiceId, amount: part.amount }));
    // PostgreSQL checks the allocation again, records it and writes the history and the audit.
    const [made] = await tx.$queryRaw<
      { id: string }[]
    >`SELECT app.record_payment(${caseId}::uuid, ${body.method}::payment_method, ${body.amount}::integer, ${body.receivedOn}::date,
      ${body.method === 'CHEQUE' ? body.depositedOn : null}::date, ${body.method === 'CHEQUE' ? body.chequeNumber : null}, ${body.method === 'CHEQUE' ? body.bank : null},
      ${body.label}, ${body.method === 'TRANSFER' && body.reconciled}, ${JSON.stringify(parts)}::jsonb, ${body.collectedBy}::payment_collector) AS id`;
    await this.settleIfPaid(caseId);
    return made!.id;
  }

  /** Cashed, reconciled or bounced, from the state and the version the screen showed: PostgreSQL does all of it. */
  async change(caseId: string, paymentId: string, status: 'CASHED' | 'BOUNCED' | 'RECONCILED', reason: string, version: number): Promise<void> {
    await this.database.tx
      .$executeRaw`SELECT app.change_payment(${caseId}::uuid, ${paymentId}::uuid, ${status}::payment_status, ${reason}, ${version}::integer)`;
  }

  /** Nothing left to pay: the case is settled, unless an invoice was written off (a colleague closes it then). */
  private async settleIfPaid(caseId: string): Promise<void> {
    const ledger = await this.read(caseId);
    if (ledger?.invoices.some((invoice) => invoice.state === 'WRITTEN_OFF')) return;
    if (ledger && balanceOf(ledger) === 0 && !['SETTLED', 'LOST', 'LITIGATION'].includes(ledger.status)) {
      await this.database.tx.case.updateMany({
        where: { id: caseId },
        data: { status: 'SETTLED', closedOn: new Date(`${dayOf(new Date())}T00:00:00Z`), version: { increment: 1 } },
      });
      await this.event(caseId, 'CASE_SETTLED', 'Dossier soldé', '', 'success');
    }
  }

  private async event(id: string, kind: string, title: string, detail: string, tone: 'info' | 'success' | 'danger'): Promise<void> {
    // A creditor sees what was paid on its cases.
    await this.database.tx.$executeRaw`SELECT app.add_case_event(${id}::uuid, ${kind}, ${title}, ${detail || null}, ${tone}::event_tone, true)`;
  }
}
