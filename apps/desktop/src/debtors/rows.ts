import type { CaseListItem } from '@legarec/contracts';

/** What the list can be sorted by: the columns whose order means something. */
export type SortKey = 'name' | 'amount' | 'late' | 'risk';
export interface Sort {
  key: SortKey;
  /** The largest, the latest, the riskiest first; a name from A to Z when false. */
  down: boolean;
}

const VALUES: Record<SortKey, (row: CaseListItem) => string | number> = {
  name: (row) => row.name,
  amount: (row) => row.amount,
  late: (row) => row.daysLate ?? -1,
  risk: (row) => row.bodaccScore ?? -1,
};
const words = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

/** The rows as the API orders them, or by the column chosen; equal rows keep the order of the API. */
export function sorted(rows: readonly CaseListItem[], sort: Sort | null): CaseListItem[] {
  if (!sort) return [...rows];
  const value = VALUES[sort.key];
  const way = sort.down ? -1 : 1;
  return rows
    .map((row, at) => ({ row, at }))
    .sort((a, b) => {
      const [x, y] = [value(a.row), value(b.row)];
      const order = typeof x === 'string' || typeof y === 'string' ? words.compare(String(x), String(y)) : x - y;
      return order * way || a.at - b.at;
    })
    .map(({ row }) => row);
}

/** A first click on a column sorts it the way that is read most (a name from A, an amount from the largest), a second the other way, a third gives the order of the API back. */
export function nextSort(current: Sort | null, key: SortKey): Sort | null {
  const first = key !== 'name';
  if (current?.key !== key) return { key, down: first };
  return current.down === first ? { key, down: !first } : null;
}

/** Where the keys of a list lead from a row: the arrows, a screen up or down, the first and the last row. */
export function moved(count: number, from: number, key: string, screen = 10): number | null {
  if (count === 0) return null;
  const at = Math.max(from, 0);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + screen, PageUp: at - screen, Home: 0, End: count - 1 }[key];
  if (to === undefined) return null;
  return Math.min(Math.max(to, 0), count - 1);
}
