import type { BillingPeriod } from '@legarec/contracts';
import { BILLING_PERIODS_BACK } from '@legarec/contracts';
import { Toolbar } from '@legarec/ui';
import { capital, PERIODS } from './billingFigures';

/** Which period the figures are about: month, quarter or year, the current one or one before. */
export function PeriodBar({
  period,
  back,
  label,
  onChange,
}: {
  period: BillingPeriod;
  back: number;
  label: string;
  onChange: (period: BillingPeriod, back: number) => void;
}) {
  return (
    <Toolbar
      main
      label="Période des statistiques"
      tabsLabel="Période"
      noSearch
      // The digits are those of the list under it.
      digitKeys={false}
      period={{
        label: capital(label),
        prev: () => onChange(period, Math.min(back + 1, BILLING_PERIODS_BACK)),
        next: () => onChange(period, Math.max(back - 1, 0)),
        today: () => onChange(period, 0),
      }}
      tabs={PERIODS.map(([id, name]) => ({ label: name, selected: id === period, pick: () => onChange(id, 0) }))}
    />
  );
}
