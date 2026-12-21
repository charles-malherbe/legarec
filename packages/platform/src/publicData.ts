import { z } from 'zod';

/**
 * Public registers of the French State and of the euro area, read from the browser (DECISIONS.md, 28/11/2026): none
 * needs a key, and the API never calls a service during a request. What leaves is only what is typed in the field being
 * filled (an address, a postal code, a company number), never a name of the case, a reference or an access code; no
 * cookie, no referrer. A register that does not answer leaves the field to be typed by hand: each answer is a proposal.
 */
export const PUBLIC_DATA = {
  /** API Adresse of the Base Adresse Nationale, run by the IGN on the Géoplateforme. */
  addresses: 'https://data.geopf.fr/geocodage/search',
  /** API Géo (découpage administratif): the communes of a postal code. */
  communes: 'https://geo.api.gouv.fr/communes',
  /** API Recherche d'entreprises, built on the Sirene register of the Insee. */
  companies: 'https://recherche-entreprises.api.gouv.fr/search',
  /** Data portal of the European Central Bank: rate of the main refinancing operations. */
  ecbRate: 'https://data-api.ecb.europa.eu/service/data/FM/B.U2.EUR.4F.KR.MRR_FR.LEV',
  /** API Jours fériés of the State (calendrier.api.gouv.fr): the public holidays of metropolitan France. */
  holidays: 'https://calendrier.api.gouv.fr/jours-feries/metropole',
} as const;

async function read<T extends z.ZodType>(schema: T, url: string, signal?: AbortSignal): Promise<z.infer<T> | null> {
  try {
    const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Accept: 'application/json' } });
    if (!response.ok) return null;
    const parsed = schema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface AddressHit {
  /** The whole address, as proposed. */
  label: string;
  /** Number and street, or place called, without the commune. */
  line: string;
  postalCode: string;
  city: string;
}
const addressAnswer = z.object({
  features: z.array(
    z.object({
      properties: z.object({ label: z.string(), name: z.string(), postcode: z.string().optional(), city: z.string().optional() }),
    }),
  ),
});

/** Addresses of France matching what is typed, the most likely first; from 3 characters. */
export async function suggestAddresses(text: string, signal?: AbortSignal): Promise<AddressHit[]> {
  const query = text.trim();
  if (query.length < 3) return [];
  const params = new URLSearchParams({ q: query.slice(0, 200), limit: '5', autocomplete: '1', index: 'address' });
  const answer = await read(addressAnswer, `${PUBLIC_DATA.addresses}?${params}`, signal);
  return (answer?.features ?? []).flatMap(({ properties: item }) =>
    item.postcode && item.city ? [{ label: item.label, line: item.name, postalCode: item.postcode, city: item.city }] : [],
  );
}

const communesAnswer = z.array(z.object({ nom: z.string() }));
/** Communes served by a postal code of 5 digits: often one, sometimes several (54490: seven). */
export async function communesOf(postalCode: string, signal?: AbortSignal): Promise<string[]> {
  if (!/^\d{5}$/u.test(postalCode)) return [];
  const params = new URLSearchParams({ codePostal: postalCode, fields: 'nom', format: 'json' });
  const answer = await read(communesAnswer, `${PUBLIC_DATA.communes}?${params}`, signal);
  return [...new Set((answer ?? []).map((item) => item.nom))].sort((a, b) => a.localeCompare(b, 'fr'));
}

