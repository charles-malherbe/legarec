import { z } from 'zod';
import { luhn } from './debtorAccess';

const compact = (value: string) => value.replace(/\s/g, '').toUpperCase();

/** International control key of an IBAN. */
export function isValidIban(input: string): boolean {
  const iban = compact(input);
  if (!/^[A-Z]{2}\d{2}[A-Z\d]{11,30}$/u.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/gu, (char) => String(char.charCodeAt(0) - 55));
  let rest = 0;
  for (const digit of digits) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}
export const isValidSiren = (input: string) => /^\d{9}$/u.test(compact(input)) && luhn(compact(input));

/** Only these values are still to be supplied: any other text between brackets is refused. */
const orPlaceholder = (placeholder: string, check: (value: string) => boolean, error: string) =>
  z.string().refine((value) => value === placeholder || check(value), { error });
const named = (placeholder: string, error: string) => orPlaceholder(placeholder, (value) => value.trim().length >= 2 && !/[[\]]/u.test(value), error);
/** Identity and bank details of the firm, typed by the Director only. */
export const firmIdentity = z.object({
  siren: orPlaceholder('[SIREN]', isValidSiren, 'Ce SIREN n’est pas valide (9 chiffres).'),
  vat: orPlaceholder('[N° TVA]', (value) => /^FR[A-Z\d]{2}\d{9}$/u.test(compact(value)), 'Ce n° de TVA n’est pas valide (FR, 2 caractères, 9 chiffres).'),
  iban: orPlaceholder('[IBAN DU COMPTE DÉDIÉ]', isValidIban, 'Cet IBAN n’est pas valide.'),
  bic: orPlaceholder('[BIC]', (value) => /^[A-Z]{4}[A-Z]{2}[A-Z\d]{2}(?:[A-Z\d]{3})?$/u.test(compact(value)), 'Ce BIC n’est pas valide (8 ou 11 caractères).'),
  holder: named('[TITULAIRE DU COMPTE]', 'Indiquez le titulaire du compte.'),
  bankName: named('[BANQUE]', 'Indiquez la banque.'),
  chequePayee: named('[ORDRE DES CHÈQUES]', 'Indiquez l’ordre des chèques.'),
  chequeAddress: named('[ADRESSE D’ENVOI DES CHÈQUES]', 'Indiquez l’adresse d’envoi des chèques.'),
});
export const FIRM_IDENTITY_FIELDS = Object.keys(firmIdentity.shape) as (keyof typeof firmIdentity.shape)[];

/** An IBAN as printed: by groups of 4, in capitals. */
export const ibanGroups = (input: string) =>
  compact(input)
    .replace(/[^A-Z\d]/gu, '')
    .replace(/(.{4})(?=.)/gu, '$1 ');
/** The parts of a French IBAN as a RIB shows them; null for another country or a wrong length. */
export function ribOf(input: string): { bank: string; branch: string; account: string; key: string } | null {
  const iban = compact(input);
  if (!/^FR\d{2}\d{10}[A-Z\d]{11}\d{2}$/u.test(iban)) return null;
  return { bank: iban.slice(4, 9), branch: iban.slice(9, 14), account: iban.slice(14, 25), key: iban.slice(25, 27) };
}
/** A SIREN as printed: 123 456 789. */
export const sirenGroups = (input: string) => {
  const digits = input.replace(/\s/gu, '');
  return /^\d{9}$/u.test(digits) ? `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}` : input.trim();
};
/** A French number as printed: 01 87 88 02 98; anything else is kept as typed. */
export const phoneGroups = (input: string) => {
  const digits = input.replace(/[\s.]/gu, '').replace(/^\+33(?=[1-9])/u, '0');
  return /^0[1-9]\d{8}$/u.test(digits) ? digits.replace(/(\d{2})(?=\d)/gu, '$1 ') : input.trim();
};

/** An address on one line, as the letters print it: « 18 rue de la Paix, 75002 Paris ». */
export interface FirmAddress {
  address: string;
  postalCode: string;
  city: string;
}
export const isPlaceholder = (value: string) => /^\[.*\]$/u.test(value.trim());
export function addressParts(value: string): FirmAddress {
  if (isPlaceholder(value)) return { address: '', postalCode: '', city: '' };
  const found = /^(.*?),\s*(\d{5})\s+(.+)$/u.exec(value.trim());
  return found ? { address: found[1]!, postalCode: found[2]!, city: found[3]! } : { address: value.trim(), postalCode: '', city: '' };
}
export const addressLine = ({ address, postalCode, city }: FirmAddress) =>
  [address.trim(), [postalCode.trim(), city.trim()].filter(Boolean).join(' ')].filter(Boolean).join(', ');

/** Opening hours of the firm, as they are printed: « Lundi au vendredi, 9 h – 19 h », « 9 h 30 – 18 h ». */
export const WEEK_DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'] as const;
export interface OpeningHours {
  from: (typeof WEEK_DAYS)[number];
  to: (typeof WEEK_DAYS)[number];
  /** HH:MM */
  opens: string;
  closes: string;
}
const hourText = (time: string) => {
  const [hours = '0', minutes = '00'] = time.split(':');
  return `${Number(hours)} h${minutes === '00' ? '' : ` ${minutes}`}`;
};
const timeOf = (hours: string, minutes?: string) => `${hours.padStart(2, '0')}:${minutes ?? '00'}`;
export const openingText = ({ from, to, opens, closes }: OpeningHours) =>
  `${from === to ? from : `${from} au ${to.toLowerCase()}`}, ${hourText(opens)} – ${hourText(closes)}`;
/** Null when the text was written otherwise: it is then kept and typed as text. */
export function openingParts(value: string): OpeningHours | null {
  const found = /^(\p{L}+)(?: au (\p{L}+))?, (\d{1,2}) h(?: (\d{2}))? – (\d{1,2}) h(?: (\d{2}))?$/u.exec(value.trim());
  if (!found) return null;
  const day = (word: string | undefined) => WEEK_DAYS.find((item) => item.toLowerCase() === word?.toLowerCase());
  const from = day(found[1]);
  const to = found[2] ? day(found[2]) : from;
  if (!from || !to) return null;
  return { from, to, opens: timeOf(found[3]!, found[4]), closes: timeOf(found[5]!, found[6]) };
}
