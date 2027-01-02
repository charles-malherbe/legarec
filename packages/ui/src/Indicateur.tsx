import { UnstyledButton } from './shadcn/unstyled-button';
import { wholeEuros } from '@legarec/contracts';
import { Chiffre } from './Chiffre';
import { Squelette } from './Squelette';
import { Progression, type ProgressionProps } from './Progression';
import css from './Indicateur.module.css';
import type { LayoutProps } from './types';

type IndicTone = 'default' | 'success' | 'danger' | 'warning' | 'marine';
export interface IndicateurProps extends LayoutProps {
  label: string;
  value: string;
  sub?: string;
  /** How the figure moved (« +12,4 % vs novembre »), under it. */
  trend?: { text: string; tone?: IndicTone };
  tone?: IndicTone;
  subTone?: IndicTone;
  bar?: number;
  barTone?: ProgressionProps['tone'];
  loading?: boolean;
  variant?: 'tile' | 'cell';
  /** `line`: the label and its precision on the left, the figure on the right, for a row opened on demand (26/12/2026). */
  size?: 'md' | 'lg' | 'line';
  /** The figure leads to what it counts: it becomes a button, `pressed` while that is what the page shows. */
  onPress?: () => void;
  pressed?: boolean;
}

export function Indicateur({
  label,
  value,
  sub,
  trend,
  tone = 'default',
  subTone = 'default',
  bar,
  barTone = 'marine',
  loading,
  variant = 'tile',
  size = 'md',
  layout,
  onPress,
  pressed,
}: IndicateurProps) {
  const content = (
    <>
      <span className={css.label}>{label}</span>
      {loading ? (
        <Squelette className={css.skeleton} />
      ) : (
        <span title={wholeEuros(value)} className={css.value} data-tone={tone} data-size={size}>
          <Chiffre value={wholeEuros(value)} />
        </span>
      )}
      {/* No room for a bar on a thin row: the figure says the same. */}
      {bar !== undefined && size !== 'line' && <Progression value={bar} tone={barTone} label={label} />}
      {(sub || trend) && (
        // On one line with its precision while there is room: a card with a trend is no taller than the others.
        <span className={css.under}>
          {trend && !loading && (
            <span className={css.trend} data-tone={trend.tone ?? 'default'}>
              {trend.text}
            </span>
          )}
          {sub && (
            <span className={css.sub} data-tone={subTone}>
              {wholeEuros(sub)}
            </span>
          )}
        </span>
      )}
    </>
  );
  return onPress ? (
    <UnstyledButton
      className={css.root}
      data-variant={variant}
      data-line={size === 'line' || undefined}
      style={layout}
      aria-pressed={pressed}
      onClick={onPress}
    >
      {content}
    </UnstyledButton>
  ) : (
    <div className={css.root} data-variant={variant} data-line={size === 'line' || undefined} style={layout}>
      {content}
    </div>
  );
}
