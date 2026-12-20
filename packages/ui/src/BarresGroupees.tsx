import { Bar, BarChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';

export interface BarresGroupeesProps {
  data: { label: string; values: number[] }[];
  series: { name: string; color: string }[];
  /** A line a period, its bars from left to right: when the chart is narrow for its text. */
  rows?: boolean;
}

/** The bars of `HistogrammeGroupe` (Recharts, 19/12/2026), loaded with it: the periods and their figures are written in the page. */
export function BarresGroupees({ data, series, rows = false }: BarresGroupeesProps) {
  // Keys of their own: a name with a dot would be read by the chart as a path.
  const keys = series.map((_, index) => `s${index}`);
  const domain: [number, (highest: number) => number] = [0, (highest) => Math.max(highest, 1) * 1.05];
  return (
    <ResponsiveContainer width="100%" height="100%" aria-hidden>
      <BarChart
        layout={rows ? 'vertical' : 'horizontal'}
        data={data.map((item) => ({ label: item.label, ...Object.fromEntries(keys.map((key, index) => [key, item.values[index] ?? 0])) }))}
        accessibilityLayer={false}
        // No margin: each period stands exactly at its column, or its line, written in the page.
        margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
        barCategoryGap={rows ? '22%' : '20%'}
        barGap={2}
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
        {series.map((item, index) => (
          <Bar
            key={keys[index]}
            dataKey={keys[index] ?? `s${index}`}
            fill={item.color}
            maxBarSize={rows ? 18 : 40}
            radius={rows ? [0, 3, 3, 0] : [3, 3, 0, 0]}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
