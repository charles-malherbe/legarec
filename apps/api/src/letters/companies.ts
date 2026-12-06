import { z } from 'zod';
import type { PostalAddress } from './mysendingbox';

/**
 * API Recherche d'entreprises (Sirene register of the Insee), as `PUBLIC_DATA.companies` of `packages/platform`: no key.
 * The worker asks it whether a letter to a company goes to one of its known establishments (question 112) before it
 * carries the access code. Only the SIRET leaves, never a name of the case, a reference nor a code.
 */
const COMPANIES = 'https://recherche-entreprises.api.gouv.fr/search';
const TIMEOUT_MS = 5_000;

/** What the register says of an establishment: its address, and whether it is still open. */
export interface Establishment {
  siret: string;
  active: boolean;
  street: string;
  postalCode: string;
  city: string;
}
/** Asks the register: `fetch`, or a fake in the tests. No test ever reaches it. */
export type CompanyRegister = (siret: string) => Promise<Establishment | null>;

const place = z.object({
  siret: z.string(),
  etat_administratif: z.string().nullable().optional(),
  numero_voie: z.string().nullable().optional(),
  indice_repetition: z.string().nullable().optional(),
  type_voie: z.string().nullable().optional(),
  libelle_voie: z.string().nullable().optional(),
  adresse: z.string().nullable().optional(),
  code_postal: z.string().nullable().optional(),
  libelle_commune: z.string().nullable().optional(),
});
const answer = z.object({
  results: z.array(
    z.object({
      etat_administratif: z.string().nullable().optional(),
      siege: place.nullable().optional(),
      matching_etablissements: z.array(place).nullable().optional(),
    }),
  ),
});

/** The register read by `fetch`: whatever does not answer, or answers something else, is « unknown ». */
export function companyRegister(fetcher: (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>): CompanyRegister {
  return async (siret) => {
    if (!/^\d{14}$/u.test(siret)) return null;
    try {
      const params = new URLSearchParams({ q: siret, per_page: '1', page: '1' });
      const response = await fetcher(`${COMPANIES}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/json' } });
      if (!response.ok) return null;
      const parsed = answer.safeParse(await response.json());
      if (!parsed.success) return null;
      for (const company of parsed.data.results) {
        const found = [...(company.matching_etablissements ?? []), ...(company.siege ? [company.siege] : [])].find((item) => item.siret === siret);
        if (!found) continue;
        const street = [found.numero_voie, found.indice_repetition, found.type_voie, found.libelle_voie].filter(Boolean).join(' ');
        return {
          siret,
          active: found.etat_administratif === 'A' && company.etat_administratif !== 'C',
          street: street || (found.adresse ?? ''),
          postalCode: found.code_postal ?? '',
          city: found.libelle_commune ?? '',
        };
      }
      return null;
    } catch {
      return null;
    }
  };
}

/** The usual short forms of the register, written in full on both sides. */
const WORDS: Record<string, string> = {
  AV: 'AVENUE',
  BD: 'BOULEVARD',
  BLVD: 'BOULEVARD',
  CHE: 'CHEMIN',
  CHEM: 'CHEMIN',
  IMP: 'IMPASSE',
  PL: 'PLACE',
  RTE: 'ROUTE',
  R: 'RUE',
  ALL: 'ALLEE',
  CRS: 'COURS',
  FG: 'FAUBOURG',
  FBG: 'FAUBOURG',
  SQ: 'SQUARE',
  QU: 'QUAI',
  ZA: 'ZONE ARTISANALE',
  ZI: 'ZONE INDUSTRIELLE',
  ST: 'SAINT',
  STE: 'SAINTE',
  B: 'BIS',
  T: 'TER',
};
const wordsOf = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .flatMap((word) => (WORDS[word] ?? word).split(' '));
/** « PARIS 8 », « Paris 8e arrondissement », « Paris cedex 08 »: the commune, without what follows it. */
const communeOf = (text: string) =>
  wordsOf(text)
    .filter((word) => !/^\d/u.test(word) && !['CEDEX', 'ARRONDISSEMENT', 'ER', 'E'].includes(word))
    .join(' ');

/**
 * The letter goes to that establishment: same postal code, same commune, and every word of its street (number, type,
 * name) in the address of the letter. Anything less, and the letter leaves without the code.
 */
export function sameEstablishment(to: PostalAddress, establishment: Establishment): boolean {
  if (!establishment.active) return false;
  if (establishment.postalCode.trim() !== to.postalCode.trim()) return false;
  const city = communeOf(establishment.city);
  if (!city || city !== communeOf(to.city)) return false;
  const street = wordsOf(establishment.street);
  if (street.length === 0) return false;
  const written = new Set(to.lines.flatMap(wordsOf));
  return street.every((word) => written.has(word));
}
