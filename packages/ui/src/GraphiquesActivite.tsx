import { useEffect, useRef, type CSSProperties } from 'react';
import { PolarAngleAxis, RadialBar, RadialBarChart, ResponsiveContainer } from 'recharts';
import css from './ActiviteCollaborateur.module.css';

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
/** Monday first; one name in two, as the calendar had them. */
const DAYS = ['Lun', '', 'Mer', '', 'Ven', '', 'Dim'];
const EMPTY = 'var(--surface-3)';
const COLORS = ['var(--data-1)', 'var(--data-2)', 'var(--data-3)', 'var(--marine-text)'];

export interface CarteChaleurProps {
  from: string;
  to: string;
  /** What was done each day, by its date. */
  values: Record<string, number>;
  /** What is said of it to screen readers. */
  label: string;
  /** What is said of a day under the mouse. */
  describe: (day: string, value: number) => string;
}
const iso = (date: Date) => date.toISOString().slice(0, 10);
const utc = (day: string) => new Date(`${day}T00:00:00Z`);

/**
 * A square a day, the darker the more was done (19/12/2026: a grid of our own, in place of the Heatmap of Mantine): a
 * column a week from Monday, the months above, the days of the week beside, « Moins … Plus » under it.
 */
export function CarteChaleur({ from, to, values, label, describe }: CarteChaleurProps) {
  const chart = useRef<HTMLDivElement>(null);
  // On a narrow screen, the latest weeks first.
  useEffect(() => {
    const box = chart.current?.parentElement;
    if (box) box.scrollLeft = box.scrollWidth;
  }, []);
  const start = utc(from);
  const end = utc(to);
  // Back to the Monday of the first week.
  const first = new Date(start);
  first.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));
  const weeks: (string | null)[][] = [];
  for (let day = new Date(first); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    const index = Math.floor((day.getTime() - first.getTime()) / (7 * 86_400_000));
    (weeks[index] ??= []).push(day < start ? null : iso(day));
  }
  const highest = Math.max(0, ...Object.values(values));
  const colorOf = (value: number) =>
    value <= 0 || highest === 0 ? EMPTY : COLORS[Math.min(COLORS.length - 1, Math.floor((value / highest) * COLORS.length - 1e-9))]!;
  // A month is named above the first week that starts in it.
  const named = weeks.map((week, index) => {
    const day = week.find(Boolean);
    const month = day ? Number(day.slice(5, 7)) - 1 : -1;
    const before = weeks[index - 1]?.find(Boolean);
    return day && (!before || Number(before.slice(5, 7)) - 1 !== month) ? MONTHS[month] : '';
  });
  // A week is narrower than the name of its month: the end of a month, with the next one named just after, goes without.
  const months = named.map((month, index) => (named[index + 1] ? '' : month));
  return (
    <div ref={chart} role="img" aria-label={label} className={css.heat} style={{ '--heat-weeks': weeks.length } as CSSProperties}>
      <span />
      {months.map((month, index) => (
        <span key={`m${index}`} className={css.heatLabel} data-month>
          {month}
        </span>
      ))}
      {DAYS.map((name, row) => (
        <Row key={name || `d${row}`} name={name} row={row} weeks={weeks} values={values} colorOf={colorOf} describe={describe} />
      ))}
      <span className={css.heatLegend}>
        <span className={css.heatLabel}>Moins</span>
        {[EMPTY, ...COLORS].map((color) => (
          <span key={color} className={css.heatCell} style={{ background: color }} />
        ))}
        <span className={css.heatLabel}>Plus</span>
      </span>
    </div>
  );
}

function Row({
  name,
  row,
  weeks,
  values,
  colorOf,
  describe,
}: {
  name: string;
  row: number;
  weeks: (string | null)[][];
  values: Record<string, number>;
  colorOf: (value: number) => string;
  describe: (day: string, value: number) => string;
}) {
  return (
    <>
      <span className={css.heatLabel}>{name}</span>
      {weeks.map((week, index) => {
        const day = week[row];
        return day ? (
          <span key={day} className={css.heatCell} style={{ background: colorOf(values[day] ?? 0) }} title={describe(day, values[day] ?? 0)} />
        ) : (
          <span key={`e${index}`} />
        );
      })}
    </>
  );
}

export interface AnneauxProps {
  rings: { name: string; percent: number; color: string }[];
  label: string;
}
/** A ring a goal, full once reached (Recharts RadialBarChart). */
export function Anneaux({ rings, label }: AnneauxProps) {
  return (
    <div role="img" aria-label={label} className={css.rings}>
      <ResponsiveContainer width="100%" height="100%" aria-hidden>
        <RadialBarChart
          // The innermost ring, full: the others are measured against 100 %, the best of them not looking reached.
          data={[{ name: 'Objectif', percent: 100, fill: 'var(--data-1)' }, ...rings.map((ring) => ({ ...ring, fill: ring.color }))]}
          innerRadius="20%"
          outerRadius="100%"
          barSize={16}
          startAngle={90}
          endAngle={-270}
          accessibilityLayer={false}
        >
          <PolarAngleAxis type="number" domain={[0, 100]} tick={false} axisLine={false} />
          <RadialBar dataKey="percent" background={{ fill: 'var(--surface-3)' }} isAnimationActive={false} />
        </RadialBarChart>
      </ResponsiveContainer>
    </div>
  );
}
