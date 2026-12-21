import { formatDate, INVOICE_STATE_LABELS, type CaseDetail, type InvoiceFigures, type InvoiceState, invoiceReferenceText } from '@legarec/contracts';
import { Bouton, Carte, ChoixPastille, FiltrePastilles, Identifiant, Pastille, Tableau, TicketMontants, useToast, type LigneTicket } from '@legarec/ui';
import { useState, type ReactNode } from 'react';
import { useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import { euros } from './amounts';
import css from './CaseInvoices.module.css';
import { INVOICE_STATE_OPTIONS, INVOICE_STATE_TONES } from './invoiceStates';

/** The six statuses as coloured pills (17/12/2026), in the order the user gave them. */
const STATE_PILLS = INVOICE_STATE_OPTIONS.map((option) => ({ ...option, tone: INVOICE_STATE_TONES[option.value] }));

type Invoice = CaseDetail['invoices'][number];
/** « Tous les statuts », then the six statuses (17/12/2026). */
const ALL = 'ALL';

/**
 * The accounting ticket of an invoice or of the case (17/12/2026): Montant principal + Intérêts + Frais = Total à payer,
 * then − Total payé = Reste à payer when something was paid, or always (`whole`, the total of the case). Every amount with
 * its cents.
 */
export const ticketLines = (figures: InvoiceFigures, { whole = false } = {}): LigneTicket[] => [
  { label: 'Montant principal', value: euros(figures.principal) },
  { label: 'Intérêts', value: euros(figures.interest), sign: '+' },
  { label: 'Frais', value: euros(figures.fees), sign: '+' },
  { label: 'Total à payer', value: euros(figures.total), sign: '=', total: true },
  ...(whole || figures.paid > 0
    ? [
        { label: 'Total payé', value: euros(figures.paid), sign: '−' as const },
        { label: 'Reste à payer', value: euros(figures.left), sign: '=' as const, total: true },
      ]
    : []),
];

/**
 * The invoices of the case (17/12/2026): their number and their Legarec reference, what is left to pay, their status, set
 * from the line by whoever acts on the case (« Annuler » in the toast), and the ticket of their amounts.
 */
export function CaseInvoices({ data, comments }: { data: CaseDetail; comments?: (invoice: CaseDetail['invoices'][number]) => ReactNode }) {
  const change = useChange();
  const toast = useToast();
  const [shown, setShown] = useState<string>(ALL);
  const [detail, setDetail] = useState<string | null>(null);
  const rows = shown === ALL ? data.invoices : data.invoices.filter((invoice) => invoice.state === shown);
  const opened = data.invoices.find((invoice) => invoice.id === detail);
  const setState = async (invoice: Invoice, state: InvoiceState, undo = true) => {
    try {
      await change(`/cases/${data.id}/invoices/${invoice.id}/state`, { method: 'PUT', body: { state } });
      toast({
        message: `Facture ${invoice.number} : ${INVOICE_STATE_LABELS[state]}.`,
        undo: undo ? () => void setState(invoice, invoice.state, false) : undefined,
      });
    } catch {
      toast({ message: 'Le statut de la facture n’a pas pu être modifié. Réessayez.', tone: 'danger' });
    }
  };
  return (
    <Carte title="Factures" padding="none">
      <div className={css.filter}>
        <FiltrePastilles
          label="Statut des factures"
          allLabel="Tous les statuts"
          value={shown === ALL ? null : (shown as InvoiceState)}
          options={STATE_PILLS}
          onChange={(value) => {
            setShown(value ?? ALL);
            setDetail(null);
          }}
        />
      </div>
      <Tableau
        caption="Factures du dossier"
        hideCaption
        bordered={false}
        sticky={false}
        narrowCards="medium"
        tight="fit"
        rows={rows}
        rowId={(row) => row.id}
        activeRowId={detail ?? undefined}
        emptyTitle="Aucune facture avec ce statut"
        columns={[
          // The number of the creditor, its Legarec reference under it (17/12/2026), then its comments once it has some: their
          // count opens the tab, filtered on the invoice (under the number since 20/12/2026, so that the row fits).
          {
            key: 'number',
            label: 'N° facture',
            render: (row) => (
              <span className={layout.text}>
                <strong>
                  <Identifiant value={row.number} />
                </strong>
                <span className={layout.hint}>Réf. facture {invoiceReferenceText(row.reference)}</span>
                {comments && <span>{comments(row)}</span>}
              </span>
            ),
          },
          {
            key: 'due',
            label: 'Échéance',
            value: (row) => ({ text: formatDate(row.due), sub: row.figures.left > 0 && row.daysLate > 0 ? `${row.daysLate} j de retard` : undefined }),
          },
          { key: 'total', label: 'Total à payer', align: 'right', value: (row) => euros(row.figures.total) },
          { key: 'left', label: 'Reste à payer', align: 'right', value: (row) => ({ text: euros(row.figures.left), strong: true }) },
          {
            key: 'state',
            label: 'Statut',
            render: (row) =>
              data.canAct ? (
                <ChoixPastille
                  label={`Statut de la facture ${row.number}`}
                  value={row.state}
                  options={STATE_PILLS}
                  onChange={(value) => void setState(row, value)}
                />
              ) : (
                <Pastille label={INVOICE_STATE_LABELS[row.state]} tone={INVOICE_STATE_TONES[row.state]} />
              ),
          },
          {
            key: 'detail',
            label: 'Montants',
            render: (row) => (
              <Bouton
                variant="link"
                size="sm"
                label={detail === row.id ? 'Masquer' : 'Détail'}
                ariaLabel={`${detail === row.id ? 'Masquer' : 'Voir'} le détail des montants de la facture ${row.number}`}
                expanded={detail === row.id}
                controls="ticket-facture"
                onPress={() => setDetail(detail === row.id ? null : row.id)}
              />
            ),
          },
        ]}
      />
      <div id="ticket-facture" className={css.tickets}>
        {opened && (
          <>
            <span className={layout.inline}>
              <strong>Facture {opened.number}</strong>
              <span className={layout.muted}>{opened.reference}</span>
              <Pastille label={INVOICE_STATE_LABELS[opened.state]} tone={INVOICE_STATE_TONES[opened.state]} />
            </span>
            <TicketMontants caption={`Montants de la facture ${opened.number}`} hideCaption lines={ticketLines(opened.figures)} />
          </>
        )}
        <TicketMontants
          caption={`Total des ${data.invoices.length > 1 ? `${data.invoices.length} factures` : 'factures'} du dossier`}
          // Since the card « Montants du dossier » left the page (20/12/2026), what is left to pay is always written here.
          lines={ticketLines(data.totals, { whole: true })}
        />
      </div>
    </Carte>
  );
}
