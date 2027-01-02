import { use, useState, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import { AffichageCompact } from './compact';
import { PaginationContent, PaginationEllipsis, PaginationItem, PaginationLink, Pagination as Base } from './shadcn/pagination';
import { NativeSelect } from './shadcn/input';
import css from './Pagination.module.css';
import selection from './Selection.module.css';

export interface PaginationProps {
  total: number;
  page: number;
  size: number;
  unit?: string;
  label?: string;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
  /** Page sizes offered, the first where the list starts: `PAGE_SIZES` unless a short panel wants fewer lines. */
  sizes?: readonly number[];
}
/** Page sizes offered; the first one is where a list starts. */
export const PAGE_SIZES = [25, 50, 100] as const;
const fr = (value: number) => value.toLocaleString('fr-FR');

export function Pagination({ total, page: rawPage, size, unit = 'éléments', label = 'Pagination', onPage, onSize, sizes = PAGE_SIZES }: PaginationProps) {
  const count = Math.max(1, Math.ceil(total / size));
  const page = Math.min(count, Math.max(1, rawPage));
  const numbers = [...new Set([1, page - 1, page, page + 1, count])].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
  const from = (page - 1) * size + 1;
  // Nothing to turn nor to resize: the count alone.
  const alone = use(AffichageCompact) && total <= (sizes[0] ?? size);
  return (
    <Base aria-label={label} className={css.root}>
      <span aria-live="polite" className={css.range}>
        {total === 0 ? `Aucun ${unit}` : `${fr(from)}–${fr(Math.min(total, page * size))} sur ${fr(total)} ${unit}`}
      </span>
      {!alone && (
        <div className={css.right}>
          <label className={css.size}>
            Lignes par page
            <NativeSelect
              value={size}
              onChange={(event) => onSize(Number(event.currentTarget.value))}
              className={`${css.select} ${selection.selection} w-auto`}
            >
              {sizes.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </NativeSelect>
          </label>
          <div className={css.nav}>
            <Bouton variant="secondary" size="sm" icon="chevron-left" iconOnly label="Page précédente" disabled={page <= 1} onPress={() => onPage(page - 1)} />
            <PaginationContent className={css.pages}>
              {numbers.map((n, index) => (
                <PaginationItem key={n}>
                  {index > 0 && n - (numbers[index - 1] ?? 0) > 1 && <PaginationEllipsis className={css.gap} />}
                  <PaginationLink aria-label={`Page ${n}`} isActive={n === page} className={css.page} onClick={() => onPage(n)}>
                    {n}
                  </PaginationLink>
                </PaginationItem>
              ))}
            </PaginationContent>
            <span className={css.compact}>
              Page {page} / {count}
            </span>
            <Bouton
              variant="secondary"
              size="sm"
              icon="chevron-right"
              iconOnly
              label="Page suivante"
              disabled={page >= count}
              onPress={() => onPage(page + 1)}
            />
          </div>
        </div>
      )}
    </Base>
  );
}

/**
 * Pages of a list the browser holds whole. The bar only appears once the list is longer than the first page size,
 * so a short list looks as it did. A new `restartOn` (the filters, as text) or `restart()` goes back to the first page.
 */
export function usePages<T>(
  rows: readonly T[],
  unit: string,
  label: string,
  restartOn = '',
  sizes: readonly number[] = PAGE_SIZES,
  /** The bar under a short list too, as « Débiteurs » (02/01/2027). */
  always = false,
): { shown: T[]; bar: ReactNode; restart: () => void } {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<number>(sizes[0] ?? PAGE_SIZES[0]);
  const [filters, setFilters] = useState(restartOn);
  if (filters !== restartOn) {
    setFilters(restartOn);
    setPage(1);
  }
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / size)));
  const shown = rows.slice((current - 1) * size, current * size);
  const bar =
    always || rows.length > (sizes[0] ?? PAGE_SIZES[0]) ? (
      <Pagination
        total={rows.length}
        page={current}
        size={size}
        unit={unit}
        label={label}
        sizes={sizes}
        onPage={setPage}
        onSize={(next) => {
          setSize(next);
          setPage(1);
        }}
      />
    ) : null;
  return { shown, bar, restart: () => setPage(1) };
}
