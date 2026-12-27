import { formatCents, formatSiren, PAYMENT_STATUS_LABELS } from '@legarec/contracts';
import { CaseStatement, renderPage, type CaseStatementData } from '@legarec/documents';
import { createElement } from 'react';
import type { Transaction } from '../../platform/database/database';
import { dayOf } from '../../platform/format';
import type { Storage } from '../../platform/storage/storage';
import { charteAssets } from '../../platform/pdf/charte';
import type { PdfRenderer } from '../../platform/pdf/pdf';
import type { Run } from '../../platform/queue/jobs';
import { balanceOf, ledgerIn, owedOf, type Ledger } from '../payments/ledger';
import { SettingValues } from '../settings/values';

/** What writes the account statement of a case: the PDF engine and the folder `templates/pdf`. */
export interface StatementParts {
  pdf: Pick<PdfRenderer, 'render'>;
  templates: string;
  /** Where the PDF of a document of Facturation issued before 15/12/2026 is frozen (`billing-freeze.ts`). */
  storage?: Pick<Storage, 'put' | 'read'>;
}
/** The name of the attachment: nothing of a person, as every file name (rules of `CLAUDE.md`). */
export const STATEMENT_FILE = 'releve-de-compte.pdf';
const FIRM_FIELDS = ['name', 'address', 'phone', 'siren'] as const;
/** And its e-mail, printed once typed, never required. */
type Firm = Record<(typeof FIRM_FIELDS)[number], string> & { email?: string };
const METHODS: Record<string, string> = { TRANSFER: 'Virement', CHEQUE: 'Chèque' };
const day = (value: string) => value.slice(0, 10).split('-').reverse().join('/');
const money = (cents: number) => formatCents(cents, { decimals: 'always' });

export interface CaseFacts {
  reference: string;
  debtor: string;
  creditor: string;
}

/** What the account statement prints: what the debtor owes on `today`, and what was received. */
export function caseStatementView(ledger: Ledger, facts: CaseFacts, firm: Firm, today: string): CaseStatementData {
  const owed = owedOf(ledger);
  return {
    firm: { ...firm, siren: formatSiren(firm.siren) },
    case: { reference: facts.reference },
    debtor: { name: facts.debtor },
    creditor: { name: facts.creditor },
    today: day(today),
    invoices: ledger.invoices.map((invoice) => ({
      number: invoice.number,
      dueOn: day(invoice.dueOn),
      principal: money(invoice.principal),
      left: money(invoice.principalLeft),
    })),
    payments: ledger.payments.map((payment) => ({
      on: day(payment.receivedOn),
      method: METHODS[payment.method] ?? payment.method,
      state: PAYMENT_STATUS_LABELS[payment.status],
      amount: money(payment.amount),
    })),
    owed: {
      principal: money(owed.principal),
      interest: money(owed.interest),
      fees: money(owed.fees),
      showInterest: owed.interest > 0,
      showFees: owed.fees > 0,
      total: money(balanceOf(ledger)),
    },
  };
}

/** Why the statement could not be written: the message does not leave without it. */
export type StatementRefusal = 'FIRM_INCOMPLETE' | 'NOT_AVAILABLE';

/**
 * The account statement of a case in PDF, written as the message leaves (question 240): the ledger with the rights of
 * the author of the message, the firm with those of the application (a value empty or between brackets: refused).
 */
export function caseStatements(parts: StatementParts) {
  const assets = charteAssets(parts.templates);
  return async (asAuthor: Run, asApplication: Run, caseId: string, now = new Date()): Promise<Buffer | StatementRefusal> => {
    const today = dayOf(now);
    const read = await asAuthor(async (tx: Transaction) => {
      const ledger = await ledgerIn(tx, caseId, today);
      const [facts] = await tx.$queryRaw<CaseFacts[]>`
        SELECT c.reference, coalesce(nullif(c.deposited_name, ''), d.name) AS debtor, k.name AS creditor
        FROM cases c JOIN debtors d ON d.id = c.debtor_id JOIN creditors k ON k.id = c.creditor_id WHERE c.id = ${caseId}::uuid`;
      return ledger && facts ? { ledger, facts } : null;
    });
    if (!read) return 'NOT_AVAILABLE';
    const settings = await asApplication((tx: Transaction) => SettingValues.read(tx));
    const firm = {
      ...(Object.fromEntries(FIRM_FIELDS.map((field) => [field, settings.text('firm', 'cabinet', field)])) as Firm),
      email: settings.text('firm', 'cabinet', 'email'),
    };
    if (FIRM_FIELDS.some((field) => !firm[field].trim())) return 'FIRM_INCOMPLETE';
    return parts.pdf.render(renderPage(createElement(CaseStatement, { data: caseStatementView(read.ledger, read.facts, firm, today), assets })));
  };
}
