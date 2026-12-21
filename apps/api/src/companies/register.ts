import type { CompanyRecord } from '@legarec/contracts';
import { z } from 'zod';
import { ProviderRefused } from '../emails/resend';

/**
 * The register of companies (API Recherche d'entreprises: Sirene and RNE) asked with a SIREN alone, for the fields kept of
 * the company debtors and of the creditors (19/12/2026). No key. Neither the address asked nor the answer is logged or
 * thrown: a code only. The birth dates it publishes are never read.
 */
const COMPANIES = 'https://recherche-entreprises.api.gouv.fr/search';
const TIMEOUT_MS = 10_000;
/** One call a second at most: the API allows seven. */
const GAP_MS = 1_000;
const MANAGERS = 10;

export type RegisterRead = Omit<CompanyRecord, 'checkedAt'>;
/** The register in production, made up elsewhere. Null: it does not know the SIREN. */
export interface CompanyDirectory {
  company(siren: string): Promise<RegisterRead | null>;
}

const text = z.string().nullable().optional();
const company = z.object({
  siren: z.string(),
  nom_raison_sociale: text,
  nom_complet: text,
  nature_juridique: text,
  etat_administratif: text,
  activite_principale: text,
  date_creation: text,
  date_fermeture: text,
  tranche_effectif_salarie: text,
  categorie_entreprise: text,
  dirigeants: z
    .array(z.object({ nom: text, prenoms: text, denomination: text, qualite: text, type_dirigeant: text }))
    .nullable()
    .optional(),
  siege: z
    .object({
      siret: text,
      numero_voie: text,
      indice_repetition: text,
      type_voie: text,
      libelle_voie: text,
      adresse: text,
      code_postal: text,
      libelle_commune: text,
    })
    .nullable()
    .optional(),
});
const answer = z.object({ results: z.array(z.unknown()) });

/** One line without control characters; null when empty, or when the company refuses the diffusion of it. */
const clean = (value: string | null | undefined, length: number) => {
  // eslint-disable-next-line no-control-regex -- the base refuses them
  const line = (value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\s]+/gu, ' ').trim();
  return line && !line.includes('NON-DIFFUSIBLE') ? line.slice(0, length).trim() : null;
};
const matching = (value: string | null | undefined, pattern: RegExp) => (value && pattern.test(value) ? value : null);
const DAY = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/u;
const dayIn = (value: string | null | undefined) => {
  const day = matching(value, DAY);
  return day && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day) ? day : null;
};

/** Who runs the company, its legal representatives first: never its auditors. */
function managersOf(list: NonNullable<z.infer<typeof company>['dirigeants']>): RegisterRead['managers'] {
  const read = list.flatMap((one) => {
    const role = clean(one.qualite, 200) ?? '';
    if (/commissaire aux comptes/iu.test(role)) return [];
    const person = one.type_dirigeant === 'personne physique';
    const last = clean(one.nom, 120);
    const name = person ? last && [clean(one.prenoms, 120)?.split(' ')[0], last].filter(Boolean).join(' ') : clean(one.denomination, 200);
    return name ? [{ name: name.slice(0, 200), role }] : [];
  });
  const rank = (role: string) => (/^(?:président|gérant|directeur général)/iu.test(role) ? 0 : /^(?:autre|)$/iu.test(role) ? 2 : 1);
  return read.toSorted((a, b) => rank(a.role) - rank(b.role)).slice(0, MANAGERS);
}

/** What the register answers for this SIREN; null when it does not know it. */
export function recordOf(body: unknown, siren: string): RegisterRead | null {
  const list = answer.safeParse(body);
  if (!list.success) throw new Error('PROVIDER_FAILED');
  const found = list.data.results.map((one) => company.safeParse(one)).find((one) => one.success && one.data.siren === siren)?.data;
  if (!found) return null;
  const office = found.siege;
  const active = found.etat_administratif !== 'C';
  const size = found.categorie_entreprise;
  const street = [office?.numero_voie, office?.indice_repetition, office?.type_voie, office?.libelle_voie].filter(Boolean).join(' ');
  return {
    siren,
    name: clean(found.nom_raison_sociale, 300) ?? clean(found.nom_complet, 300) ?? siren,
    active,
    ceasedOn: active ? null : dayIn(found.date_fermeture),
    createdOn: dayIn(found.date_creation),
    legalCategory: matching(found.nature_juridique, /^\d{4}$/u),
    activity: matching(found.activite_principale, /^\d{2}\.\d{2}[A-Z]$/u),
    workforce: matching(found.tranche_effectif_salarie, /^\d{2}$/u),
    size: size === 'PME' || size === 'ETI' || size === 'GE' ? size : null,
    siret: office?.siret?.startsWith(siren) ? matching(office.siret, /^\d{14}$/u) : null,
    street: clean(street, 300),
    postalCode: matching(office?.code_postal, /^\d{5}$/u),
    city: clean(office?.libelle_commune, 200),
    managers: managersOf(found.dirigeants ?? []),
  };
}

export type RegisterFetch = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Pick<Response, 'status' | 'json'>>;

export class CompanyRegisterClient implements CompanyDirectory {
  private next = 0;

  constructor(
    private readonly http: RegisterFetch,
    private readonly gapMs = GAP_MS,
  ) {}

  async company(siren: string): Promise<RegisterRead | null> {
    if (!/^\d{9}$/u.test(siren)) throw new Error('INVALID_SIREN');
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.gapMs;
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
    const params = new URLSearchParams({ q: siren, per_page: '1', page: '1' });
    let response: Awaited<ReturnType<RegisterFetch>>;
    try {
      response = await this.http(`${COMPANIES}?${params.toString()}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/json' } });
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (response.status === 429) throw new ProviderRefused('PROVIDER_BUSY');
    if (response.status !== 200) throw new Error('PROVIDER_FAILED');
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new Error('PROVIDER_FAILED');
    }
    return recordOf(body, siren);
  }
}

/** Outside production and in every test: no call. The fictitious SIREN of the samples alone are known. */
export class SimulatedCompanies implements CompanyDirectory {
  constructor(private readonly samples: Readonly<Record<string, RegisterRead>> = SAMPLES) {}

  company(siren: string): Promise<RegisterRead | null> {
    return Promise.resolve(this.samples[siren] ?? null);
  }
}

const sample = (siren: string, more: Partial<RegisterRead>): RegisterRead => ({
  siren,
  name: 'SOCIETE FICTIVE',
  active: true,
  ceasedOn: null,
  createdOn: '2012-04-02',
  legalCategory: '5710',
  activity: '43.39Z',
  workforce: '11',
  size: 'PME',
  siret: `${siren}00010`,
  street: '3 RUE DES LILAS',
  postalCode: '75011',
  city: 'PARIS',
  managers: [{ name: 'JULIEN FERRAND', role: 'Président' }],
  ...more,
});
/** As the samples of the BODACC: they fail the key of Luhn, so no company holds them. */
const SAMPLES: Readonly<Record<string, RegisterRead>> = {
  '900100001': sample('900100001', {}),
  '900100002': sample('900100002', { active: false, ceasedOn: '2026-06-30', workforce: null }),
  '900100003': sample('900100003', { size: 'ETI', workforce: '41' }),
};