export interface CompanyRecord {
  siren: string;
  /** SIRET of the head office. */
  siret: string;
  name: string;
  /** Legal category of the Insee, 4 digits (5499: SARL…). */
  legalCategory: string;
  /** Its usual short name (SAS, SARL…); empty for a category not listed here. */
  legalForm: string;
  /** False for a sole trader: no share capital to state. */
  hasCapital: boolean;
  /** First manager who is a person, as the legal notices name them: « Marie Dubreuil, Présidente ». */
  manager: string;
  /** False once the company has ceased. */
  active: boolean;
  line: string;
  postalCode: string;
  city: string;
  vatNumber: string;
  /** Main activity, code of the NAF rév. 2 (« 35.11Z ») or, from 1 January 2027, of the NAF 2025 (« 35.11Y »); empty when the register has none. */
  activity: string;
  /** Its official title, the sector of the company (« Production d’électricité »); empty when unknown. */
  sector: string;
}
/** An establishment as the register writes it: the head office, or the one a SIRET names. */
const place = z.object({
  siret: z.string(),
  etat_administratif: z.string().nullable().optional(),
  date_fermeture: z.string().nullable().optional(),
  numero_voie: z.string().nullable().optional(),
  indice_repetition: z.string().nullable().optional(),
  type_voie: z.string().nullable().optional(),
  libelle_voie: z.string().nullable().optional(),
  complement_adresse: z.string().nullable().optional(),
  code_postal: z.string().nullable().optional(),
  libelle_commune: z.string().nullable().optional(),
});
const companyAnswer = z.object({
  results: z.array(
    z.object({
      siren: z.string(),
      nom_raison_sociale: z.string().nullable().optional(),
      nom_complet: z.string(),
      nature_juridique: z.string().nullable().optional(),
      etat_administratif: z.string().nullable().optional(),
      activite_principale: z.string().nullable().optional(),
      date_creation: z.string().nullable().optional(),
      date_fermeture: z.string().nullable().optional(),
      tranche_effectif_salarie: z.string().nullable().optional(),
      categorie_entreprise: z.string().nullable().optional(),
      dirigeants: z
        .array(
          z.object({
            nom: z.string().nullable().optional(),
            prenoms: z.string().nullable().optional(),
            denomination: z.string().nullable().optional(),
            qualite: z.string().nullable().optional(),
            type_dirigeant: z.string().nullable().optional(),
          }),
        )
        .nullable()
        .optional(),
      siege: place,
      matching_etablissements: z.array(place).nullable().optional(),
    }),
  ),
});
/** The legal categories of the Insee a firm of recovery may have, by their usual short name. */
const LEGAL_FORMS: Record<string, string> = {
  '1000': 'Entreprise individuelle',
  '5202': 'SNC',
  '5485': 'SELARL',
  '5498': 'EURL',
  '5499': 'SARL',
  '5599': 'SA',
  '5699': 'SA',
  '5710': 'SAS',
  '5720': 'SASU',
  '5785': 'SELAS',
  '6540': 'SCI',
};
const STREET_TYPES: Record<string, string> = {
  AV: 'avenue',
  AVENUE: 'avenue',
  BD: 'boulevard',
  BOULEVARD: 'boulevard',
  CHE: 'chemin',
  CHEMIN: 'chemin',
  IMP: 'impasse',
  IMPASSE: 'impasse',
  PL: 'place',
  PLACE: 'place',
  QUAI: 'quai',
  RTE: 'route',
  ROUTE: 'route',
  RUE: 'rue',
  ALL: 'allée',
  ALLEE: 'allée',
};
/** The register writes in capitals: « 20 AVENUE DE SEGUR » becomes « 20 avenue de Segur ». */
const softened = (text: string) =>
  text
    .toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/\b(?:(?:De|Du|Des|La|Le|Les|Et)(?=\s)|(?:D'|L')(?=\p{L}))/gu, (word) => word.toLowerCase());

type Office = z.infer<typeof companyAnswer>['results'][number]['siege'];
/** The head office as the letters write it: « 20 avenue de Segur », 75007, « Paris ». */
function officeOf(office: Office): { line: string; postalCode: string; city: string } {
  const street = [office.numero_voie, office.indice_repetition, office.type_voie && (STREET_TYPES[office.type_voie] ?? office.type_voie), office.libelle_voie]
    .filter(Boolean)
    .join(' ');
  return {
    line: softened([street, office.complement_adresse].filter(Boolean).join(', ')).replace(
      /^(\d+) (Bis|Ter)\b/u,
      (_, n: string, x: string) => `${n} ${x.toLowerCase()}`,
    ),
    postalCode: office.code_postal ?? '',
    city: office.libelle_commune ? softened(office.libelle_commune) : '',
  };
}

/** Words a typed address abbreviates, as the register spells them out; the repetition indices, as their letter. */
const SPELLED: Record<string, string> = {
  ...Object.fromEntries(Object.entries(STREET_TYPES).map(([code, word]) => [code.toLowerCase(), word])),
  bld: 'boulevard',
  bvd: 'boulevard',
  ch: 'chemin',
  r: 'rue',
  fg: 'faubourg',
  fbg: 'faubourg',
  sq: 'square',
  crs: 'cours',
  st: 'saint',
  ste: 'sainte',
  bis: 'b',
  ter: 't',
  quater: 'q',
};
/** Small words an address may carry or drop: « 14 rue de la Paix » and « 14 rue Paix » name the same street. */
const SMALL_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'a', 'au', 'aux', 'en', 'sur', 'sous']);
const bare = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** The words of an address, without capitals, accents, punctuation nor small words: « 14B Av. de l’Europe » → 14 b avenue europe. */
const wordsOf = (text: string) =>
  bare(text)
    .replace(/(\d)([a-z])/gu, '$1 $2')
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
    .map((word) => bare(SPELLED[word] ?? word))
    .filter((word) => !SMALL_WORDS.has(word));

