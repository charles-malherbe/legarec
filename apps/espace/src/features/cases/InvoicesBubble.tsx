import { caseDetail, type CaseDetail, formatDate, INVOICE_STATE_LABELS, invoiceReferenceText } from '@legarec/contracts';
import { Bulle, EtatListe, Identifiant, Pastille, lignesEgales } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../../app/data';
import { euros } from './amounts';
import css from './InvoicesBubble.module.css';
import { INVOICE_STATE_TONES } from './invoiceStates';

/** How what is left is made (22/12/2026): only what is not zero, each amount whole on its line. */
function Sum({ of: { principal, interest, fees, paid } }: { of: CaseDetail['totals'] }) {
  const parts = [
    `Principal ${euros(principal)}`,
    ...(interest > 0 ? [`+ intérêts ${euros(interest)}`] : []),
    ...(fees > 0 ? [`+ frais ${euros(fees)}`] : []),
    ...(paid > 0 ? [`− payé ${euros(paid)}`] : []),
  ];
  return (
    <span className={css.sum}>
      {parts.map((part) => (
        <span key={part}>{part}</span>
      ))}
    </span>
  );
}

/**
 * The invoices of a debtor in a list (Débiteurs since 20/12/2026, the page of a creditor since 21/12/2026): their count, and one
 * click shows each invoice in place, read with the case when the bubble opens: the number of the creditor, the reference
 * Legarec, its due date and what is left on it, its state.
 */
export interface InvoicesBubbleProps {
  caseId: string;
  name: string;
  label: string;
  /** The creditor's own reference of an invoice, by its number: on the page of that creditor. */
  creditorRefs?: Readonly<Record<string, string>>;
}
export function InvoicesBubble({ caseId, name, label, creditorRefs = {} }: InvoicesBubbleProps) {
  const [open, setOpen] = useState(false);
  const { data, error } = useApi(caseDetail, `/cases/${caseId}`, { enabled: open });
  return (
    <Bulle label={label} ariaLabel={`${label} de ${name}`} title={`Factures de ${name}`} onOpenChange={setOpen}>
      {data ? (
        <>
          <ul ref={lignesEgales} className={css.invoiceList}>
            {data.invoices.map((invoice) => (
              <li key={invoice.id}>
                <span className={layout.text}>
                  <strong>
                    <Identifiant value={invoice.number} />
                  </strong>
                  <span className={layout.hint}>Réf. {invoiceReferenceText(invoice.reference)}</span>
                  {creditorRefs[invoice.number] && (
                    <span className={layout.hint}>
                      Réf. créancier <Identifiant value={creditorRefs[invoice.number]!} />
                    </span>
                  )}
                  <span className={layout.hint}>
                    Échéance {formatDate(invoice.due)}
                    {invoice.figures.left > 0 && invoice.daysLate > 0 ? ` · ${invoice.daysLate} j de retard` : ''}
                  </span>
                </span>
                <span className={css.invoiceSide}>
                  <strong>{euros(invoice.figures.left)}</strong>
                  <Pastille label={INVOICE_STATE_LABELS[invoice.state]} tone={INVOICE_STATE_TONES[invoice.state]} />
                </span>
                <Sum of={invoice.figures} />
              </li>
            ))}
          </ul>
          {data.invoices.length > 1 && (
            <div className={css.total}>
              <strong>Reste à payer</strong>
              <strong>{euros(data.totals.left)}</strong>
              <Sum of={data.totals} />
            </div>
          )}
          <Link to={`/debiteurs/${data.path}?onglet=factures`} className={layout.strong}>
            Ouvrir les factures du dossier
          </Link>
        </>
      ) : error ? (
        <EtatListe kind="error" compact title="Factures indisponibles" />
      ) : (
        <EtatListe kind="loading" compact />
      )}
    </Bulle>
  );
}
