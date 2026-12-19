import { z } from 'zod';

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
export const canEnrich = (actor: { role: string }): boolean => actor.role === 'DIRECTOR' || actor.role === 'COLLECTION_MANAGER';
