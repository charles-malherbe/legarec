import { z } from 'zod';
import { safeFetch, type Resolve, type Transport } from '../../net/safe-fetch';
import type { Throttle } from '../../net/throttle';
import type { Cache } from '../../storage/cache';

/**
 * API Recherche d'entreprises (Sirene, RNE), read on 18/12/2026: no key; 7 requests a second per address, then 429 with
 * Retry-After; a SIREN or a SIRET alone in `q` is a direct lookup that ignores every filter; a text needs 3 characters;
 * an unknown postal code answers 400. Companies that refuse any diffusion are not in it: not found is not a proof.
 */
export const REGISTRY = 'https://recherche-entreprises.api.gouv.fr/search';
/** The page of the State on one company, for the provenance. */
export const pageOf = (siren: string) => `https://annuaire-entreprises.data.gouv.fr/entreprise/${siren}`;

/** Values withheld at the request of the person, in the middle of an answer. */
const WITHHELD = /\[(?:PROTÉGÉ|NON-DIFFUSIBLE|ND)\]/iu;
const text = z
  .string()
  .nullish()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed && !WITHHELD.test(trimmed) ? trimmed : null;
  });
const names = z
  .array(text)
  .nullish()
  .transform((list) => (list ?? []).filter((name) => name !== null));

const establishment = z.object({
  siret: text,
  adresse: text,
  code_postal: text,
  libelle_commune: text,
  etat_administratif: text,
  nom_commercial: text,
  liste_enseignes: names,
});
/** Only what the service uses: a birth date, a nationality or the accounts never enter it, nor its cache. */
const unit = z.object({
  siren: z.string().regex(/^\d{9}$/u),
  siren_conserve: text,
  nom_complet: text,
  nom_raison_sociale: text,
  sigle: text,
  etat_administratif: text,
  activite_principale: text,
  /** Gone from the answer on 1 January 2027, when `activite_principale` itself becomes NAF 2025. */
  activite_principale_naf25: text,
  tranche_effectif_salarie: text,
  date_creation: text,
  statut_diffusion: text,
  opposition_diffusion_commerciale: z.boolean().nullish(),
  siege: establishment.nullish(),
  matching_etablissements: z.array(establishment).nullish(),
  dirigeants: z.array(z.object({ type_dirigeant: text, nom: text, prenoms: text, denomination: text, qualite: text }).partial()).nullish(),
});
export type Unit = z.infer<typeof unit>;
export type Establishment = z.infer<typeof establishment>;
const answer = z.object({ results: z.array(unit), total_results: z.number().int() });

export interface SearchResult {
  units: Unit[];
  checkedAt: string;
}

/** The register did not answer, or not as documented. Never says what was asked. */
export class RegistryUnavailable extends Error {
  override readonly name = 'RegistryUnavailable';
  constructor(readonly status: number) {
    super(`Registry unavailable: ${status}`);
  }
}

/** A pause longer than this is not waited for: the record is answered, and may be asked again. */
const PATIENCE_MS = 5_000;

export class RegistryClient {
  constructor(private readonly parts: { cache: Cache; throttle: Throttle; userAgent: string; transport?: Transport; resolve?: Resolve }) {}

  /** `q`: a SIREN, a SIRET, or a name. With a postal code, the companies that have an establishment there. */
  async search(q: string, options: { postalCode?: string; signal?: AbortSignal } = {}): Promise<SearchResult> {
    const params = new URLSearchParams({
      q,
      per_page: /^\d+$/u.test(q) ? '1' : '25',
      minimal: 'true',
      include: 'siege,dirigeants,matching_etablissements',
      ...(options.postalCode ? { code_postal: options.postalCode } : {}),
    });
    const question = params.toString();
    const kept = this.parts.cache.get('registry', question);
    if (kept) return { units: z.array(unit).parse(kept.value), checkedAt: kept.checkedAt };
    const units = await this.ask(question, options.signal, true);
    // A company created tomorrow must be found tomorrow: an empty answer is not kept.
    return { units, checkedAt: units.length ? this.parts.cache.set('registry', question, units) : new Date().toISOString() };
  }

  private async ask(question: string, signal: AbortSignal | undefined, again: boolean): Promise<Unit[]> {
    const { throttle, userAgent, transport, resolve } = this.parts;
    await throttle.turn(signal);
    const response = await safeFetch(`${REGISTRY}?${question}`, {
      headers: { Accept: 'application/json', 'User-Agent': userAgent },
      timeoutMs: 8_000,
      maxBytes: 5 * 1024 * 1024,
      maxRedirects: 0,
      signal,
      transport,
      resolve,
    });
    if (response.status === 429) {
      const pause = retryAfterMs(response.headers['retry-after']);
      throttle.hold(pause);
      if (again && pause <= PATIENCE_MS) return this.ask(question, signal, false);
    }
    // A text too short, a postal code that does not exist: nothing can match.
    if (response.status === 400) return [];
    if (response.status !== 200) throw new RegistryUnavailable(response.status);
    try {
      return answer.parse(JSON.parse(response.body.toString('utf8'))).results;
    } catch {
      throw new RegistryUnavailable(response.status);
    }
  }
}

/** Seconds, or a date; a second when the header is missing. */
function retryAfterMs(header: string | undefined): number {
  if (header && /^\d+$/u.test(header.trim())) return Number(header) * 1000;
  const date = Date.parse(header ?? '');
  return Number.isNaN(date) ? 1_000 : Math.max(0, date - Date.now());
}
