import { DonutChart } from '@mantine/charts';
import '@mantine/charts/styles.layer.css';
import css from './Repartition.module.css';

export interface AnneauRepartitionProps {
  data: { name: string; value: number; color: string }[];
  size: number;
}

/** The ring of `Repartition` (Mantine DonutChart), loaded with it: its figures are in the legend beside it. */
export function AnneauRepartition({ data, size }: AnneauRepartitionProps) {
  const shown = data.filter((item) => item.value > 0);
  return (
    <DonutChart
      // Nothing yet: an empty ring rather than nothing at all.
      data={shown.length > 0 ? shown : [{ name: '', value: 1, color: 'var(--surface-3)' }]}
      size={size}
      thickness={Math.round(size / 6)}
      withTooltip={false}
      accessibilityLayer={false}
      strokeColor="var(--surface)"
      strokeWidth={2}
      classNames={{ root: css.ring }}
    />
  );
}
