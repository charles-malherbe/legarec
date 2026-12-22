import { caseDetail, formatCents, writeMessage, type CaseDetail, type MessageRun } from '@legarec/contracts';
import { api } from '../../app/api';

export const RECAP = { id: 'recapitulatif', name: 'Tableau récapitulatif', subject: 'Récapitulatif de votre dossier' };
const INTRO = 'Bonjour,\n\nVoici le récapitulatif de votre dossier :';

/** Beyond, the invoices are counted: their list goes in the account statement. */
const NAMED = 10;

/**
 * The amounts of a case as a table of the message (22/12/2026), line by line as its page adds them up: principal + interest +
 * fees = to pay, less what is paid = left. Two columns, so that a phone shows them whole; exact to the cent, since it is
 * written to the debtor.
 */
export function recapTable({ invoices, totals }: Pick<CaseDetail, 'invoices' | 'totals'>): string {
  const row = (label: string, value: string, bold = false): MessageRun[][] =>
    [label, value].map((text) => [{ text, ...(bold ? { bold: true as const } : {}) }]);
  const amount = (label: string, cents: number, bold = false) => row(label, formatCents(cents, { decimals: 'always' }), bold);
  const numbers = invoices.length > NAMED ? `${invoices.length} factures` : invoices.map((item) => item.number).join(', ');
  return writeMessage([
    {
      table: [
        row('Récapitulatif', 'Montant'),
        ...(numbers ? [row(invoices.length > 1 ? 'Factures' : 'Facture', numbers)] : []),
        amount('Montant principal', totals.principal),
        amount('Intérêts', totals.interest),
        amount('Frais', totals.fees),
        amount('Total à payer', totals.total, true),
        amount('Total payé', totals.paid),
        amount('Reste à payer', totals.left, true),
      ],
    },
  ]);
}

/** The table read now, put after what is already written; alone, it comes with its sentence. */
export async function withRecap(caseId: string, text: string): Promise<string> {
  const table = recapTable(await api(caseDetail, `/cases/${caseId}`));
  return `${text.trim() ? text.trimEnd() : INTRO}\n\n${table}`;
}
