import { formatCents } from '@legarec/contracts';

/**
 * An amount of the debtor pages (17/12/2026, « les montants sur les pages débiteurs sont entiers avec décimales »): always
 * with its cents, « 48 200.00 € », the separator of the firm before them.
 */
export const euros = (value: number) => formatCents(value, { decimals: 'always' });
