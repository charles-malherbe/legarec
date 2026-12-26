import type { ReactNode } from 'react';
import { lignesEgales } from './lignesEgales';
import css from './Matrice.module.css';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from './shadcn/table';
import type { LayoutProps } from './types';

export interface MatriceColumn {
  key: string;
  label: string;
  /** Under the label in the header, and after it on each card: « Votre rôle ». */
  note?: string;
}
export interface MatriceRow {
  key: string;
  label: string;
  /** A precision under the label of the row. */
  detail?: string;
  /** One cell per column, by its key. */
  cells: Record<string, ReactNode>;
}
export interface MatriceGroup {
  key: string;
  title: string;
  rows: MatriceRow[];
}
export interface MatriceProps extends LayoutProps {
  caption: string;
  hideCaption?: boolean;
  /** Header of the first column, the one of the rows: « Action ». */
  rowHeader: string;
  columns: MatriceColumn[];
  groups: MatriceGroup[];
  /** Key of the column set apart on a pale background, the role of whoever reads for one. */
  highlight?: string;
}

/**
 * A matrix of rows against a few columns, its rows grouped by theme (Paramètres › Rôles et permissions, 13/12/2026).
 * The table scrolls in its own box, its header and its first column kept in sight; when its box is narrow (under 36rem,
 * so it follows the text size) and from 150 % of text, each row becomes a card that names each column before its cell.
 */
export function Matrice({ caption, hideCaption, rowHeader, columns, groups, highlight, layout }: MatriceProps) {
  return (
    <div className={css.root} style={layout}>
      <Table ref={lignesEgales} className={css.table} container={{ role: 'group', 'aria-label': caption, tabIndex: 0, className: css.scroll }}>
        <TableCaption className={hideCaption ? css.hidden : css.caption}>{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">{rowHeader}</TableHead>
            {columns.map((column) => (
              <TableHead key={column.key} scope="col" data-highlight={column.key === highlight || undefined}>
                <span className={css.head}>
                  <span>{column.label}</span>
                  {column.note && (
                    <>
                      {' '}
                      <span className={css.note}>{column.note}</span>
                    </>
                  )}
                </span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {groups.map((group) => (
          <TableBody key={group.key}>
            <TableRow data-free className={css.group}>
              <TableHead scope="rowgroup" colSpan={columns.length + 1}>
                <span>{group.title}</span>
              </TableHead>
            </TableRow>
            {group.rows.map((row) => (
              <TableRow key={row.key}>
                <TableHead scope="row">
                  <span className={css.action}>
                    <span>{row.label}</span>
                    {row.detail && (
                      <>
                        {' '}
                        <span className={css.detail}>{row.detail}</span>
                      </>
                    )}
                  </span>
                </TableHead>
                {columns.map((column) => (
                  <TableCell
                    key={column.key}
                    data-label={column.note ? `${column.label} · ${column.note}` : column.label}
                    data-highlight={column.key === highlight || undefined}
                  >
                    {row.cells[column.key]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        ))}
      </Table>
    </div>
  );
}
