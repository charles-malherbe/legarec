import { z } from 'zod';

export const templateKind = z.enum(['LETTER', 'EMAIL', 'SMS', 'INVOICE', 'CONTRACT']);
export const templateStatus = z.enum(['PUBLISHED', 'IMPORTED', 'RESTORED', 'WAITING']);
export const templateCheck = z.object({ level: z.enum(['OK', 'WARNING', 'ERROR']), label: z.string(), detail: z.string() });
export type TemplateCheck = z.infer<typeof templateCheck>;
export const templateImport = z.object({ fileName: z.string(), accepted: z.boolean(), checks: z.array(templateCheck), previewHtml: z.string() });
export type TemplateImport = z.infer<typeof templateImport>;
export const templateSummary = z.object({
  id: z.string(),
  name: z.string(),
  channel: z.string(),
  category: z.enum(['COLLECTION', 'BILLING']),
  date: z.string(),
  uses: z.number().int(),
  /** Added by the firm. */
  custom: z.boolean(),
  /** Added by the firm, or a billing template of the catalogue (03/12/2026): those of the reminders and letters stay. */
  removable: z.boolean(),
  /** Where it is used, said beside a template that cannot be removed. */
  usedBy: z.string(),
});
/** The templates of the catalogue that no sending uses: Facturation › Créer depuis un modèle only (03/12/2026). */
export const REMOVABLE_CATALOGUE_TEMPLATES: readonly string[] = ['fac-com', 'fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention'];
export const templatesData = z.object({ items: z.array(templateSummary) });
export const templateDetail = templateSummary.extend({
  kind: templateKind,
  registered: z.boolean(),
  quote: z.boolean(),
  version: z.number().int(),
  author: z.string(),
  subject: z.string().nullable(),
  body: z.string(),
  lines: z.array(z.object({ label: z.string(), detail: z.string(), amount: z.string() })),
  totals: z.array(z.string()),
  fileName: z.string(),
  fileSize: z.string(),
  source: z.string(),
  block: z.string(),
  status: templateStatus,
  canImport: z.boolean(),
  canValidate: z.boolean(),
  validator: z.string(),
  pending: templateImport.nullable(),
  versions: z.array(z.object({ number: z.number().int(), what: z.string(), who: z.string(), state: z.enum(['PUBLISHED', 'ARCHIVED']) })),
  samples: z.array(z.object({ id: z.string(), label: z.string(), values: z.record(z.string(), z.string()) })),
});
export type TemplateDetail = z.infer<typeof templateDetail>;

/** What the firm may add: a letter, an e-mail or an SMS of recovery; invoices and contracts stay those of the catalogue. */
export const CUSTOM_TEMPLATE_KINDS = ['LETTER', 'EMAIL', 'SMS'] as const;
export const CUSTOM_TEMPLATE_CHANNELS: Record<(typeof CUSTOM_TEMPLATE_KINDS)[number], string> = { LETTER: 'Courrier', EMAIL: 'E-mail', SMS: 'SMS' };
export const templateCreated = z.object({ id: z.string() });

/** 500 KB, as announced on the import screen. */
export const TEMPLATE_MAX_BYTES = 500_000;
