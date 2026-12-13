import { BarChart } from '@mantine/charts';
import '@mantine/charts/styles.layer.css';

export interface BarresMensuellesProps {
  data: { label: string; amount: number }[];
  target?: number;
  /** A line a month, its bar from left to right: when the chart is narrow for its text. */
  rows?: boolean;
}

/** The bars of `HistogrammeMensuel` (Mantine BarChart), loaded with it: the months and their figures are written in the page. */
export function BarresMensuelles({ data, target, rows = false }: BarresMensuellesProps) {
  // The goal stays in sight when no month reached it.
  const amounts = { domain: [0, (highest: number) => Math.max(highest, target ?? 0, 1) * 1.075] as [number, (highest: number) => number] };
  return (
    <BarChart
      aria-hidden
      h="100%"
      orientation={rows ? 'vertical' : 'horizontal'}
      data={data.map((item, index) => ({ ...item, color: index === data.length - 1 ? 'var(--marine)' : 'var(--data-1)' }))}
      dataKey="label"
      series={[{ name: 'amount', color: 'var(--data-1)' }]}
      withXAxis={false}
      withYAxis={false}
      gridAxis="none"
      withTooltip={false}
      accessibilityLayer={false}
      maxBarWidth={rows ? 28 : 52}
      {...(rows ? { xAxisProps: amounts } : { yAxisProps: amounts })}
      // No margin: each bar stands exactly at its month, written in the page.
      barChartProps={{ margin: { top: 0, right: 0, bottom: 0, left: 0 }, barCategoryGap: rows ? '30%' : '20%' }}
      barProps={{ radius: rows ? [0, 4, 4, 0] : [4, 4, 0, 0] }}
      referenceLines={target ? [{ ...(rows ? { x: target } : { y: target }), color: 'var(--or)', strokeDasharray: '6 4', strokeWidth: 2 }] : []}
    />
  );
}
