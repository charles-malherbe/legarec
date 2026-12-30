/**
 * How names, addresses and identifiers are shown (request of 05/12/2026): « Marie DUBREUIL », a company by its display
 * name, never all in capitals, e-mail addresses in lower case, SIREN, SIRET, IBAN and BIC grouped. Display only: what was
 * typed is kept as it is.
 */
import { formatPhone } from './communication';
import { ibanGroups } from './firm';

const LOCALE = 'fr-FR';
/** « jean-pierre », « JEAN PIERRE », « d'artagnan » → « Jean-Pierre », « Jean Pierre », « D'Artagnan ». */
export const firstNameCase = (value: string) =>
  value
    .trim()
    .replace(/\s+/gu, ' ')
    .toLocaleLowerCase(LOCALE)
    .replace(/(^|[\s'’-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toLocaleUpperCase(LOCALE));
/** The family name in capitals, accents kept: « Lefèvre » → « LEFÈVRE ». */
export const lastNameCase = (value: string) => value.trim().replace(/\s+/gu, ' ').toLocaleUpperCase(LOCALE);
/** « Marie DUBREUIL »; either part may be missing. */
export const personName = (first: string | null | undefined, last: string | null | undefined) =>
  [firstNameCase(first ?? ''), lastNameCase(last ?? '')].filter(Boolean).join(' ');
/**
 * A name typed in one piece, « Marie Dubreuil » or « DUBREUIL Marie »: the last word is the family name, unless one word
 * is already all in capitals. A company name (several words in capitals, a legal form) is left to `companyName`.
 */
export function fullName(value: string | null | undefined): string {
  const words = (value ?? '').trim().split(/\s+/u).filter(Boolean);
  if (words.length < 2) return words.length ? firstNameCase(words[0]!) : '';
  const upper = (word: string) => /\p{Lu}{2,}/u.test(word) && !/\p{Ll}/u.test(word);
  const capitals = words.filter(upper);
  if (capitals.length && capitals.length < words.length)
    return [...words.filter((word) => !upper(word)).map(firstNameCase), ...capitals.map(lastNameCase)].join(' ');
  return [...words.slice(0, -1).map(firstNameCase), lastNameCase(words.at(-1)!)].join(' ');
}

/** Short forms kept in capitals inside a company name. */
const ACRONYMS = new Set([
  'SA',
  'SAS',
  'SASU',
  'SARL',
  'EURL',
  'SNC',
  'SCI',
  'SCP',
  'SCM',
  'SEL',
  'SELARL',
  'SELAS',
  'GIE',
  'EI',
  'EIRL',
  'SCOP',
  'BTP',
  'SNCF',
  'RATP',
  'EDF',
  'GDF',
  'BNP',
  'LCL',
  'CIC',
  'TP',
  'IT',
  'RH',
  'II',
  'III',
  'IV',
]);
const SMALL = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'à', 'aux', 'au', 'sur', 'pour', 'par']);
/** Short words without a vowel that are abbreviations, not acronyms: « Bd », « St », « Mr »… */
const ABBREVIATIONS = new Set(['bd', 'st', 'mr', 'dr', 'sr', 'jr', 'cf', 'fg', 'pl', 'ch', 'cts', 'mm', 'nb', 'vs']);
/** « LG », « GHD », « SNCF »: 2 to 5 letters and no vowel, so it cannot be read as a word (06/12/2026). */
const isAcronym = (word: string) => {
  const letters = word.replace(/[.,;:()]/gu, '');
  return /^\p{L}{2,5}$/u.test(letters) && !/[aeiouyàâäéèêëîïôöùûüÿæœ]/iu.test(letters) && !ABBREVIATIONS.has(letters.toLocaleLowerCase(LOCALE));
};
const capitalsOf = (word: string) => word.toLocaleUpperCase(LOCALE);
/**
 * « MATÉRIAUX DELTA SAS » → « Matériaux Delta SAS »; a name written with small letters is kept as written, but for
 * its acronyms: « Lg Électronique » → « LG Électronique ».
 */
export function softCapitals(value: string): string {
  const text = value.trim().replace(/\s+/gu, ' ');
  if (/\p{Ll}/u.test(text) || !/\p{Lu}{2,}/u.test(text))
    return text
      .split(' ')
      .map((word) => (isAcronym(word) ? capitalsOf(word) : word))
      .join(' ');
  return text
    .split(' ')
    .map((word, index) => {
      if (ACRONYMS.has(word.replace(/[.,]/gu, '')) || isAcronym(word)) return word;
      const lower = word.toLocaleLowerCase(LOCALE);
      if (index > 0 && SMALL.has(lower)) return lower;
      return lower.replace(/(^|[-'’&/(])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toLocaleUpperCase(LOCALE));
    })
    .join(' ');
}
/**
 * A company by its display name, else its legal name; never all in capitals, nor without any: « garage valmont sarl » →
 * « Garage Valmont SARL » (22/12/2026).
 */
export const companyName = (display: string | null | undefined, legal?: string | null) => {
  const name = (display ?? '').trim() || (legal ?? '').trim();
  return softCapitals(/\p{Lu}/u.test(name) ? name : capitalsOf(name));
};

/**
 * The name kept when an entry of the Sirene register is taken (30/12/2026): the one typed by the team, before that of the
 * register. `filled`: what an earlier entry had put in the field, which nobody typed and the new one replaces.
 */
export const nameKept = (typed: string, record: string, filled = '') => (typed.trim() && typed !== filled ? typed : record);

/** An e-mail address in lower case. */
export const emailText = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();
/** A phone number of France as « 01 87 88 02 98 », abroad as « +32 2 123 45 67 ». */
export const phoneText = (value: string | null | undefined) => (value ? formatPhone(value.trim()) : '');
/** « 512 384 920 00027 »; anything else as typed. */
export const siretText = (value: string | null | undefined) => {
  const digits = (value ?? '').replace(/\s/gu, '');
  return /^\d{14}$/u.test(digits) ? digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{5})$/u, '$1 $2 $3 $4') : (value ?? '').trim();
};
/** « 512 384 920 »; anything else as typed. */
export const sirenText = (value: string | null | undefined) => {
  const digits = (value ?? '').replace(/\s/gu, '');
  return /^\d{9}$/u.test(digits) ? digits.replace(/^(\d{3})(\d{3})(\d{3})$/u, '$1 $2 $3') : (value ?? '').trim();
};
/**
 * What names a debtor in a text message (30/12/2026): the SIREN a company signs in with, the reference of the case for a
 * person. « réf. », never « dossier »: the sentence around it may already say it.
 */
export const smsIdentifier = (siren: string | null | undefined, reference: string) => (siren ? `SIREN ${sirenText(siren)}` : `réf. ${reference}`);
/**
 * What tells a debtor's case on a screen of the espace (26/12/2026): « SIRET 512 384 920 00027 », « SIREN 512 384 920 » when
 * only that is known, and the number of the case for a person or a company whose SIRET is missing. `known` is the SIRET as it
 * is stored or as a list gives it (« SIRET … », « Particulier »).
 */
export const caseLabel = (known: string | null | undefined, reference: string) => {
  const digits = (known ?? '').replace(/\D/gu, '');
  if (digits.length === 14) return `SIRET ${siretText(digits)}`;
  return digits.length === 9 ? `SIREN ${sirenText(digits)}` : reference;
};
/** A French VAT number « FR 76 512 384 920 » (key, then the SIREN in groups); anything else as typed. */
export const vatText = (value: string | null | undefined) => {
  const compact = (value ?? '').replace(/\s/gu, '').toUpperCase();
  const french = /^FR([0-9A-Z]{2})(\d{3})(\d{3})(\d{3})$/u.exec(compact);
  return french ? `FR ${french.slice(1).join(' ')}` : (value ?? '').trim();
};
/** « FR76 3000 6000 0112 3456 7890 189 ». */
export const ibanText = (value: string | null | undefined) => (value ? ibanGroups(value) : '');
/** « BNPAFRPPXXX »: in capitals, without spaces. */
export const bicText = (value: string | null | undefined) => (value ?? '').replace(/\s/gu, '').toUpperCase();
