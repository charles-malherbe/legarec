import {
  createSortedRowModel,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowSelectionState,
} from '@tanstack/react-table';
import { useVirtualizer, useWindowVirtualizer } from '@tanstack/react-virtual';
import { Fragment, useCallback, useMemo, useState, type ReactNode } from 'react';
import { Badge } from './Badge';
import { Button } from './shadcn/button';
import { Case } from './Case';
import { EtatListe, type EtatListeProps } from './EtatListe';
import { Icone } from './Icone';
import { Identifiant, TexteIdentifiants } from './Identifiant';
import { ligneCliquable } from './ligneCliquable';
import { lignesEgales } from './lignesEgales';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from './shadcn/table';
import { Statut } from './Statut';
import css from './Tableau.module.css';
import type { LayoutProps, Tone } from './types';

export interface CellValue {
  text: string;
  sub?: string;
  tone?: Tone;
  strong?: boolean;
  mono?: boolean;
  /**
   * The text is a number as a whole (an invoice, a credit note, the creditor's own reference): kept from the click-to-call
   * extension whatever its shape, digits alone included (14/12/2026).
   */
  identifier?: boolean;
  /** Numbers of digits alone known to be in `sub` (a cheque, an invoice): shown as text, never as a call link (24/12/2026). */
  subIdentifiers?: readonly string[];
  type?: 'text' | 'badge' | 'status';
}
export interface TableauColumn<Row> {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  width?: string;
  type?: 'text' | 'badge' | 'status';
  /** Simple cell; use `render` for rich ones. */
  value?: (row: Row) => CellValue | string;
  render?: (row: Row) => ReactNode;
  /** Enables sorting on that column. */
  sortValue?: (row: Row) => string | number;
  /** Its place on a compact card: the first line, or the end of a line (the buttons). */
  card?: 'title' | 'end';
}
export interface TableauProps<Row> extends LayoutProps {
  columns: TableauColumn<Row>[];
  rows: Row[];
  rowId: (row: Row) => string;
  caption?: string;
  hideCaption?: boolean;
  sticky?: boolean;
  bordered?: boolean;
  /** Each row its own height, its cells from the top: where one row holds a line and the next ten (27/12/2026). Elsewhere, rows share one height. */
  ownHeights?: boolean;
  dense?: boolean;
  /** One row in two on light grey, as a table or as cards: every list since 24/12/2026. `false` where the ground says something else. */
  striped?: boolean;
  /** Narrow inner gutters and a minimum width, for tables with many columns. « fit »: without the minimum width. */
  tight?: boolean | 'fit';
  /**
   * One card per row as soon as the table's own box is narrow (under 40rem, so it follows the text size), as from 150 %
   * of text: for the short tables of a card (settings, registers), whose actions would otherwise be scrolled out of sight.
   * « wide »: from under 56rem, for a table with many columns or buttons.
   * « medium »: from under 44rem, for a table inside a list that turns into cards about that width.
   * « compact » (24/12/2026): from under 44rem, two or three lines without labels, for values that speak for themselves (a
   * name, a badge, a date); each column says its place (`card`).
   */
  narrowCards?: boolean | 'wide' | 'medium' | 'compact';
  state?: Pick<EtatListeProps, 'kind' | 'title' | 'text' | 'actionLabel' | 'onAction'>;
  emptyTitle?: string;
  activeRowId?: string;
  onRow?: (row: Row) => void;
  /** A double click on a row, where one click only chooses it (the desktop application, 24/12/2026). */
  onRowOpen?: (row: Row) => void;
  /** The key of the column whose link or button opens the row: a click anywhere on the row does the same (22/12/2026). */
  opens?: string;
  /** What opens under a row, over the whole width (22/12/2026): null while it is closed. Not drawn in a virtual table. */
  detail?: (row: Row) => ReactNode;
  rowLabel?: (row: Row) => string;
  /** `canSelect`: the rows the person may take; the box of the others is greyed, and « Tout sélectionner » leaves them out. */
  selection?: { selected: string[]; onChange: (ids: string[]) => void; canSelect?: (row: Row) => boolean };
}

/**
 * From this many rows, only those near the screen are drawn (TanStack Virtual): a list of a whole year stays fluid. The
 * table still says how many rows it has (aria-rowcount, aria-rowindex); the search of the browser only finds rows drawn.
 */
export const TABLEAU_VIRTUAL_FROM = 200;

/** Words in the order of a French dictionary (« Énergies » after « Crédit », never after « Z »), figures by their value. */
const french = new Intl.Collator('fr', { numeric: true });
const compare = (a: string | number, b: string | number) => (typeof a === 'number' && typeof b === 'number' ? a - b : french.compare(String(a), String(b)));

