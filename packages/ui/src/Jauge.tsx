import { GaugeChart } from '@mantine/charts';
import '@mantine/charts/styles.layer.css';
import type { ReactNode } from 'react';
import css from './Jauge.module.css';

export interface JaugeProps {
  /** The value drawn, from 0 to `max`. */
  value: number;
  /** End of the arc. @default 100 */
  max?: number;
  /** A goal, marked on the arc by a gold line: when the value may go beyond it. */
  target?: number;
  /** What is said of it to screen readers: the figure, in words. */
  label: string;
  /** The figure itself, written beside the gauge: a chart never replaces it. */
  children: ReactNode;
  /** Width of the gauge in px, which follows the size of the text. @default 56 */
  size?: number;
  /** The colour of the arc, from the tones of the theme: a level (risk) rather than a goal. @default marine */
  tone?: 'success' | 'warning' | 'danger';
}

const FILLED = { success: 'var(--solid-success)', warning: 'var(--solid-warning)', danger: 'var(--solid-danger)' } as const;

/** A rate or a goal as a gauge (Mantine GaugeChart), its figure written beside it (13/12/2026). */
export function Jauge({ value, max = 100, target, label, children, size = 56, tone }: JaugeProps) {
  return (
    <div className={css.jauge}>
      {/* An image that says its figure: the meter of Mantine would say the value cut at the end of its arc. */}
      <div role="img" aria-label={label} className={css.chart}>
        <GaugeChart
          aria-hidden
          value={value}
          max={max}
          target={target}
          size={size}
          thickness={Math.max(6, Math.round(size / 7))}
          label={null}
          roundCaps
          trackColor="var(--data-1)"
          filledColor={tone ? FILLED[tone] : 'var(--marine-text)'}
          targetColor="var(--or)"
          targetSize={3}
        />
      </div>
      <div className={css.text}>{children}</div>
    </div>
  );
}
