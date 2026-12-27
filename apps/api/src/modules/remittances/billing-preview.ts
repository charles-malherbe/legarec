import { COMMERCIAL_SUBJECTS, creditedVat, isOwnTemplate, type BillingModelKind, type BillingPreview, type REQUEST_BODIES } from '@legarec/contracts';
import type { z } from 'zod';
import type { Transaction } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import { SettingValues } from '../settings/values';
import type { TemplateEngine } from '../templates/engine';
import type { PinnedTemplate, PrintedLine } from './billing-fields';
import { billingPage, firmOf, type BillingPrint } from './billing-pdf.jobs';
import type { CommercialPrint } from './commercial-pdf';
import { firmAsIssued } from './firm';

type Asked = z.infer<(typeof REQUEST_BODIES)['staff']['POST /billing/preview']>;
type AskedCredit = z.infer<(typeof REQUEST_BODIES)['staff']['POST /credit-notes/preview']>;
/** An invoice as `app.credit_notes` reads it, with what is left of each of its lines. */
export interface CorrectedInvoice {
  id: string;
  creditorId: string;
  number: string;
  issuedOn: string;
  settledOn: string | null;
  lines: { id: string; label: string; net: number; vat: number; leftNet: number; leftVat: number }[];
}

/** What the document takes from no one: neither a row nor a number exists yet. */
const NOT_ISSUED = { id: 'apercu', settledOn: null, settledBy: null, coversUntil: null } as const;
/** An invoice is due, and a quote valid, 30 days after its issuance (`app.issue_invoice`, `app.issue_commercial`). */
const DAYS = 30;
const daysAfter = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const totalsOf = (lines: PrintedLine[]) => {
  const sum = (of: (line: PrintedLine) => number) => lines.reduce((total, line) => total + of(line), 0);
  return { net: sum((line) => line.net), vat: sum((line) => line.vat), gross: sum((line) => line.gross) };
};

/** The lines as `app.invoice_lines` computes them: the tax rounded on the total, the last line taking the difference. */
export function typedLines(lines: Asked['lines']): PrintedLine[] {
  const nets = lines.map((line) => Math.round(line.quantity * line.unitPrice));
  const tax = nets.map((net) => Math.round((net * 20) / 100));
  const total = Math.round((nets.reduce((sum, net) => sum + net, 0) * 20) / 100);
  const before = tax.slice(0, -1).reduce((sum, vat) => sum + vat, 0);
  return lines.map((line, index) => {
    const net = nets[index]!;
    const vat = index === lines.length - 1 ? total - before : tax[index]!;
    return { label: line.label, net, vat, gross: net + vat, quantity: line.quantity, unit: line.unitPrice };
  });
}

/** The version in service of the template, which the document would keep; null: the catalogue's. One of the firm withdrawn since: 409. */
async function templateOf(
  tx: Transaction,
  templateId: string,
  kind: BillingModelKind,
  catalogue: string,
): Promise<{ template: PinnedTemplate | null; name: string | null }> {
  const own = isOwnTemplate(templateId)
    ? await tx.customTemplate.findFirst({ where: { code: templateId, kind, removedAt: null }, select: { name: true } })
    : null;
  const code = isOwnTemplate(templateId) ? templateId : catalogue;
  const row = await tx.templateVersion.findFirst({ where: { templateCode: code, state: 'PUBLISHED' }, select: { source: true, format: true } });
  if (isOwnTemplate(templateId) && (!own || !row)) throw conflict('CHANGED');
  return { template: row && { code, source: row.source, format: row.format === 'text' ? 'text' : 'hbs' }, name: own?.name ?? null };
}

async function clientOf(tx: Transaction, id: string) {
  const found = await tx.creditor.findFirst({
    where: { id },
    select: {
      name: true,
      legalName: true,
      address: true,
      postalCode: true,
      city: true,
      siren: true,
      vatNumber: true,
      contacts: { where: { isMain: true }, select: { name: true, title: true }, take: 1 },
    },
  });
  if (!found) throw notFound();
  const { contacts, ...client } = found;
  const [contact] = contacts;
  return {
    client: { ...client, legalName: client.legalName || client.name },
    signer: contact ? [contact.name, contact.title].filter(Boolean).join(', ') : null,
  };
}

