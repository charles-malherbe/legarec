import { BarChart } from '@mantine/charts';
import '@mantine/charts/styles.layer.css';

export interface BarresGroupeesProps {
  data: { label: string; values: number[] }[];
  series: { name: string; color: string }[];
  /** A line a period, its bars from left to right: when the chart is narrow for its text. */
  rows?: boolean;
}

/** The bars of `HistogrammeGroupe` (Mantine BarChart), loaded with it: the periods and their figures are written in the page. */
export function BarresGroupees({ data, series, rows = false }: BarresGroupeesProps) {
  // Keys of their own: a name with a dot would be read by the chart as a path.
  const keys = series.map((_, index) => `s${index}`);
  const amounts = { domain: [0, (highest: number) => Math.max(highest, 1) * 1.05] as [number, (highest: number) => number] };
  return (
    <BarChart
      aria-hidden
      h="100%"
      orientation={rows ? 'vertical' : 'horizontal'}
      data={data.map((item) => ({ label: item.label, ...Object.fromEntries(keys.map((key, index) => [key, item.values[index] ?? 0])) }))}
      dataKey="label"
      series={series.map((item, index) => ({ name: keys[index] ?? `s${index}`, color: item.color }))}
      withXAxis={false}
      withYAxis={false}
      gridAxis="none"
      withTooltip={false}
      accessibilityLayer={false}
      maxBarWidth={rows ? 18 : 40}
      {...(rows ? { xAxisProps: amounts } : { yAxisProps: amounts })}
      // No margin: each period stands exactly at its column, or its line, written in the page.
      barChartProps={{ margin: { top: 0, right: 0, bottom: 0, left: 0 }, barCategoryGap: rows ? '22%' : '20%', barGap: 2 }}
      barProps={{ radius: rows ? [0, 3, 3, 0] : [3, 3, 0, 0] }}
    />
  );
}
