import css from './TicketMontants.module.css';

/** One line of the ticket: its label, its amount already written (`formatCents`), and the sign that adds it up. */
export interface LigneTicket {
  label: string;
  /** « 18 600.00 € », written by `formatCents` with the separator of the firm. */
  value: string;
  /** `+` adds the line, `−` takes it away; `=` (and `total`) ends a sum. */
  sign?: '+' | '−' | '=';
  /** A total: a rule above it, in bold. */
  total?: boolean;
}

export interface TicketMontantsProps {
  /** Said by the screen readers before the lines (« Montants de la facture F-2026-0712 »). */
  caption: string;
  /** The caption is said but not shown: the card around it already names it. */
  hideCaption?: boolean;
  lines: LigneTicket[];
}

/**
 * An accounting ticket (17/12/2026): labels on the left, amounts on the right in one column of aligned figures, each sign
 * in its own narrow column, a rule before each total. A real table: a screen reader says « Intérêts, + 512.30 € ».
 */
export function TicketMontants({ caption, hideCaption, lines }: TicketMontantsProps) {
  return (
    <table className={css.ticket}>
      <caption className={hideCaption ? css.hidden : css.caption}>{caption}</caption>
      <tbody>
        {lines.map((line) => (
          <tr key={line.label} data-total={line.total || undefined}>
            <th scope="row" className={css.label}>
              {line.label}
            </th>
            <td className={css.sign} aria-hidden={line.sign === '=' || undefined}>
              {line.sign ?? ''}
            </td>
            <td className={css.amount}>{line.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
