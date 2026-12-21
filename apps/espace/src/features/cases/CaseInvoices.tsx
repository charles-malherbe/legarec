import {
  companyName,
  formatDate,
  INVOICE_STATE_LABELS,
  invoiceStatesFor,
  isInvoiceClosed,
  type CaseDetail,
  type InvoiceFigures,
  type InvoiceState,
  invoiceReferenceText,
} from '@legarec/contracts';
import {
  Bouton,
  Carte,
  ChoixPastille,
  FiltrePastilles,
  Identifiant,
  Pastille,
  Tableau,
  TicketMontants,
  useConfirm,
  useToast,
  type LigneTicket,
} from '@legarec/ui';
import { useState, type ReactNode } from 'react';
import { ApiError } from '../../app/api';
import { useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import { euros } from './amounts';
import css from './CaseInvoices.module.css';
import { INVOICE_STATE_OPTIONS, INVOICE_STATE_TONES } from './invoiceStates';

/** The statuses this invoice can be given, as the API checks them. */
const pillsFor = (row: Invoice) => {
  const allowed = invoiceStatesFor({ state: row.state, left: row.amount, paid: row.figures.principal - row.amount });
  return STATE_PILLS.filter((option) => allowed.includes(option.value));
};
/** The statuses as coloured pills (17/12/2026), in the order the user gave them. */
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
  const confirm = useConfirm();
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
    } catch (error) {
      const planned = error instanceof ApiError && (error.body as { code?: string } | null)?.code === 'PLAN_IN_PROGRESS';
      toast({
        message: planned
          ? 'Un échéancier est en cours sur ce dossier : annulez-le ou terminez-le avant de changer ce statut.'
          : 'Le statut de la facture n’a pas pu être modifié. Réessayez.',
        tone: 'danger',
      });
    }
  };
  // No longer owed: the amount leaves the debt of the case, so it is confirmed first (21/12/2026).
  const choose = (invoice: Invoice, state: InvoiceState) => {
    if (!isInvoiceClosed(state) || isInvoiceClosed(invoice.state)) return void setState(invoice, state);
    confirm({
      tone: 'danger',
      title: state === 'CREDITED' ? `Annuler la facture ${invoice.number} par avoir ?` : `Classer la facture ${invoice.number} irrécouvrable ?`,
      body: 'Son montant restant n’est plus réclamé au débiteur : il sort du reste à payer et des relances. Un autre statut le rétablit.',
      details: [
        { k: 'Débiteur', v: companyName(data.name) },
        { k: 'Facture', v: `${invoice.number} · ${invoiceReferenceText(invoice.reference)}` },
        { k: 'Principal retiré', v: euros(invoice.amount) },
        { k: 'Nouveau statut', v: INVOICE_STATE_LABELS[state] },
      ],
      confirmLabel: state === 'CREDITED' ? 'Annuler par avoir' : 'Classer irrécouvrable',
      onConfirm: () => setState(invoice, state),
    });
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
          {
            key: 'total',
            label: 'Total à payer',
            align: 'right',
            value: (row) => ({ text: euros(row.figures.total), sub: row.waived > 0 ? `${euros(row.waived)} retirés` : undefined }),
          },
          { key: 'left', label: 'Reste à payer', align: 'right', value: (row) => ({ text: euros(row.figures.left), strong: true }) },
          {
            key: 'state',
            label: 'Statut',
            render: (row) =>
              data.canAct ? (
                <ChoixPastille
                  label={`Statut de la facture ${row.number}`}
                  value={row.state}
                  options={pillsFor(row)}
                  onChange={(value) => choose(row, value)}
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