/**
 * Whether the postal address typed on a case is the one the register gives an establishment (lot 8, 07/12/2026): the
 * same postal code (the last one typed), and each word of its street and of its commune in what is typed, whatever the
 * capitals, the accents, the small words and the usual abbreviations (« av. », « bd », « 14B »). A complement of the
 * register (« Bâtiment B ») is left out, and the typed address may say more: never another number, street or commune.
 * Nothing leaves the browser: both addresses are already in it.
 */
export function sameAddress(typed: string, place: { line: string; postalCode: string; city: string }): boolean {
  const code = typed.match(/\b\d{5}\b/gu)?.at(-1);
  if (!code || code !== place.postalCode) return false;
  const street = wordsOf(place.line.split(', ')[0] ?? '');
  if (street.length === 0) return false;
  const typedWords = new Set(wordsOf(typed));
  return [...street, ...wordsOf(place.city)].every((word) => typedWords.has(word));
}

export interface CompanyHit {
  siren: string;
  name: string;
  line: string;
  postalCode: string;
  city: string;
}
/**
 * Companies of the Sirene register whose name matches what is typed, from 3 characters, the most likely first (05/12/2026,
 * the host of the legal notices). Only the typed name leaves; ceased companies are left out.
 */
export async function searchCompanies(text: string, signal?: AbortSignal): Promise<CompanyHit[]> {
  const query = text.trim();
  if (query.length < 3) return [];
  const params = new URLSearchParams({ q: query.slice(0, 100), per_page: '5', page: '1', etat_administratif: 'A' });
  const answer = await read(companyAnswer, `${PUBLIC_DATA.companies}?${params}`, signal);
  return (answer?.results ?? []).map((item) => ({ siren: item.siren, name: item.nom_raison_sociale ?? item.nom_complet, ...officeOf(item.siege) }));
}

type Found = z.infer<typeof companyAnswer>['results'][number];
/** A manager as the register names them: « Paul Leroux, Président », or the company that holds the office. */
const managerOf = (item: NonNullable<Found['dirigeants']>[number]) =>
  [
    item.type_dirigeant === 'personne physique'
      ? softened([item.prenoms?.split(/\s+/u)[0], item.nom].filter(Boolean).join(' '))
      : softened(item.denomination ?? ''),
    item.qualite,
  ]
    .filter(Boolean)
    .join(', ');

/**
 * Official title of a main activity; empty when unknown. On 1 January 2027 the register moves from the NAF rév. 2 to the
 * NAF 2025 in the same field: the last letter of the code tells them apart (A to F and Z, then G to L and Y), never the
 * date. The titles (732 and 747) are only loaded when a company is looked up, those of its nomenclature alone.
 */
export async function sectorOf(activity: string): Promise<string> {
  if (!activity) return '';
  const titles = /[GHJKLY]$/u.test(activity) ? (await import('./naf2025')).NAF_2025_SUBCLASSES : (await import('./naf')).NAF_SUBCLASSES;
  return Object.hasOwn(titles, activity) ? titles[activity]! : '';
}

/** The title of an activity in 40 characters at most, as the Insee shortens it: for a single line (21/12/2026). */
export async function shortSectorOf(activity: string): Promise<string> {
  if (!activity) return '';
  const { NAF_SHORT_TITLES } = await import('./nafShort');
  return Object.hasOwn(NAF_SHORT_TITLES, activity) ? NAF_SHORT_TITLES[activity]! : sectorOf(activity);
}

async function recordOf(found: Found): Promise<CompanyRecord> {
  const office = found.siege;
  const person = (found.dirigeants ?? []).find((item) => item.type_dirigeant === 'personne physique' && item.nom);
  const category = found.nature_juridique ?? '';
  const activity = found.activite_principale ?? '';
  return {
    siren: found.siren,
    siret: office.siret,
    name: found.nom_raison_sociale ?? found.nom_complet,
    legalCategory: category,
    legalForm: LEGAL_FORMS[category] ?? '',
    hasCapital: !category.startsWith('1'),
    manager: person ? managerOf(person) : '',
    active: found.etat_administratif !== 'C',
    ...officeOf(office),
    vatNumber: vatNumberOf(found.siren),
    activity,
    sector: await sectorOf(activity),
  };
}

