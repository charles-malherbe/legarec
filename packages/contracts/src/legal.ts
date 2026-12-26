import { z } from 'zod';
import { isPlaceholder } from './firm';

/** Wording of the e-mail kit, approved by the firm for every document (24/11/2026). */
export const L111_8 =
  '« Les frais de recouvrement entrepris sans titre exécutoire restent à la charge du créancier, sauf s’ils concernent un acte dont l’accomplissement est prescrit par la loi au créancier. Toute clause contraire est réputée non écrite, sauf disposition législative contraire. Cependant, le créancier peut demander au juge de l’exécution de mettre à la charge du débiteur de mauvaise foi tout ou partie des frais directement causés par l’acte de recouvrement. »';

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
