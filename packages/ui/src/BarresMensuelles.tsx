import { Bar, BarChart, Cell, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from 'recharts';

export interface BarresMensuellesProps {
  data: { label: string; amount: number }[];
  target?: number;
  /** A line a month, its bar from left to right: when the chart is narrow for its text. */
  rows?: boolean;
}

/** The bars of `HistogrammeMensuel` (Recharts, 19/12/2026), loaded with it: the months and their figures are written in the page. */
export function BarresMensuelles({ data, target, rows = false }: BarresMensuellesProps) {
  // The goal stays in sight when no month reached it.
  const domain: [number, (highest: number) => number] = [0, (highest) => Math.max(highest, target ?? 0, 1) * 1.075];
  return (
    <ResponsiveContainer width="100%" height="100%" aria-hidden>
      <BarChart
        layout={rows ? 'vertical' : 'horizontal'}
        data={data}
        accessibilityLayer={false}
        // No margin: each bar stands exactly at its month, written in the page.
        margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
        barCategoryGap={rows ? '30%' : '20%'}
      >
        {rows ? (
          <>
            <XAxis type="number" hide domain={domain} />
            <YAxis type="category" dataKey="label" hide />
          </>
        ) : (
          <>
            <XAxis type="category" dataKey="label" hide />
            <YAxis type="number" hide domain={domain} />
          </>
        )}
        <Bar dataKey="amount" maxBarSize={rows ? 28 : 52} radius={rows ? [0, 4, 4, 0] : [4, 4, 0, 0]} isAnimationActive={false}>
          {data.map((item, index) => (
            // The month in progress, the last one, in the colour of the brand.
            <Cell key={item.label} fill={index === data.length - 1 ? 'var(--marine)' : 'var(--data-1)'} />
          ))}
        </Bar>
        {target ? <ReferenceLine {...(rows ? { x: target } : { y: target })} stroke="var(--text-3)" strokeDasharray="6 4" strokeWidth={2} /> : null}
      </BarChart>
    </ResponsiveContainer>
  );
}