/** The register entry of a SIREN (9 digits) or a SIRET (14 digits); null if unknown or out of reach. */
export async function findCompany(number: string, signal?: AbortSignal): Promise<CompanyRecord | null> {
  const digits = number.replace(/\s/gu, '');
  if (!/^(\d{9}|\d{14})$/u.test(digits)) return null;
  const siren = digits.slice(0, 9);
  const params = new URLSearchParams({ q: siren, per_page: '1', page: '1' });
  const answer = await read(companyAnswer, `${PUBLIC_DATA.companies}?${params}`, signal);
  const found = answer?.results.find((item) => item.siren === siren);
  return found ? recordOf(found) : null;
}

/** Workforce bands of the Insee (tranche d'effectif salarié), as the register gives them. */
const WORKFORCE: Record<string, string> = {
  '00': '0 salarié',
  '01': '1 ou 2 salariés',
  '02': '3 à 5 salariés',
  '03': '6 à 9 salariés',
  '11': '10 à 19 salariés',
  '12': '20 à 49 salariés',
  '21': '50 à 99 salariés',
  '22': '100 à 199 salariés',
  '31': '200 à 249 salariés',
  '32': '250 à 499 salariés',
  '41': '500 à 999 salariés',
  '42': '1 000 à 1 999 salariés',
  '51': '2 000 à 4 999 salariés',
  '52': '5 000 à 9 999 salariés',
  '53': '10 000 salariés et plus',
};

/** Size of a company for the Insee (catégorie d'entreprise). */
const SIZES: Record<string, string> = {
  PME: 'Petite ou moyenne entreprise (PME)',
  ETI: 'Entreprise de taille intermédiaire (ETI)',
  GE: 'Grande entreprise',
};

export interface Establishment {
  siret: string;
  /** False once the establishment has closed. */
  active: boolean;
  /** Day of its closing, ISO (« 2025-06-30 »); empty while it is open or when the register does not say. */
  closedOn: string;
  line: string;
  postalCode: string;
  city: string;
}
export interface DebtorCompany extends CompanyRecord {
  /** Day of creation of the company, ISO; empty when the register does not say. */
  createdOn: string;
  /** Day the company ceased, ISO; empty while it is active. */
  ceasedOn: string;
  /** « 10 à 19 salariés »; empty when the register does not know. */
  workforce: string;
  /** « Petite ou moyenne entreprise (PME) »; empty when the register does not know. */
  size: string;
  /** Every manager but the auditors, persons and companies: « Paul Leroux, Président ». */
  managers: string[];
  /** The establishment the SIRET names; null when the register does not list it. */
  establishment: Establishment | null;
}

/**
 * What the register says of the company of a debtor and of the establishment its SIRET names (06/12/2026), for the
 * card of the case. Only the SIRET leaves; null if unknown or out of reach.
 */
export async function findDebtorCompany(siret: string, signal?: AbortSignal): Promise<DebtorCompany | null> {
  const digits = siret.replace(/\s/gu, '');
  if (!/^\d{14}$/u.test(digits)) return null;
  const params = new URLSearchParams({ q: digits, per_page: '1', page: '1' });
  const answer = await read(companyAnswer, `${PUBLIC_DATA.companies}?${params}`, signal);
  const found = answer?.results.find((item) => item.siren === digits.slice(0, 9));
  if (!found) return null;
  const place = [...(found.matching_etablissements ?? []), found.siege].find((item) => item.siret === digits);
  return {
    ...(await recordOf(found)),
    createdOn: found.date_creation ?? '',
    ceasedOn: found.etat_administratif === 'C' ? (found.date_fermeture ?? '') : '',
    workforce: WORKFORCE[found.tranche_effectif_salarie ?? ''] ?? '',
    size: SIZES[found.categorie_entreprise ?? ''] ?? '',
    managers: (found.dirigeants ?? [])
      .filter((item) => !/commissaire aux comptes/iu.test(item.qualite ?? ''))
      .map(managerOf)
      .filter(Boolean),
    establishment: place
      ? {
          siret: place.siret,
          active: place.etat_administratif !== 'F' && found.etat_administratif !== 'C',
          closedOn: place.etat_administratif === 'F' ? (place.date_fermeture ?? '') : '',
          ...officeOf(place),
        }
      : null,
  };
}

