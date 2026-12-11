import { type BillingPeriod, type BillingStatistics, formatCents } from '@legarec/contracts';
import type { PageHeaderProps } from '@legarec/ui';

export const PERIODS: [BillingPeriod, string][] = [
  ['month', 'Mois'],
  ['quarter', 'Trimestre'],
  ['year', 'Année'],
];
/** The invoices a figure counts, shown alone in the list under it. */
export type Focus = { kind: 'issued' | 'settled' | 'due' | 'late'; label: string; from: string; to: string };
type Invoice = { date: string; settledOn?: string | null; dueOn?: string | null; left?: number };
/** Whether an invoice of the list is one of those the figure counts: as `app.billing_statistics` does. */
export function inFocus(invoice: Invoice, focus: Focus, today: string) {
  const during = (day: string) => day >= focus.from && day <= focus.to;
  if (focus.kind === 'issued') return during(invoice.date);
  if (focus.kind === 'settled') return !!invoice.settledOn && during(invoice.settledOn);
  const due = !invoice.settledOn && (invoice.left ?? 0) > 0;
  return focus.kind === 'due' ? due : due && !!invoice.dueOn && invoice.dueOn < today;
}

export const euros = (value: number) => formatCents(value, { decimals: 'never' });
export const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** « +12 % par rapport à 48 200 € (novembre 2026) »; nothing when there is nothing to compare with. */
function evolution(now: number, before: number, label: string) {
  if (before <= 0) return null;
  const percent = Math.round(((now - before) / before) * 100);
  const change = percent === 0 ? 'Stable' : `${percent > 0 ? '+' : '−'}${Math.abs(percent)} %`;
  return `${change} par rapport à ${euros(before)} (${label})`;
}

/** The figures of the invoices, for the header of the page: each one shows in the list the invoices it counts. */
export function invoiceFigures(data: BillingStatistics, focus: Focus | null, show: (next: Focus) => void): NonNullable<PageHeaderProps['stats']> {
  const leads = (count: number, kind: Focus['kind'], label: string) =>
    count > 0 ? { pressed: focus?.kind === kind, onPress: () => show({ kind, label, from: data.from, to: data.to }) } : {};
  const sub = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ');
  return [
    {
      label: `Facturé ${data.inLabel}`,
      value: `${euros(data.invoiced.net)} HT`,
      sub: sub(
        `${plural(data.invoiced.count, 'facture', 'factures')}, avoirs déduits`,
        evolution(data.invoiced.net, data.invoiced.previous, data.previousLabel),
      ),
      ...leads(data.invoiced.count, 'issued', `Factures émises ${data.inLabel}`),
    },
    {
      label: `Encaissé ${data.inLabel}`,
      value: `${euros(data.collected.amount)} TTC`,
      sub: sub(
        plural(data.collected.count, 'facture réglée', 'factures réglées'),
        evolution(data.collected.amount, data.collected.previous, data.previousLabel),
      ),
      ...leads(data.collected.count, 'settled', `Factures réglées ${data.inLabel}`),
    },
    {
      label: 'À encaisser',
      value: `${euros(data.due.amount)} TTC`,
      sub: `${plural(data.due.count, 'facture non réglée', 'factures non réglées')} à ce jour`,
      tone: data.due.count > 0 ? 'warning' : 'default',
      ...leads(data.due.count, 'due', 'Factures à encaisser'),
    },
    {
      label: 'En retard',
      value: `${euros(data.late.amount)} TTC`,
      sub: data.late.count > 0 ? `${plural(data.late.count, 'facture', 'factures')}, échéance dépassée` : 'aucune échéance dépassée',
      tone: data.late.count > 0 ? 'danger' : 'default',
      ...leads(data.late.count, 'late', 'Factures en retard'),
    },
  ];
}
