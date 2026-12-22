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
  /** How the figure moved (« +12,4 % vs novembre »), on its own line under it. */
  trend?: { text: string; tone?: IndicTone };
  tone?: IndicTone;
  subTone?: IndicTone;
  bar?: number;
  barTone?: ProgressionProps['tone'];
  loading?: boolean;
  variant?: 'tile' | 'cell';
  size?: 'md' | 'lg';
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
      {trend && !loading && (
        <span className={css.trend} data-tone={trend.tone ?? 'default'}>
          {trend.text}
        </span>
      )}
      {bar !== undefined && <Progression value={bar} tone={barTone} label={label} />}
      {sub && (
        <span className={css.sub} data-tone={subTone}>
          {wholeEuros(sub)}
        </span>
      )}
    </>
  );
  return onPress ? (
    <UnstyledButton className={css.root} data-variant={variant} style={layout} aria-pressed={pressed} onClick={onPress}>
      {content}
    </UnstyledButton>
  ) : (
    <div className={css.root} data-variant={variant} style={layout}>
      {content}
    </div>
  );
}
