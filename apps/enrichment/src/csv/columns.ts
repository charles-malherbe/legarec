import { isSiren } from '../model/siren';
import { recordShape, type RecordInput } from '../model/fields';

export const COLUMN_FIELDS = ['firstName', 'lastName', 'company', 'website', 'siren', 'siret', 'email', 'phone', 'postalCode', 'city', 'country'] as const;
export type ColumnField = (typeof COLUMN_FIELDS)[number];
/** The column of the file that holds each field. */
export type Mapping = Partial<Record<ColumnField, number>>;

/** The names a column may bear, without accents, capitals nor punctuation; best first. */
const NAMES: Record<ColumnField, string> = {
  firstName: 'prenom|first name|firstname|given name|prenom contact|prenom du contact|contact prenom|contact first name',
  lastName: 'nom de famille|last name|lastname|surname|family name|nom contact|nom du contact|contact nom|contact last name|nom',
  company:
    'raison sociale|denomination sociale|denomination|societe|entreprise|nom de la societe|nom societe|nom de l entreprise|nom entreprise|nom commercial|company|company name|companyname|organisation|organization|organisation name|organization name|account name|compte|client|nom du client|nom client|debiteur|etablissement|business name',
  website: 'site web|site internet|site|website|web site|url|url du site|domaine|domain|nom de domaine|web|site officiel|company website|company domain',
  siren: 'siren|n siren|no siren|num siren|numero siren|numero de siren|code siren|siren number',
  siret: 'siret|n siret|no siret|num siret|numero siret|numero de siret|code siret|siret number',
  email:
    'email|e mail|mail|courriel|adresse email|adresse e mail|adresse mail|email professionnel|e mail professionnel|email pro|email address|work email|email contact',
  phone:
    'telephone|tel|phone|phone number|numero de telephone|numero telephone|n telephone|no telephone|n de telephone|telephone fixe|tel fixe|fixe|telephone professionnel|work phone|business phone|standard|telephone mobile|tel mobile|mobile|portable|tel portable|mobile phone',
  postalCode: 'code postal|cp|postal code|postalcode|zip|zip code|zipcode|postcode',
  city: 'ville|city|commune|localite|town',
  country: 'pays|country|code pays|country code',
};

export const headerKey = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/([a-z])([A-Z])/gu, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, ' ')
    .trim();

/** Recognises the columns by their names. « Nom » alone, without a « Prénom » nor a company column, is the name of the company. */
export function detectColumns(header: readonly string[], chosen: Mapping = {}): Mapping {
  const taken = Object.values(chosen);
  const keys = header.map((name, index) => (taken.includes(index) ? '' : headerKey(name)));
  const mapping: Mapping = { ...chosen };
  for (const field of COLUMN_FIELDS) {
    if (mapping[field] !== undefined) continue;
    const names = NAMES[field].split('|');
    const index = names.map((name) => keys.indexOf(name)).find((found) => found !== -1);
    if (index !== undefined) mapping[field] = index;
  }
  if (mapping.lastName !== undefined && mapping.firstName === undefined && mapping.company === undefined && keys[mapping.lastName] === 'nom') {
    mapping.company = mapping.lastName;
    delete mapping.lastName;
  }
  return mapping;
}

/** Enough columns to lead somewhere; otherwise the caller must say which is which. */
export const leadsSomewhere = (mapping: Mapping) =>
  (['company', 'website', 'siren', 'siret', 'email', 'phone'] as const).some((field) => mapping[field] !== undefined);

/** `{ "company": "Client", "email": "Courriel 2" }`: what the caller says wins over what is recognised. Null: no such column. */
export function chooseColumns(header: readonly string[], chosen: Partial<Record<ColumnField, string>>): Mapping | null {
  const mapping: Mapping = {};
  for (const [field, name] of Object.entries(chosen) as [ColumnField, string][]) {
    const index = header.findIndex((item) => headerKey(item) === headerKey(name));
    if (index === -1) return null;
    mapping[field] = index;
  }
  return detectColumns(header, mapping);
}

const COUNTRIES = new Map<string, string>();
const LETTERS = Array.from({ length: 26 }, (_item, index) => String.fromCodePoint(65 + index));
for (const language of ['fr', 'en']) {
  const names = new Intl.DisplayNames(language, { type: 'region', fallback: 'none' });
  for (const first of LETTERS)
    for (const second of LETTERS) {
      const name = names.of(first + second);
      if (name && !COUNTRIES.has(headerKey(name))) COUNTRIES.set(headerKey(name), first + second);
    }
}
/** ISO 3166 keeps ZZ for « unknown »: the French register is then not asked about a company that may be elsewhere. */
const UNKNOWN_COUNTRY = 'ZZ';
const countryOf = (text: string) => (/^[a-z]{2}$/iu.test(text) ? text.toUpperCase() : (COUNTRIES.get(headerKey(text)) ?? UNKNOWN_COUNTRY));

/** Excel drops the zeros that begin a number: « 1234567 » was a postal code, a phone number or a SIREN once. */
function repaired(field: ColumnField, value: string, country: string): string {
  if (country !== 'FR' || !/^\d+$/u.test(value)) return value;
  if (field === 'postalCode' && value.length === 4) return `0${value}`;
  if (field === 'phone' && value.length === 9) return `0${value}`;
  if (field === 'siren' && value.length < 9 && value.length > 5 && isSiren(value.padStart(9, '0'))) return value.padStart(9, '0');
  return value;
}

/** The record of a line; null when a cell is out of all bounds. Cells too long for their field are dropped, never cut. */
export function recordOf(row: readonly string[], mapping: Mapping): RecordInput | null {
  const cell = (field: ColumnField) => (mapping[field] === undefined ? '' : (row[mapping[field]] ?? '').trim());
  const country = cell('country') ? countryOf(cell('country')) : 'FR';
  const values = Object.fromEntries(COLUMN_FIELDS.filter((field) => field !== 'country').map((field) => [field, repaired(field, cell(field), country)]));
  const parsed = recordShape.safeParse({ ...values, country });
  return parsed.success ? parsed.data : null;
}
