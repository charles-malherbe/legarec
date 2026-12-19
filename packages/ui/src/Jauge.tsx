import type { ReactNode } from 'react';
import { Pie, PieChart } from 'recharts';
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

const START = 210;
const END = -30;
/** In degrees, about 3 px. */
const GOAL_WIDTH = 8;

/** A rate or a goal as a gauge (13/12/2026; an open ring of Recharts since 19/12/2026), its figure written beside it. */
export function Jauge({ value, max = 100, target, label, children, size = 56, tone }: JaugeProps) {
  const thickness = Math.max(6, Math.round(size / 7));
  const outer = size / 2;
  const inner = outer - thickness;
  const center = { x: size / 2, y: outer };
  const share = (amount: number) => Math.min(Math.max(amount, 0), max) / (max || 1);
  // From the lower left to the lower right, as a speedometer: two thirds of a ring.
  const angleOf = (amount: number) => START - (START - END) * share(amount);
  const arc = { cx: center.x, cy: center.y, innerRadius: inner, outerRadius: outer, dataKey: 'v', isAnimationActive: false, stroke: 'none' };
  const goal = target === undefined ? null : angleOf(target);
  return (
    <div className={css.jauge}>
      {/* An image that says its figure: a meter would say the value cut at the end of its arc. */}
      <div role="img" aria-label={label} className={css.chart}>
        {/* No margin: the one of Recharts moves the ring down, and its foot out of the frame. */}
        <PieChart
          width={size}
          height={Math.ceil(outer * 1.5 + thickness / 2)}
          margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
          accessibilityLayer={false}
          aria-hidden
        >
          <Pie rootTabIndex={-1} {...arc} data={[{ v: 1 }]} startAngle={START} endAngle={END} fill="var(--data-1)" cornerRadius={thickness / 2} />
          {share(value) > 0 && (
            <Pie
              rootTabIndex={-1}
              {...arc}
              data={[{ v: 1 }]}
              startAngle={START}
              endAngle={angleOf(value)}
              fill={tone ? FILLED[tone] : 'var(--marine-text)'}
              cornerRadius={thickness / 2}
            />
          )}
          {goal !== null && (
            // A slice as the others, drawn after them: a line of its own would be hidden behind the arc.
            <Pie
              rootTabIndex={-1}
              {...arc}
              innerRadius={inner - 2}
             
              data={[{ v: 1 }]}
              startAngle={goal + GOAL_WIDTH / 2}
              endAngle={goal - GOAL_WIDTH / 2}
              fill="var(--or)"
            />
          )}
        </PieChart>
      </div>
      <div className={css.text}>{children}</div>
    </div>
  );
}
