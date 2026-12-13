import { z } from 'zod';

/** Amount in integer cents. Never a float. */
export const cents = z.number().int();
export type Cents = z.infer<typeof cents>;

/** What the database holds for one amount: 20 million euros. A total may go beyond. */
export const AMOUNT_MAX = 2_000_000_000;
/** Amount typed by someone. */
export const enteredAmount = cents.max(AMOUNT_MAX, { error: 'Ce montant dépasse 20 000 000 €.' });

const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const euroRound = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

/**
 * fr-FR, but a decimal point before the cents (decision of 13/12/2026, « 13 547.25 € »): the groups of digits keep their
 * narrow no-break space, the euro sign its no-break space. Amounts in euros only: rates and counts keep the comma.
 */
const withPoint = (format: Intl.NumberFormat, value: number) =>
  format
    .formatToParts(value)
    .map((part) => (part.type === 'decimal' ? '.' : part.value))
    .join('');

/**
 * `48 200 €` when the amount is round, `1 250.50 €` otherwise (narrow no-break space, decimal point since 13/12/2026).
 * `never`: to the nearest euro, for the key figures and statistics of a page (03/12/2026).
 */
export function formatCents(value: Cents, options: { decimals?: 'auto' | 'always' | 'never' } = {}): string {
  if (options.decimals === 'never') return withPoint(euroRound, Math.round(value / 100));
  const round = value % 100 === 0 && options.decimals !== 'always';
  return withPoint(round ? euroRound : euro, value / 100);
}

/**
 * A number of euros that is not in cents, written as `formatCents` writes an amount: `0.0042 €` (the cost of a call),
 * `12.50 €` (a budget in millionths of a euro).
 */
export function formatEuros(value: number, digits: { minimumFractionDigits?: number; maximumFractionDigits?: number } = {}): string {
  return withPoint(new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', ...digits }), value);
}

/**
 * The amounts of a key figure without their cents (05/12/2026): « 1 250.50 € » becomes « 1 251 € », wherever it is in the
 * text; the rest is left as it is. For the statistics of every page, whatever wrote them; an amount written before
 * 13/12/2026, with a decimal comma (« 1 250,50 € »), is read too.
 */
export function wholeEuros(text: string): string {
  return text.replace(/(-?\d{1,3}(?:[\s\u00a0\u202f]\d{3})*|-?\d+)[,.](\d{1,2})([\s\u00a0\u202f]*)€/gu, (_, units: string, decimals: string, space: string) => {
    const value = Math.round(Number(`${units.replace(/[\s\u00a0\u202f]/gu, '')}.${decimals}`));
    return `${euroRound.format(value).replace(/[\s\u00a0\u202f]*€$/u, '')}${space || '\u00a0'}€`;
  });
}

/** Parses an amount typed by a user, with a decimal point or a comma (`1 250,50`, `1250.5 €`). Returns null when invalid. */
export function parseCents(input: string): Cents | null {
  const clean = input.replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const value = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  return match[1] ? -value : value;
}

/** A partial payment is applied to interest first, then to the principal (mirrors the API rule). */
export function allocatePayment(payment: Cents, due: { interest: Cents; principal: Cents; fees: Cents }) {
  const interest = Math.min(payment, due.interest);
  const principal = Math.min(payment - interest, due.principal);
  const fees = Math.min(payment - interest - principal, due.fees);
  return { interest, principal, fees, remainder: payment - interest - principal - fees };
}
