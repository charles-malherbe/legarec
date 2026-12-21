import { z } from 'zod';
import { atMost, EMAIL_MAX } from './limits';

/**
 * Enrichissement (19/12/2026): a CSV file of companies and contacts completed by the enrichment service (apps/enrichment)
 * from public sources. The API hands the file over and gives the result back; it keeps neither.
 */
export const enrichmentJob = z.object({
  id: z.uuid(),
  status: z.enum(['RUNNING', 'FINISHED']),
  /** Lines of the file, and those worked through. */
  total: z.number().int(),
  done: z.number().int(),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  /** The day the service erases the file and its result by itself. */
  expiresAt: z.iso.datetime(),
});
export type EnrichmentJob = z.infer<typeof enrichmentJob>;

/** Files of the person who asks, the latest first. `connected`: the service is there, and knows the application. */
export const enrichmentJobs = z.object({ connected: z.boolean(), jobs: z.array(enrichmentJob) });
export type EnrichmentJobs = z.infer<typeof enrichmentJobs>;

/** What the columns of a file may be, as the service names them, and as the screen says them. */
export const ENRICHMENT_COLUMNS = {
  firstName: 'Prénom',
  lastName: 'Nom',
  company: 'Société',
  website: 'Site web',
  siren: 'SIREN',
  siret: 'SIRET',
  email: 'E-mail',
  phone: 'Téléphone',
  postalCode: 'Code postal',
  city: 'Ville',
  country: 'Pays',
} as const satisfies Record<string, string>;

/** A file taken: its job, and the columns recognised (the field, then the title of the column in the file). */
export const enrichmentStarted = enrichmentJob.extend({ columns: z.record(z.string(), z.string()) });
export type EnrichmentStarted = z.infer<typeof enrichmentStarted>;

export const ENRICHMENT_FILE_MAX_MB = 10;
export const enrichmentFileBody = z.custom<Uint8Array>(
  (value) => value instanceof Uint8Array && value.byteLength > 0 && value.byteLength <= ENRICHMENT_FILE_MAX_MB * 1_000_000,
  { error: `Ce fichier est vide ou dépasse ${ENRICHMENT_FILE_MAX_MB} Mo.` },
);

/** Why the service refused a file, said by the screen. */
export const ENRICHMENT_REFUSALS: Record<string, string> = {
  CSV_UNREADABLE: 'Ce fichier n’est pas un CSV lisible : rien n’est envoyé. Enregistrez-le depuis Excel au format « CSV UTF-8 ».',
  CSV_COLUMNS:
    'Aucune colonne utile reconnue : il faut au moins une société, un SIREN, un SIRET, un site web, un e-mail ou un téléphone, avec un titre en première ligne.',
  CSV_TOO_LONG: 'Ce fichier a trop de lignes : 5 000 au plus. Coupez-le en plusieurs fichiers.',
  ENRICHMENT_BUSY: 'Trop de fichiers attendent déjà : réessayez dans quelques minutes.',
  ENRICHMENT_OFF: 'Le service d’enrichissement n’est pas encore relié à l’espace.',
  ENRICHMENT_UNAVAILABLE: 'Le service d’enrichissement ne répond pas : réessayez dans quelques minutes.',
};

/** Who completes files: the Director and the Responsable du recouvrement, who already open the cases. */
export const canEnrich = (actor: { role: string }): boolean => ['DIRECTOR', 'DEVELOPER', 'COLLECTION_MANAGER'].includes(actor.role);

/**
 * An e-mail address checked while it is typed (19/12/2026), on the three portals, by the firm's own service: how it is written,
 * whether its domain receives mail, whether it is a throwaway one. Advice only: no form is ever blocked by it.
 * `UNKNOWN`: the service is off, does not answer, or may not say; the screen then says nothing.
 */
export const emailCheckBody = z.object({ email: z.email({ error: 'Saisissez une adresse e-mail valide.' }).max(EMAIL_MAX, atMost(EMAIL_MAX)) });
export const emailCheck = z.object({
  verdict: z.enum(['DELIVERABLE', 'DOMAIN_OK', 'NO_MAIL', 'REFUSED', 'DISPOSABLE', 'UNKNOWN']),
  /** The whole address with the domain most likely meant (« gmial.com » → « gmail.com »). */
  suggestion: z.string().nullable(),
});
export type EmailCheck = z.infer<typeof emailCheck>;

/** What the simulations answer: addresses of the demonstration, no domain is ever asked. */
export function simulatedEmailCheck(email: string): EmailCheck {
  const at = email.lastIndexOf('@');
  const domain = email.slice(at + 1).toLowerCase();
  const meant = { 'gmial.com': 'gmail.com', 'orange.fra': 'orange.fr' }[domain];
  if (meant) return { verdict: 'NO_MAIL', suggestion: `${email.slice(0, at)}@${meant}` };
  if (domain === 'yopmail.com') return { verdict: 'DISPOSABLE', suggestion: null };
  return { verdict: domain.endsWith('.invalid') ? 'NO_MAIL' : 'DOMAIN_OK', suggestion: null };
}
