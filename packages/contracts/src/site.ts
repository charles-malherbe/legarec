import { z } from 'zod';
import { isPlaceholder } from './firm';
import { atMost, EMAIL_MAX, NAME_MAX, NUMBER_MAX } from './limits';
import { AMOUNT_MAX } from './money';

/**
 * The public site of the firm, www.legarec.fr (request of the user, 26/12/2026): what it reads of the settings, and its
 * contact form. The page (`apps/site`) is plain HTML without a build: `scripts/site.test.ts` checks it says the same.
 */

/** Where the form writes, and the address shown on the site, until the firm changes them in Paramètres techniques › Site vitrine. */
export const SITE_CONTACT_EMAIL = 'contact@legarec.fr';

/** What each choice of the form means, by the code the page sends. */
export const CONTACT_CLAIM_AGES = {
  UNDER_3_MONTHS: 'Moins de 3 mois',
  FROM_3_TO_12_MONTHS: 'De 3 à 12 mois',
  FROM_1_TO_2_YEARS: 'De 1 à 2 ans',
  OVER_2_YEARS: 'Plus de 2 ans',
} as const;
export const CONTACT_DEBTOR_KINDS = { COMPANY: 'Une entreprise', INDIVIDUAL: 'Un particulier', SEVERAL: 'Plusieurs débiteurs' } as const;
export const CONTACT_REASONS = {
  PAYMENT_PLAN: 'Proposer un échéancier',
  DISPUTE: 'Contester la somme',
  ALREADY_PAID: 'Signaler un paiement déjà effectué',
  PROOF: 'Obtenir un justificatif',
  OTHER: 'Autre demande',
} as const;
const codes = <T extends Record<string, string>>(labels: T) => z.enum(Object.keys(labels) as [keyof T & string, ...(keyof T & string)[]]);

export const CONTACT_MESSAGE_MAX = 5000;
export const CONTACT_COMPANY_MAX = 200;
/** One line: neither a line break nor a control character, so that nothing can pass for another field of the e-mail. */
const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max, atMost(max))
    // eslint-disable-next-line no-control-regex -- the control characters are what is refused
    .regex(/^[^\u0000-\u001f\u007f]*$/u, { error: 'Sur une seule ligne.' });
const contact = {
  /** Drawn by the page for one message: the same message sent twice arrives once. */
  id: z.uuid(),
  name: line(NAME_MAX),
  company: line(CONTACT_COMPANY_MAX).optional(),
  email: z.email().max(EMAIL_MAX),
  phone: z
    .string()
    .trim()
    .max(NUMBER_MAX)
    .regex(/^\+?[\d\s.()/-]{10,}$/u, { error: 'Le numéro doit compter au moins 10 chiffres.' })
    .optional(),
  message: z.string().trim().min(1).max(CONTACT_MESSAGE_MAX, atMost(CONTACT_MESSAGE_MAX)),
  /** Hidden from the visitors: whatever fills it is a robot, answered as anyone and written nowhere. */
  website: z.string().max(500).optional(),
};
/** `POST /public/contact`. */
export const contactMessageBody = z.discriminatedUnion('profile', [
  z.strictObject({
    profile: z.literal('CREDITOR'),
    ...contact,
    amount: z.number().int().min(1).max(AMOUNT_MAX, { error: 'Ce montant dépasse 20 000 000 €.' }),
    claimAge: codes(CONTACT_CLAIM_AGES),
    debtorKind: codes(CONTACT_DEBTOR_KINDS),
  }),
  z.strictObject({ profile: z.literal('DEBTOR'), ...contact, reason: codes(CONTACT_REASONS), reference: line(NAME_MAX) }),
]);
export type ContactMessage = z.infer<typeof contactMessageBody>;
/** Bodies of the routes of the public site: no portal ever sends them. */
export const PUBLIC_BODIES = { 'POST /public/contact': contactMessageBody } as const;

const FIRM_KEYS = ['name', 'phone', 'address', 'siren', 'vat', 'legalForm', 'rcs', 'publisher', 'host', 'hostAddress', 'hostPhone'] as const;
const SITE_KEYS = ['email', 'insurance', 'mediator', 'retention'] as const;
type WebsiteText = (typeof FIRM_KEYS)[number] | (typeof SITE_KEYS)[number];
const shown = z.string().nullable();
/**
 * `GET /public/site`: the firm as Paramètres › Cabinet says it, then what Paramètres techniques › Site vitrine adds. `null`:
 * not typed yet, the page keeps its own words. `form`: the contact form is in service.
 */
export const website = z.object({
  name: shown,
  phone: shown,
  address: shown,
  siren: shown,
  vat: shown,
  legalForm: shown,
  rcs: shown,
  publisher: shown,
  host: shown,
  hostAddress: shown,
  hostPhone: shown,
  email: shown,
  insurance: shown,
  mediator: shown,
  retention: shown,
  form: z.boolean(),
}) satisfies z.ZodType<Record<WebsiteText, string | null> & { form: boolean }>;
export type Website = z.infer<typeof website>;

/** From the values stored: blank or still wholly between brackets is not typed yet; the form is on until it is turned off. */
export function websiteOf(stored: unknown): Website {
  const values = (stored ?? {}) as Record<string, unknown>;
  const typed = (value: unknown) => (typeof value === 'string' && value.trim() !== '' && !isPlaceholder(value) ? value.trim() : null);
  const texts = Object.fromEntries([...FIRM_KEYS, ...SITE_KEYS].map((key) => [key, typed(values[key])])) as Record<WebsiteText, string | null>;
  return { ...texts, form: values.form !== 'false' && values.form !== false };
}