/** The page, written by what writes the PDF, and what is missing of the firm to issue it. */
async function written(
  tx: Transaction,
  engine: Pick<TemplateEngine, 'billing'>,
  read: (firm: Record<string, string>) => { print: BillingPrint } | { offer: CommercialPrint },
): Promise<BillingPreview> {
  const settings = await SettingValues.read(tx);
  const current = firmOf(settings);
  const { firm, missing } = firmAsIssued(settings);
  const page = read({ ...firm });
  // Printed besides, and refused by the PDF while empty or between brackets.
  const printed = 'print' in page && page.print.kind === 'INVOICE' ? (['legalForm', 'lateRate'] as const) : (['legalForm'] as const);
  return {
    html: billingPage(engine, page, current),
    missing: [...missing, ...printed.filter((field) => !current[field].trim() || PLACEHOLDER.test(current[field]))],
  };
}

/** An invoice, a quote or a contract being typed, as it would be issued today. */
export async function previewBilling(tx: Transaction, engine: Pick<TemplateEngine, 'billing'>, asked: Asked, today: string): Promise<BillingPreview> {
  const number = asked.number ?? '';
  const lines = asked.type === 'CONTRACT' ? [] : typedLines(asked.lines);
  if (asked.type === 'INVOICE') {
    if (!asked.clientId) throw notFound();
    const { client } = await clientOf(tx, asked.clientId);
    // An invoice typed by hand prints with the model of invoice (`app.template_in_service`).
    const { template } = await templateOf(tx, asked.templateId, 'INVOICE', 'fac-com');
    return written(tx, engine, (firm) => ({
      print: {
        ...NOT_ISSUED,
        kind: 'INVOICE',
        number,
        issuedOn: today,
        dueOn: daysAfter(today, DAYS),
        ...totalsOf(lines),
        reason: null,
        followUp: null,
        snapshot: { firm, client },
        client,
        corrected: null,
        lines,
        template,
      },
    }));
  }
  const quote = asked.type === 'QUOTE';
  const { template, name } = await templateOf(tx, asked.templateId, asked.type, quote ? 'dev-amiable' : 'con-convention');
  const prospect = quote && !asked.clientId ? asked.prospect : undefined;
  if (!asked.clientId && !prospect) throw notFound();
  const known = asked.clientId ? await clientOf(tx, asked.clientId) : null;
  const client = known
    ? { ...known.client, signer: known.signer }
    : { name: prospect!.name, legalName: prospect!.name, address: prospect!.address, siren: prospect!.siren, signer: prospect!.signer, prospect: true };
  const totals = quote ? totalsOf(lines) : { net: null, vat: null, gross: null };
  return written(tx, engine, (firm) => ({
    offer: {
      id: NOT_ISSUED.id,
      kind: quote ? 'QUOTE' : 'CONTRACT',
      templateId: asked.templateId,
      topic: name ?? COMMERCIAL_SUBJECTS[asked.templateId] ?? null,
      number,
      issuedOn: today,
      validUntil: quote ? daysAfter(today, DAYS) : null,
      ...totals,
      snapshot: { firm, client },
      terms: quote ? [] : asked.terms,
      decision: null,
      decidedOn: null,
      creditorId: asked.clientId,
      lines,
      template,
    },
  }));
}

/** A credit note being typed on an invoice, as `app.issue_credit_note` would write it: never more than is left of a line. */
export async function previewCreditNote(
  tx: Transaction,
  engine: Pick<TemplateEngine, 'billing'>,
  asked: AskedCredit,
  invoice: CorrectedInvoice,
  today: string,
): Promise<BillingPreview> {
  const { client } = await clientOf(tx, invoice.creditorId);
  const { template } = await templateOf(tx, asked.templateId ?? 'avoir', 'CREDIT_NOTE', 'avoir');
  const lines = invoice.lines.flatMap((line): PrintedLine[] => {
    const net = asked.scope === 'TOTAL' ? line.leftNet : Math.min(asked.lines.find((item) => item.lineId === line.id)?.net ?? 0, line.leftNet);
    const vat = creditedVat(line, net);
    return net > 0 || (asked.scope === 'TOTAL' && vat > 0) ? [{ label: line.label, net, vat, gross: net + vat, quantity: 1, unit: net }] : [];
  });
  return written(tx, engine, (firm) => ({
    print: {
      ...NOT_ISSUED,
      kind: 'CREDIT_NOTE',
      number: asked.number ?? '',
      issuedOn: today,
      dueOn: null,
      ...totalsOf(lines),
      reason: asked.reason || null,
      followUp: invoice.settledOn ? (asked.followUp === 'TRANSFER' ? 'TRANSFER' : 'NEXT_REMITTANCE') : 'DEDUCTED',
      // None published: the catalogue's model of credit note, as the trigger notes it at the issuance.
      snapshot: { firm, client, template: 'avoir' },
      client,
      corrected: { number: invoice.number, issuedOn: invoice.issuedOn },
      lines,
      template,
    },
  }));
}
