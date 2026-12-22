import { Suspense, type CSSProperties } from 'react';
import { Chiffre } from './Chiffre';
import { Link } from 'react-router';
import css from './Repartition.module.css';
import { lazyPart } from './lazyPart';

// The ring is only loaded with it.
const AnneauRepartition = lazyPart(() => import('./AnneauRepartition'), 'AnneauRepartition');

export interface RepartitionProps {
  /** A share each, in the order of the legend; `href` makes its line a link (the list it counts, for example). */
  data: { name: string; value: number; color: string; href?: string }[];
  /** What is said of the ring to screen readers, before each share. */
  label: string;
  /** How a value is written. @default the number in fr-FR */
  valueFormatter?: (value: number) => string;
  /** Width of the ring in px. @default 136 */
  size?: number;
  /** `bar`: one line cut in shares, its legend under it (ordered steps, such as ages); `ring` otherwise. @default 'ring' */
  variant?: 'ring' | 'bar';
}

/** Shares of a whole as a ring or, since 20/12/2026, as one bar, each figure written in the legend beside it (13/12/2026). */
export function Repartition({ data, label, valueFormatter = (value) => value.toLocaleString('fr-FR'), size = 136, variant = 'ring' }: RepartitionProps) {
  const said = `${label} : ${data.map((item) => `${item.name} ${valueFormatter(item.value)}`).join(', ')}`;
  return (
    <div className={css.repartition} data-variant={variant}>
      {variant === 'bar' ? (
        <div role="img" aria-label={said} className={css.bande}>
          {data
            .filter((item) => item.value > 0)
            .map((item) => (
              <span key={item.name} className={css.part} style={{ flexGrow: item.value, background: item.color }} />
            ))}
        </div>
      ) : (
        <div role="img" aria-label={said} className={css.chart} style={{ '--repartition-taille': `${size / 16}rem` } as CSSProperties}>
          <Suspense fallback={null}>
            <AnneauRepartition data={data} size={size} />
          </Suspense>
        </div>
      )}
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
