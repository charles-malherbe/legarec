import { z } from 'zod';
import { isPlaceholder } from './firm';

/**
 * The second and third paragraphs of the article L. 111-8 of the CPCE, word for word (29/12/2026, in place of the wording of the
 * e-mail kit): the only place where the letters and the e-mails take it.
 */
export const L111_8 =
  '« Les frais de recouvrement entrepris sans titre exécutoire restent à la charge du créancier, sauf s’ils concernent un acte dont l’accomplissement est prescrit par la loi au créancier. Toute stipulation contraire est réputée non écrite, sauf disposition législative contraire. Cependant, le créancier qui justifie du caractère nécessaire des démarches entreprises pour recouvrer sa créance peut demander au juge de l’exécution de laisser tout ou partie des frais ainsi exposés à la charge du débiteur de mauvaise foi. »';

/**
 * What the legal notice of the portals says of the firm (26/12/2026), from Paramètres › Cabinet, where « Remplir depuis le
 * SIREN » reads the register. `null`: not typed yet, the page keeps its value between brackets.
 */
export const legalNotice = z.object({
  name: z.string().nullable(),
  address: z.string().nullable(),
  siren: z.string().nullable(),
  vat: z.string().nullable(),
  legalForm: z.string().nullable(),
  rcs: z.string().nullable(),
  publisher: z.string().nullable(),
  host: z.string().nullable(),
  hostAddress: z.string().nullable(),
  hostPhone: z.string().nullable(),
});
export type LegalNotice = z.infer<typeof legalNotice>;
export const LEGAL_NOTICE_FIELDS = Object.keys(legalNotice.shape) as (keyof LegalNotice)[];

/** From the values stored: blank or still wholly between brackets is not typed yet. */
export function legalNoticeOf(stored: unknown): LegalNotice {
  const values = (stored ?? {}) as Record<string, unknown>;
  const typed = (value: unknown) => (typeof value === 'string' && value.trim() !== '' && !isPlaceholder(value) ? value.trim() : null);
  return Object.fromEntries(LEGAL_NOTICE_FIELDS.map((field) => [field, typed(values[field])])) as LegalNotice;
}
