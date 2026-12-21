import { z } from 'zod';

/** A manager of a company, as the register of companies names them: never a birth date. */
export const companyManager = z.object({ name: z.string().min(1).max(200), role: z.string().max(200) });
/**
 * What the register of companies says of a company debtor or of a creditor (19/12/2026), read by the worker with the SIREN
 * alone and kept with the day it was read. Codes of the Insee, worded by the screens. Information only: nothing typed by
 * the firm is replaced by it.
 */
export const companyRecord = z.object({
  siren: z.string(),
  name: z.string(),
  active: z.boolean(),
  ceasedOn: z.iso.date().nullable(),
  createdOn: z.iso.date().nullable(),
  legalCategory: z.string().nullable(),
  /** Main activity, code NAF rév. 2 (« 43.39Z »). */
  activity: z.string().nullable(),
  /** Workforce band, code of the Insee (« 11 »). */
  workforce: z.string().nullable(),
  size: z.enum(['PME', 'ETI', 'GE']).nullable(),
  /** SIRET and address of the head office. */
  siret: z.string().nullable(),
  street: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  /** Of a company debtor only: always empty for a creditor. */
  managers: z.array(companyManager).max(10),
  checkedAt: z.iso.datetime(),
});
export type CompanyRecord = z.infer<typeof companyRecord>;
