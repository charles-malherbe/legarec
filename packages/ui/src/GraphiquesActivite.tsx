import { Heatmap, RadialBarChart } from '@mantine/charts';
import '@mantine/charts/styles.layer.css';
import { useEffect, useRef } from 'react';
import css from './ActiviteCollaborateur.module.css';

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
/** Sunday first, as the chart turns them. */
const DAYS = ['Dim', 'Lun', '', 'Mer', '', 'Ven', ''];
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
/** A square a day, the darker the more was done (Mantine Heatmap). */
export function CarteChaleur({ from, to, values, label, describe }: CarteChaleurProps) {
  const chart = useRef<SVGSVGElement>(null);
  // On a narrow screen, the latest weeks first.
  useEffect(() => {
    const box = chart.current?.parentElement;
    if (box) box.scrollLeft = box.scrollWidth;
  }, []);
  return (
    <Heatmap
      ref={chart}
      role="img"
      aria-label={label}
      data={values}
      startDate={from}
      endDate={to}
      withOutsideDates={false}
      firstDayOfWeek={1}
      withMonthLabels
      monthLabels={MONTHS}
      withWeekdayLabels
      weekdayLabels={DAYS}
      weekdaysLabelsWidth={32}
      monthsLabelsHeight={18}
      rectSize={15}
      gap={3}
      rectRadius={3}
      colors={COLORS}
      withLegend
      legendLabels={['Moins', 'Plus']}
      withTooltip
      getTooltipLabel={({ date, value }) => describe(date, value ?? 0)}
      classNames={{ root: css.heat, weekdayLabel: css.heatLabel, monthLabel: css.heatLabel, legendLabel: css.heatLabel }}
    />
  );
}

export interface AnneauxProps {
  rings: { name: string; percent: number; color: string }[];
  label: string;
}
/** A ring a goal, full once reached (Mantine RadialBarChart). */
export function Anneaux({ rings, label }: AnneauxProps) {
  return (
    <div role="img" aria-label={label} className={css.rings}>
      <RadialBarChart
        h="100%"
        // The innermost ring, full: the chart measures the others against it, else the best of them would look reached.
        data={[{ name: 'Objectif', percent: 100, color: 'var(--data-1)' }, ...rings]}
        dataKey="percent"
        barSize={16}
        classNames={{ root: css.ringsChart }}
        withTooltip={false}
        accessibilityLayer={false}
      />
    </div>
  );
}
