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
  FenetreModale,
  FiltrePastilles,
  Identifiant,
  Pastille,
  Progression,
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
 * What one invoice says, in a window (23/12/2026; under its row before): its status, its dates, what is already paid and the
 * sum of its amounts; the others of the list, one after the other, without closing it.
 */
function InvoiceDetail({ rows, id, onPick, onClose }: { rows: Invoice[]; id: string; onPick: (id: string) => void; onClose: () => void }) {
  const index = rows.findIndex((row) => row.id === id);
  const invoice = rows[index];
  if (!invoice) return null;
  const { total, paid, left } = invoice.figures;
  const share = total > 0 ? Math.floor((paid / total) * 100) : 0;
  const late = left > 0 && invoice.daysLate > 0;
  const facts: [string, string][] = [
    ['Date d’émission', formatDate(invoice.issued)],
    ['Échéance', formatDate(invoice.due)],
    ['Retard', late ? `${invoice.daysLate} jour${invoice.daysLate > 1 ? 's' : ''}` : left > 0 ? 'Aucun' : '—'],
    ...(invoice.waived > 0 ? [['Principal retiré', euros(invoice.waived)] as [string, string]] : []),
  ];
  const go = (step: number) => {
    const next = rows[index + step];
    if (next) onPick(next.id);
  };
  return (
    <FenetreModale
      open
      size="form"
      title={`Facture ${invoice.number}`}
      description={`Réf. facture ${invoiceReferenceText(invoice.reference)}`}
      onClose={onClose}
    >
      <div className={layout.stack}>
        <span>
          <Pastille label={INVOICE_STATE_LABELS[invoice.state]} tone={INVOICE_STATE_TONES[invoice.state]} />
        </span>
        <dl className={layout.facts}>
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {paid > 0 && (
          <div className={layout.tightStack}>
            <span className={layout.between}>
              <span className={layout.muted}>Part payée</span>
              <strong className={layout.num}>{share} %</strong>
            </span>
            <Progression value={share} tone="success" size="md" label={`Part payée de la facture ${invoice.number}`} />
          </div>
        )}
        <TicketMontants caption={`Montants de la facture ${invoice.number}`} hideCaption lines={ticketLines(invoice.figures)} />
        {rows.length > 1 && (
          <div className={css.others}>
            <Bouton variant="secondary" size="sm" icon="chevron-left" label="Précédente" disabled={index === 0} onPress={() => go(-1)} />
            <span role="status" className={layout.muted}>
              Facture {index + 1} sur {rows.length}
            </span>
            <Bouton variant="secondary" size="sm" iconRight="chevron-right" label="Suivante" disabled={index === rows.length - 1} onPress={() => go(1)} />
          </div>
        )}
      </div>
    </FenetreModale>
  );
}

/**
 * The invoices of the case (17/12/2026): their number and their Legarec reference, their principal and their total, their status, set
 * from the line by whoever acts on the case (« Annuler » in the toast); each opens its detail in a window.
 */
export function CaseInvoices({ data, comments }: { data: CaseDetail; comments?: (invoice: CaseDetail['invoices'][number]) => ReactNode }) {
  const change = useChange();
  const toast = useToast();
  const confirm = useConfirm();
  const [shown, setShown] = useState<string>(ALL);
  const [detail, setDetail] = useState<string | null>(null);
  const rows = shown === ALL ? data.invoices : data.invoices.filter((invoice) => invoice.state === shown);
  // Only the statuses the case has: nothing to filter when they are all the same (22/12/2026).
  const states = STATE_PILLS.filter((option) => data.invoices.some((invoice) => invoice.state === option.value));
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
      {(states.length > 1 || shown !== ALL) && (
        <div className={css.filter}>
          <FiltrePastilles
            label="Statut des factures"
            allLabel="Tous les statuts"
            value={shown === ALL ? null : (shown as InvoiceState)}
            options={states}
            onChange={(value) => {
              setShown(value ?? ALL);
              setDetail(null);
            }}
          />
        </div>
      )}
      <Tableau
        caption="Factures du dossier"
        hideCaption
        bordered={false}
        sticky={false}
        narrowCards="medium"
        tight="fit"
        rows={rows}
        rowId={(row) => row.id}
        emptyTitle="Aucune facture avec ce statut"
        // A click anywhere on the row opens its detail (22/12/2026), in a window (23/12/2026).
        opens="detail"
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
                <span className={`${layout.hint} ${css.reference}`}>Réf. facture {invoiceReferenceText(row.reference)}</span>
                {comments && <span>{comments(row)}</span>}
              </span>
            ),
          },
          {
            key: 'due',
            label: 'Échéance',
            sortValue: (row) => row.due,
            value: (row) => ({ text: formatDate(row.due), sub: row.figures.left > 0 && row.daysLate > 0 ? `${row.daysLate} j de retard` : undefined }),
          },
          {
            key: 'principal',
            label: 'Montant principal',
            align: 'right',
            sortValue: (row) => row.figures.principal,
            value: (row) => ({ text: euros(row.figures.principal), sub: row.waived > 0 ? `${euros(row.waived)} retirés` : undefined }),
          },
          // The same total as in the sum under the list (23/12/2026); what is left of it once something was paid.
          {
            key: 'total',
            label: 'Total à payer',
            align: 'right',
            sortValue: (row) => row.figures.total,
            value: (row) => ({ text: euros(row.figures.total), strong: true, sub: row.figures.paid > 0 ? `reste\u00a0${euros(row.figures.left)}` : undefined }),
          },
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
            label: 'Détail',
            render: (row) => (
              <Bouton variant="secondary" size="sm" label="Détail" ariaLabel={`Voir le détail de la facture ${row.number}`} onPress={() => setDetail(row.id)} />
            ),
          },
        ]}
      />
      {detail && <InvoiceDetail rows={rows} id={detail} onPick={setDetail} onClose={() => setDetail(null)} />}
      <div className={css.tickets}>
        <TicketMontants
          caption={`Total des ${data.invoices.length > 1 ? `${data.invoices.length} factures` : 'factures'} du dossier`}
          // Since the card « Montants du dossier » left the page (20/12/2026), what is left to pay is always written here.
          lines={ticketLines(data.totals, { whole: true })}
        />
      </div>
    </Carte>
  );
}
