import { lazy, Suspense, type CSSProperties } from 'react';
import { Chiffre } from './Chiffre';
import { Link } from 'react-router';
import css from './Repartition.module.css';

// The ring is only loaded with it.
const AnneauRepartition = lazy(() => import('./AnneauRepartition').then((module) => ({ default: module.AnneauRepartition })));

export interface RepartitionProps {
  /** A share each, in the order of the legend; `href` makes its line a link (the list it counts, for example). */
  data: { name: string; value: number; color: string; href?: string }[];
  /** What is said of the ring to screen readers, before each share. */
  label: string;
  /** How a value is written. @default the number in fr-FR */
  valueFormatter?: (value: number) => string;
  /** Width of the ring in px. @default 136 */
  size?: number;
}

/** Shares of a whole as a ring (Mantine DonutChart), each figure written in the legend beside it (13/12/2026). */
export function Repartition({ data, label, valueFormatter = (value) => value.toLocaleString('fr-FR'), size = 136 }: RepartitionProps) {
  return (
    <div className={css.repartition}>
      <div
        role="img"
        aria-label={`${label} : ${data.map((item) => `${item.name} ${valueFormatter(item.value)}`).join(', ')}`}
        className={css.chart}
        style={{ '--repartition-taille': `${size / 16}rem` } as CSSProperties}
      >
        <Suspense fallback={null}>
          <AnneauRepartition data={data} size={size} />
        </Suspense>
      </div>
      <ul className={css.legend}>
        {data.map((item) => {
          const content = (
            <>
              <span aria-hidden className={css.dot} style={{ background: item.color }} />
              <span className={css.name}>{item.name}</span>{' '}
              <strong className={css.value}>
                <Chiffre value={valueFormatter(item.value)} />
              </strong>
            </>
          );
          return (
            <li key={item.name}>
              {item.href ? (
                <Link to={item.href} className={css.item}>
                  {content}
                </Link>
              ) : (
                <span className={css.item}>{content}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
