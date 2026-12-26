import { TexteIdentifiants } from './Identifiant';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableRow } from './shadcn/table';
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
  /** Inside a table (the detail of a row): a list of the same three columns, never a table in a table (22/12/2026). */
  list?: boolean;
}

/**
 * An accounting ticket (17/12/2026): labels on the left, amounts on the right in one column of aligned figures, each sign
 * in its own narrow column, a rule before each total. A real table: a screen reader says « Intérêts, + 512.30 € ».
 */
export function TicketMontants({ caption, hideCaption, lines, list }: TicketMontantsProps) {
  if (list)
    return (
      <dl aria-label={caption} className={css.list}>
        {lines.map((line) => (
          <div key={line.label} data-total={line.total || undefined}>
            <dt>{line.label}</dt>
            <dd>
              <span aria-hidden={line.sign === '=' || undefined}>{line.sign ?? ''}</span>
              <span>{line.value}</span>
            </dd>
          </div>
        ))}
      </dl>
    );
  return (
    <Table className={css.ticket}>
      <TableCaption className={hideCaption ? css.hidden : css.caption}>
        <TexteIdentifiants text={caption} />
      </TableCaption>
      <TableBody>
        {lines.map((line) => (
          <TableRow key={line.label} data-total={line.total || undefined}>
            <TableHead scope="row" className={`${css.label} p-0`}>
              {line.label}
            </TableHead>
            <TableCell className={`${css.sign} p-0`} aria-hidden={line.sign === '=' || undefined}>
              {line.sign ?? ''}
            </TableCell>
            <TableCell className={`${css.amount} p-0`}>{line.value}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