/** What the screens show of a company: read at once (`findDebtorCompany`), or kept by the API (`companyCardOf`). */
export type CompanyCard = Pick<
  DebtorCompany,
  | 'name'
  | 'active'
  | 'ceasedOn'
  | 'createdOn'
  | 'legalForm'
  | 'activity'
  | 'workforce'
  | 'size'
  | 'vatNumber'
  | 'siret'
  | 'line'
  | 'postalCode'
  | 'city'
  | 'managers'
>;
/** The record kept by the API (19/12/2026), in codes and capitals as the register writes them, worded for the screens. */
export function companyCardOf(record: {
  siren: string;
  name: string;
  active: boolean;
  ceasedOn: string | null;
  createdOn: string | null;
  legalCategory: string | null;
  activity: string | null;
  workforce: string | null;
  size: string | null;
  siret: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  managers: readonly { name: string; role: string }[];
}): CompanyCard {
  return {
    name: record.name,
    active: record.active,
    ceasedOn: record.ceasedOn ?? '',
    createdOn: record.createdOn ?? '',
    legalForm: LEGAL_FORMS[record.legalCategory ?? ''] ?? '',
    activity: record.activity ?? '',
    workforce: WORKFORCE[record.workforce ?? ''] ?? '',
    size: SIZES[record.size ?? ''] ?? '',
    vatNumber: vatNumberOf(record.siren),
    siret: record.siret ?? '',
    line: softened(record.street ?? ''),
    postalCode: record.postalCode ?? '',
    city: softened(record.city ?? ''),
    managers: record.managers.map(({ name, role }) => [softened(name), role].filter(Boolean).join(', ')),
  };
}

/** French intracommunity VAT number of a SIREN: FR, a key of 2 digits, the SIREN. */
export function vatNumberOf(siren: string): string {
  const digits = siren.replace(/\s/gu, '');
  if (!/^\d{9}$/u.test(digits)) return '';
  const key = (12 + 3 * (Number(digits) % 97)) % 97;
  return `FR${String(key).padStart(2, '0')}${digits}`;
}

export interface PublishedRate {
  /** In percent, as published: 2.65. */
  rate: number;
  /** Day it applies from, YYYY-MM-DD. */
  since: string;
}
const ecbAnswer = z.object({
  dataSets: z.array(z.object({ series: z.record(z.string(), z.object({ observations: z.record(z.string(), z.array(z.number().nullable())) })) })),
  structure: z.object({ dimensions: z.object({ observation: z.array(z.object({ values: z.array(z.object({ id: z.string() })) })) }) }),
});
/**
 * Rate of the main refinancing operations of the ECB in force on a day (YYYY-MM-DD; the last one without), the base of
 * the late payment rate between professionals: the one of 1 January or 1 July holds for the whole semester.
 */
export async function ecbRateOn(day?: string, signal?: AbortSignal): Promise<PublishedRate | null> {
  const params = new URLSearchParams({ lastNObservations: '1', format: 'jsondata', detail: 'dataonly', ...(day ? { endPeriod: day } : {}) });
  const answer = await read(ecbAnswer, `${PUBLIC_DATA.ecbRate}?${params}`, signal);
  const series = answer && Object.values(answer.dataSets[0]?.series ?? {})[0];
  const days = answer?.structure.dimensions.observation[0]?.values ?? [];
  const [index, values] = Object.entries(series?.observations ?? {}).at(-1) ?? [];
  const rate = values?.[0];
  const since = index === undefined ? undefined : days[Number(index)]?.id;
  return typeof rate === 'number' && since ? { rate, since } : null;
}

const holidaysAnswer = z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/u), z.string());
const holidayYears = new Map<number, Promise<Record<string, string>>>();
/**
 * Public holidays of metropolitan France in a year, as the State publishes them: { '2026-12-25': 'Jour de Noël' }. Only
 * the year leaves; read once per year and page. Empty if out of reach.
 */
export function holidaysOf(year: number): Promise<Record<string, string>> {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return Promise.resolve({});
  const known = holidayYears.get(year);
  if (known) return known;
  const asked = read(holidaysAnswer, `${PUBLIC_DATA.holidays}/${year}.json`).then((answer) => {
    if (!answer) holidayYears.delete(year);
    return answer ?? {};
  });
  holidayYears.set(year, asked);
  return asked;
}
