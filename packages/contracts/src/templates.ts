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
  /** Added by the firm: it may be removed. The catalogue's own never are (reminders and letters use them). */
  custom: z.boolean(),
  /** A template of billing that the firm may hide (03/12/2026); the monthly commission invoice never is. */
  hideable: z.boolean(),
  /** Hidden: kept with its versions, out of the choices of Facturation, shown again at will. */
  hidden: z.boolean(),
});
export const templatesData = z.object({ items: z.array(templateSummary) });

/** Templates of billing the firm may hide (03/12/2026): all but the monthly commission invoice, which the remittances need. */
export const HIDEABLE_TEMPLATES = ['fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention'] as const;
export const isHideableTemplate = (id: string) => (HIDEABLE_TEMPLATES as readonly string[]).includes(id);
/** The model of Facturation that a template of the catalogue stands for: `<type>:<model>`. */
export const BILLING_MODEL_OF: Record<(typeof HIDEABLE_TEMPLATES)[number], string> = {
  'fac-frais': 'INVOICE:frais',
  'fac-forfait': 'INVOICE:forfait',
  'dev-amiable': 'QUOTE:amiable',
  'con-convention': 'CONTRACT:convention',
};
export const templateDetail = templateSummary.extend({
  kind: templateKind,
  registered: z.boolean(),
  quote: z.boolean(),
  version: z.number().int(),
  author: z.string(),
  usedBy: z.string(),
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
/** A PDF preview asked: written by the worker, then read at `GET /templates/previews/:id/file`. */
export const templatePreviewAsked = z.object({ id: z.string() });

/** 500 KB, as announced on the import screen. */
export const TEMPLATE_MAX_BYTES = 500_000;
