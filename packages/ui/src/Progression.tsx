import { Chiffre } from './Chiffre';
import css from './Progression.module.css';
import { Progress } from './shadcn/progress';
import type { LayoutProps } from './types';

export interface ProgressionProps extends LayoutProps {
  value: number;
  tone?: 'or' | 'marine' | 'success' | 'warning' | 'danger' | 'info' | 'teal' | 'neutral';
  label?: string;
  size?: 'sm' | 'md';
  showValue?: boolean;
}

export function Progression({ value, tone = 'marine', label = 'Progression', size = 'sm', showValue, layout }: ProgressionProps) {
  const now = Math.max(0, Math.min(100, Math.round(value) || 0));
  return (
    <div className={css.root} style={layout}>
      {/* The progress bar of Radix, as shadcn/ui draws it (19/12/2026), named by its label. */}
      <Progress
        value={now}
        max={100}
        getValueLabel={(current) => `${current} %`}
        aria-label={label}
        className={css.track}
        data-size={size}
        barClass={css.bar}
        tone={tone}
      />
      {showValue && (
        <span className={css.value}>
          <Chiffre value={`${now} %`} />
        </span>
      )}
    </div>
  );
}
