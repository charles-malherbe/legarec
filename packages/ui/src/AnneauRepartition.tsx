import { Cell, Pie, PieChart } from 'recharts';
import css from './Repartition.module.css';

export interface AnneauRepartitionProps {
  data: { name: string; value: number; color: string }[];
  size: number;
}

/** The ring of `Repartition` (Recharts, 19/12/2026), loaded with it: its figures are in the legend beside it. */
export function AnneauRepartition({ data, size }: AnneauRepartitionProps) {
  const shown = data.filter((item) => item.value > 0);
  // Nothing yet: an empty ring rather than nothing at all.
  const drawn = shown.length > 0 ? shown : [{ name: '', value: 1, color: 'var(--surface-3)' }];
  const thickness = Math.round(size / 6);
  return (
    <div className={css.ring} aria-hidden>
      <PieChart width={size} height={size} accessibilityLayer={false}>
        <Pie
          rootTabIndex={-1}
          data={drawn}
          dataKey="value"
          nameKey="name"
          innerRadius={size / 2 - thickness}
          outerRadius={size / 2}
          startAngle={90}
          endAngle={-270}
          stroke="var(--surface)"
          strokeWidth={2}
          isAnimationActive={false}
        >
          {drawn.map((item, index) => (
            <Cell key={`${item.name}-${index}`} fill={item.color} />
          ))}
        </Pie>
      </PieChart>
    </div>
  );
}
