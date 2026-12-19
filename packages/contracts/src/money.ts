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
 * What separates the euros from the cents (« Séparateur des centimes », Paramètres du cabinet › Cabinet, 14/12/2026): the
 * point by default (decision of 13/12/2026, « 13 547.25 € »), or the comma of fr-FR (« 13 547,25 € »). Amounts in euros
 * only: rates and counts keep the comma whatever is chosen, the groups of digits their narrow no-break space.
 */
export type CentsSeparator = 'point' | 'comma';
/** The two choices of the setting, as the select offers them and as they are recorded; the first one is the default. */
export const CENTS_SEPARATOR_OPTIONS = ['Point (13\u202f547.25\u00a0€)', 'Virgule (13\u202f547,25\u00a0€)'] as const;
/** The separator of a recorded choice: anything but the comma is the point, the default. */
export const centsSeparatorOf = (choice: string | null | undefined): CentsSeparator => (choice === CENTS_SEPARATOR_OPTIONS[1] ? 'comma' : 'point');

/** A screen: the separator of the firm, once the API has told it (`setCentsSeparator`). */
let known: CentsSeparator = 'point';
/** The API: the separator of the request or the task under way, never a value shared between them. */
let current: () => CentsSeparator | undefined = () => undefined;
/** Told by the screens when the API gives the separator of the firm; every amount written afterwards follows it. */
export function setCentsSeparator(separator: CentsSeparator): void {
  known = separator;
}
/** Where the API reads the separator of the request or the task under way (AsyncLocalStorage); unset there, the point. */
export function readCentsSeparatorFrom(read: () => CentsSeparator | undefined): void {
  current = read;
}
/** The separator in force here and now. */
export const centsSeparator = (): CentsSeparator => current() ?? known;
/** The character typed before the cents in an amount field, prefilled as the amounts are written. */
export const centsMark = (separator: CentsSeparator = centsSeparator()): '.' | ',' => (separator === 'comma' ? ',' : '.');

/**
 * The amounts in euros of a text written elsewhere (a proposal of the AI), with the separator in force before their cents:
 * « 1 250.50 € » becomes « 1 250,50 € » under the comma, and back. A rate (« 10,15 % ») or another number is left as it is.
 */
export const withCentsMark = (text: string, separator: CentsSeparator = centsSeparator()): string =>
  text.replace(/(?<=\d)[.,](?=\d{2}[\s\u00a0\u202f]*€)/gu, centsMark(separator));

/** fr-FR, with the chosen character before the cents: the groups of digits keep their narrow no-break space, the euro sign its no-break space. */
const withSeparator = (format: Intl.NumberFormat, value: number, separator: CentsSeparator = centsSeparator()) =>
  format
    .formatToParts(value)
    .map((part) => (part.type === 'decimal' ? centsMark(separator) : part.value))
    .join('');

type AmountOptions = { decimals?: 'auto' | 'always' | 'never'; separator?: CentsSeparator };
/**
 * `48 200 €` when the amount is round, `1 250.50 €` otherwise (narrow no-break space; the point, or the comma chosen by the
 * firm). `never`: to the nearest euro, for the key figures and statistics of a page (03/12/2026). `separator`: this one
 * rather than the firm's, to show both (the setting itself).
 */
export function formatCents(value: Cents, options: AmountOptions = {}): string {
  if (options.decimals === 'never') return withSeparator(euroRound, Math.round(value / 100), options.separator);
  const round = value % 100 === 0 && options.decimals !== 'always';
  return withSeparator(round ? euroRound : euro, value / 100, options.separator);
}

/**
 * An amount always written with its cents (`48 200.00 €`): what is stacked in a column or added up to a total, so that units,
 * decimals and « € » fall under each other (19/12/2026).
 */
export const formatExact = (value: Cents): string => formatCents(value, { decimals: 'always' });

/**
 * A number of euros that is not in cents, written as `formatCents` writes an amount: `0.0042 €` (the cost of a call),
 * `12.50 €` (a budget in millionths of a euro).
 */
export function formatEuros(value: number, digits: { minimumFractionDigits?: number; maximumFractionDigits?: number } = {}): string {
  return withSeparator(new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', ...digits }), value);
}

/**
 * The amounts of a key figure without their cents (05/12/2026): « 1 250.50 € » becomes « 1 251 € », wherever it is in the
 * text; the rest is left as it is. For the statistics of every page, whatever wrote them; an amount written before
 * 13/12/2026 or under the comma of the firm (« 1 250,50 € »), is read too.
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