const features = tableFeatures({ rowSortingFeature, rowSelectionFeature, sortedRowModel: createSortedRowModel(), sortFns });

export function Tableau<Row extends object>(props: TableauProps<Row>) {
  const { columns, rows, rowId, selection, onRow, state } = props;
  const defs = useMemo<ColumnDef<typeof features, Row>[]>(
    () =>
      columns.map((column) => ({
        id: column.key,
        header: column.label,
        accessorFn: (row: Row) => column.sortValue?.(row) ?? '',
        enableSorting: !!column.sortValue,
        sortFn: (a, b) => (column.sortValue ? compare(column.sortValue(a.original), column.sortValue(b.original)) : 0),
      })),
    [columns],
  );
  const rowSelection: RowSelectionState = Object.fromEntries((selection?.selected ?? []).map((id) => [id, true]));
  const table = useTable({
    features,
    columns: defs,
    data: rows,
    getRowId: rowId,
    state: { rowSelection },
    enableRowSelection: (row) => selection?.canSelect?.(row.original) ?? true,
    onRowSelectionChange: (updater) => {
      const next = typeof updater === 'function' ? updater(rowSelection) : updater;
      selection?.onChange(Object.keys(next).filter((id) => next[id]));
    },
  });
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const body = table.getRowModel().rows;
  const empty = rows.length === 0 || !!state;
  const virtual = !empty && body.length >= TABLEAU_VIRTUAL_FROM;
  // Where the table starts in the page: the page scrolls, not the table (sticky headers).
  // In the desktop application, the page scrolls inside its window (`data-scroll-root`), under the title bar.
  const [top, setTop] = useState(0);
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const place = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || !virtual) return;
      const inside = node.closest<HTMLElement>('[data-scroll-root]');
      setFrame(inside);
      setTop(node.getBoundingClientRect().top + (inside ? inside.scrollTop - inside.getBoundingClientRect().top : window.scrollY));
    },
    [virtual],
  );
  const options = {
    count: virtual ? body.length : 0,
    estimateSize: () => (props.dense ? 41 : 53),
    // A row that is not laid out (hidden tab, test) keeps its estimate.
    measureElement: (row: Element) => row.getBoundingClientRect().height || (props.dense ? 41 : 53),
    overscan: 20,
    scrollMargin: top,
  };
  const ofPage = useWindowVirtualizer({ ...options, enabled: virtual && !frame });
  // eslint-disable-next-line react-hooks/incompatible-library -- React Compiler is not used here; the rows are read at each render.
  const ofFrame = useVirtualizer({ ...options, enabled: virtual && !!frame, getScrollElement: () => frame });
  const virtualizer = frame ? ofFrame : ofPage;
  const drawn = virtual ? virtualizer.getVirtualItems() : [];
  const before = drawn[0] ? drawn[0].start - virtualizer.options.scrollMargin : 0;
  const after = drawn.length > 0 ? virtualizer.getTotalSize() - ((drawn.at(-1)?.end ?? 0) - virtualizer.options.scrollMargin) : 0;
  const shown = virtual
    ? drawn.flatMap((item) => (body[item.index] ? [{ row: body[item.index]!, index: item.index }] : []))
    : body.map((row, index) => ({ row, index }));
  const striped = props.striped !== false;
  const compact = props.narrowCards === 'compact' && !virtual;
  const span = columns.length + (selection ? 1 : 0);

  return (
    <Table
      className={css.table}
      aria-rowcount={virtual ? body.length + 1 : undefined}
      container={{
        ref: place,
        role: 'group',
        'aria-label': props.caption,
        tabIndex: 0,
        className: css.root,
        style: props.layout,
        'data-table-scroll': props.sticky === false ? undefined : '',
        'data-bordered': props.bordered !== false || undefined,
        'data-dense': props.dense || undefined,
        'data-own-heights': props.ownHeights || undefined,
        'data-striped': striped || undefined,
        'data-tight': props.tight === 'fit' ? 'fit' : props.tight || undefined,
        'data-narrow-cards': props.narrowCards && !compact && !virtual ? (props.narrowCards === true ? '' : props.narrowCards) : undefined,
        'data-compact-cards': compact || undefined,
        // From 150 % of text, a table of a few rows becomes one card per row (styles below); a long one keeps scrolling.
        'data-cards': virtual || compact ? undefined : '',
      }}
      after={empty && (state ? <EtatListe compact {...state} /> : <EtatListe kind="empty" title={props.emptyTitle ?? 'Aucun élément'} compact />)}
    >
      {props.caption && <TableCaption className={props.hideCaption ? css.hidden : css.caption}>{props.caption}</TableCaption>}
      <TableHeader>
        <TableRow aria-rowindex={virtual ? 1 : undefined}>
          {selection && (
            <TableHead scope="col" className={css.check}>
              <Case
                hideLabel
                label="Tout sélectionner"
                checked={table.getIsAllRowsSelected()}
                indeterminate={table.getIsSomeRowsSelected()}
                onToggle={(next) => table.toggleAllRowsSelected(next)}
              />
            </TableHead>
          )}
          {table.getFlatHeaders().map((header) => {
            const column = byKey.get(header.column.id);
            const sorted = header.column.getIsSorted();
            return (
              <TableHead
                key={header.id}
                scope="col"
                style={{ width: column?.width }}
                data-align={column?.align}
                aria-sort={sorted ? (sorted === 'asc' ? 'ascending' : 'descending') : undefined}
              >
                {column?.sortValue ? (
                  <Button variant="bare" className={css.sort} onClick={header.column.getToggleSortingHandler()}>
                    {column.label}
                    <Icone icon={sorted ? 'chevron-down' : 'selector'} size={12} layout={sorted === 'asc' ? { transform: 'rotate(180deg)' } : undefined} />
                  </Button>
                ) : (
                  column?.label
                )}
              </TableHead>
            );
          })}
        </TableRow>
      </TableHeader>
      {!empty && (
        <TableBody ref={lignesEgales} data-virtual={virtual || undefined}>
          {before > 0 && (
            <TableRow aria-hidden data-free className={css.spacer}>
              <TableCell colSpan={span} style={{ height: before }} />
            </TableRow>
          )}
          {shown.map(({ row, index }) => {
            const detail = virtual ? null : props.detail?.(row.original);
            return (
              <Fragment key={row.id}>
                <TableRow
                  data-index={virtual ? index : undefined}
                  data-free={props.ownHeights || undefined}
                  ref={virtual ? virtualizer.measureElement : undefined}
                  aria-rowindex={virtual ? index + 2 : undefined}
                  data-state={row.getIsSelected() ? 'selected' : undefined}
                  data-active={row.id === props.activeRowId || undefined}
                  data-striped={(striped && index % 2 === 1) || undefined}
                  data-clickable={onRow ? true : undefined}
                  {...(props.opens ? ligneCliquable : { onClick: onRow ? () => onRow(row.original) : undefined })}
                  onDoubleClick={props.onRowOpen ? () => props.onRowOpen?.(row.original) : undefined}
                >
                  {selection && (
                    <TableCell className={css.check} onClick={(event) => event.stopPropagation()}>
                      <Case
                        hideLabel
                        label={`Sélectionner ${props.rowLabel?.(row.original) ?? row.id}`}
                        checked={row.getIsSelected()}
                        disabled={!row.getCanSelect()}
                        onToggle={(next) => row.toggleSelected(next)}
                      />
                    </TableCell>
                  )}
                  {columns.map((column) => (
                    <TableCell
                      key={column.key}
                      data-align={column.align}
                      data-label={column.label}
                      data-opens={column.key === props.opens ? '' : undefined}
                      data-card={column.card}
                    >
                      {column.render ? column.render(row.original) : <Cell value={column.value?.(row.original) ?? '—'} type={column.type} />}
                    </TableCell>
                  ))}
                </TableRow>
                {detail && (
                  <TableRow data-free className={css.detailRow}>
                    <TableCell colSpan={span} className={css.detail}>
                      {detail}
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
          {after > 0 && (
            <TableRow aria-hidden data-free className={css.spacer}>
              <TableCell colSpan={span} style={{ height: after }} />
            </TableRow>
          )}
        </TableBody>
      )}
    </Table>
  );
}

function Cell({ value, type = 'text' }: { value: CellValue | string; type?: CellValue['type'] }) {
  const cell = typeof value === 'string' ? { text: value } : value;
  const kind = cell.type ?? type;
  if (kind === 'badge') return <Badge label={cell.text} tone={cell.tone} />;
  if (kind === 'status') return <Statut label={cell.text} tone={cell.tone} />;
  return (
    <span className={css.cell}>
      <span className={css.value} data-strong={cell.strong || undefined} data-mono={cell.mono || undefined}>
        {cell.identifier ? <Identifiant value={cell.text} /> : <TexteIdentifiants text={cell.text} />}
      </span>
      {cell.sub && (
        <span className={css.sub}>
          <TexteIdentifiants text={cell.sub} values={cell.subIdentifiers} />
        </span>
      )}
    </span>
  );
}
