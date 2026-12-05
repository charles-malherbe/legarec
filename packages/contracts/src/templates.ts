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
  /** Added by the firm, rather than one of the catalogue. */
  custom: z.boolean(),
  /** Every template may be hidden (05/12/2026) but those a mandatory sending needs. */
  hideable: z.boolean(),
  /** Hidden: kept with its versions, offered neither to send nor to generate, shown again at will. */
  hidden: z.boolean(),
  /** Removed logically (05/12/2026): the firm's own, and those of the catalogue no automatic reminder nor scenario uses. */
  removable: z.boolean(),
  /** Why it may not be removed or hidden, as said to whoever tries; null when it may be both. */
  kept: z.string().nullable(),
});
export const templatesData = z.object({ items: z.array(templateSummary) });

/**
 * Templates a mandatory sending needs (05/12/2026): never hidden nor removed. The remittances issue the commission invoice
 * each month; the formal notice comes before any procedure.
 */
export const REQUIRED_TEMPLATES: Record<string, string> = {
  'fac-com': 'Indispensable : les reversements émettent chaque mois la facture de commission. Il ne se masque pas et ne se supprime pas.',
  demeure: 'Indispensable : la mise en demeure précède toute procédure. Elle ne se masque pas et ne se supprime pas.',
};
/** Templates of the catalogue used by the automatic reminders or a scenario: hidden at will, never removed. */
export const AUTOMATED_TEMPLATES = ['amiable', 'ferme', 'demeure', 'rappel', 'relance-email-1', 'relance-email-2', 'relance-email-3', 'sms'] as const;
/** Templates of the catalogue the firm may remove logically: used by hand only. */
export const REMOVABLE_CATALOGUE_TEMPLATES = ['echeancier', 'attestation', 'fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention'] as const;
export const AUTOMATED_TEMPLATE_KEPT =
  'Utilisé par les relances automatiques ou un scénario : il ne se supprime pas. Vous pouvez le masquer ; les relances automatiques continuent de l’utiliser.';
export const isHideableTemplate = (id: string) => !(id in REQUIRED_TEMPLATES);
export const isAutomatedTemplate = (id: string) => (AUTOMATED_TEMPLATES as readonly string[]).includes(id);
/** `custom`: added by the firm, removable whatever it was used for (its history stays). */
export const isRemovableTemplate = (id: string, custom: boolean) => custom || (REMOVABLE_CATALOGUE_TEMPLATES as readonly string[]).includes(id);
/** What is said to whoever would remove or hide a template that may not be. */
export const keptReason = (id: string, custom: boolean): string | null =>
  REQUIRED_TEMPLATES[id] ?? (isRemovableTemplate(id, custom) ? null : AUTOMATED_TEMPLATE_KEPT);
/** The model of Facturation that a template of the catalogue stands for: `<type>:<model>`. */
export const BILLING_MODEL_OF: Record<'fac-frais' | 'fac-forfait' | 'dev-amiable' | 'con-convention', string> = {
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
