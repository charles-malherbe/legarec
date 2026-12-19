import type { ReactNode } from 'react';
import { Customized, Pie, PieChart } from 'recharts';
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

/** A rate or a goal as a gauge (13/12/2026; a half ring of Recharts since 19/12/2026), its figure written beside it. */
export function Jauge({ value, max = 100, target, label, children, size = 56, tone }: JaugeProps) {
  const thickness = Math.max(6, Math.round(size / 7));
  const outer = size / 2;
  const inner = outer - thickness;
  const center = { x: size / 2, y: outer };
  const share = (amount: number) => Math.min(Math.max(amount, 0), max) / (max || 1);
  // From the left (180°) to the right (0°), as a speedometer.
  const angleOf = (amount: number) => 180 - 180 * share(amount);
  const at = (radius: number, angle: number) => ({
    x: center.x + radius * Math.cos((angle * Math.PI) / 180),
    y: center.y - radius * Math.sin((angle * Math.PI) / 180),
  });
  const arc = { cx: center.x, cy: center.y, innerRadius: inner, outerRadius: outer, dataKey: 'v', isAnimationActive: false, stroke: 'none' };
  const goal = target === undefined ? null : { from: at(inner - 2, angleOf(target)), to: at(outer + 2, angleOf(target)) };
  return (
    <div className={css.jauge}>
      {/* An image that says its figure: a meter would say the value cut at the end of its arc. */}
      <div role="img" aria-label={label} className={css.chart}>
        <PieChart width={size} height={outer + 3} accessibilityLayer={false} aria-hidden>
          <Pie rootTabIndex={-1} {...arc} data={[{ v: 1 }]} startAngle={180} endAngle={0} fill="var(--data-1)" cornerRadius={thickness / 2} />
          {share(value) > 0 && (
            <Pie
              rootTabIndex={-1}
              {...arc}
              data={[{ v: 1 }]}
              startAngle={180}
              endAngle={angleOf(value)}
              fill={tone ? FILLED[tone] : 'var(--marine-text)'}
              cornerRadius={thickness / 2}
            />
          )}
          {goal && (
            <Customized
              component={() => (
                <line x1={goal.from.x} y1={goal.from.y} x2={goal.to.x} y2={goal.to.y} stroke="var(--or)" strokeWidth={3} strokeLinecap="round" />
              )}
            />
          )}
        </PieChart>
      </div>
      <div className={css.text}>{children}</div>
    </div>
  );
}
