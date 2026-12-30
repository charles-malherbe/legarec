import { PAYMENT_METHOD_LABELS, monthlyReportName, PORTAL_STATUS_LABELS, type PortalStatus } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';
import { dayText } from '../creditors/mandates';
import { payouts } from './payouts';
import { ENTRUSTED, entrustedOf } from '../payments/entrusted';

const STATUS: Record<string, PortalStatus> = {
  NEW: 'NEW',
  PLAN: 'PLAN',
  ON_HOLD: 'ON_HOLD',
  LITIGATION: 'LITIGATION',
  SETTLED: 'SETTLED',
  LOST: 'LOST',
};
const METHODS: Record<string, string> = PAYMENT_METHOD_LABELS;
const PAYMENT_STATES: Record<string, string> = { BOUNCED: 'Impayé' };

/** A cell of the file: a text that a spreadsheet would read as a formula starts with an apostrophe. */
const cell = (value: string) => {
  const text = /^[=+\-@\t\r]/u.test(value) ? `'${value}` : value;
  return /[";\n\r]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text;
};
const line = (values: string[]) => values.map(cell).join(';');
/** Euros with a decimal comma, as a French spreadsheet reads a number. */
const euros = (cents: number | bigint) => (Number(cents) / 100).toFixed(2).replace('.', ',');
const shown = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/**
 * « Relevé » of a creditor between two days, both included (question 197): its cases open during the period, the payments
 * received on them and its remittances, in a CSV file a spreadsheet opens as it is. PostgreSQL gives its own cases only;
 * the name of a debtor is the one the portal shows, never on a case anonymized.
 */
export async function statement(tx: Transaction, from: string, to: string): Promise<{ bytes: Buffer; name: string }> {
  const cases = await tx.case.findMany({
    orderBy: [{ openedOn: 'asc' }, { reference: 'asc' }],
    take: 5000,
    select: {
      reference: true,
      status: true,
      externalReference: true,
      openedOn: true,
      closedOn: true,
      depositedName: true,
      anonymizedAt: true,
      debtor: { select: { name: true } },
      invoices: { select: ENTRUSTED },
      payments: { orderBy: { receivedOn: 'asc' }, select: { amountCents: true, status: true, receivedOn: true, method: true } },
    },
  });
  const debtor = (row: (typeof cases)[number]) => (row.anonymizedAt ? 'Débiteur anonymisé' : (row.depositedName ?? row.debtor.name));
  const open = cases.filter((row) => dayText(row.openedOn) <= to && (!row.closedOn || dayText(row.closedOn) >= from));
  const received = cases
    .flatMap((row) => row.payments.map((payment) => ({ row, payment, on: dayText(payment.receivedOn) })))
    .filter(({ on }) => on >= from && on <= to)
    .sort((a, b) => a.on.localeCompare(b.on));
  const remitted = (await payouts(tx)).items.filter((item) => item.on >= from && item.on <= to).reverse();

  // A whole calendar month: « Rapport mensuel – novembre 2026 » (lot P).
  const report = monthlyReportName(from, to);
  const lines = [
    line([report ?? `Relevé du ${shown(from)} au ${shown(to)}`]),
    '',
    line(['Dossiers']),
    line(['Dossier', 'Votre référence', 'Débiteur', 'Statut', 'Ouvert le', 'Confié (€)', 'Recouvré (€)']),
    ...open.map((row) =>
      line([
        row.reference,
        row.externalReference ?? '',
        debtor(row),
        PORTAL_STATUS_LABELS[STATUS[row.status] ?? 'REMINDING'],
        shown(dayText(row.openedOn)),
        euros(row.invoices.reduce((sum, invoice) => sum + entrustedOf(invoice), 0)),
        euros(row.payments.filter((payment) => payment.status !== 'BOUNCED').reduce((sum, payment) => sum + payment.amountCents, 0)),
      ]),
    ),
    '',
    line(['Encaissements']),
    line(['Date', 'Dossier', 'Votre référence', 'Débiteur', 'Mode', 'Montant (€)', 'État']),
    ...received.map(({ row, payment, on }) =>
      line([
        shown(on),
        row.reference,
        row.externalReference ?? '',
        debtor(row),
        METHODS[payment.method] ?? payment.method,
        euros(payment.amountCents),
        PAYMENT_STATES[payment.status] ?? 'Reçu',
      ]),
    ),
    line([
      'Total',
      '',
      '',
      '',
      '',
      euros(received.filter(({ payment }) => payment.status !== 'BOUNCED').reduce((sum, { payment }) => sum + payment.amountCents, 0)),
      '',
    ]),
    '',
    line(['Reversements']),
    line(['Date', 'Encaissements', 'Encaissé (€)', 'Commission (€)', 'Net reversé (€)']),
    ...remitted.map((item) => line([shown(item.on), String(item.count), euros(item.collected), euros(item.fee), euros(item.net)])),
  ];
  // With its mark of order, a spreadsheet reads the accents; the name says the period and nothing of a person.
  const name = report ? `rapport-mensuel-${from.slice(0, 7)}.csv` : `releve-${from}-au-${to}.csv`;
  return { bytes: Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8'), name };
}
