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
  /** Added by the firm, rather than one of the catalogue: the only ones removed (13/12/2026), by whoever may hide them. */
  custom: z.boolean(),
  /** Hidden: kept with its versions, offered neither to send nor to generate, shown again at will (question 290). */
  hidden: z.boolean(),
  /** What still uses it once hidden (the automatic reminders, the remittances), as said beside it; null when nothing does. */
  whileHidden: z.string().nullable(),
});
export const templatesData = z.object({ items: z.array(templateSummary) });

/** Templates of the catalogue used by the automatic reminders or a scenario: they keep using them once hidden. */
export const AUTOMATED_TEMPLATES = ['amiable', 'ferme', 'demeure', 'rappel', 'relance-email-1', 'relance-email-2', 'relance-email-3', 'sms'] as const;
export const isAutomatedTemplate = (id: string) => (AUTOMATED_TEMPLATES as readonly string[]).includes(id);
/**
 * Every template may be hidden, none of the catalogue removed (question 290, answer of the user, 07/12/2026; those the firm
 * added are removed since 13/12/2026). A hidden template is offered neither to send nor to generate by hand; what sends it on
 * its own keeps using it, as said here.
 */
export const WHILE_HIDDEN: Record<string, string> = {
  'fac-com': 'Masqué, ce modèle reste utilisé par les reversements pour la facture de commission de chaque mois.',
  demeure:
    'Masquée, la mise en demeure n’est plus proposée dans Rédiger un courrier ; les relances automatiques et les scénarios continuent de l’utiliser.',
};
export const AUTOMATED_WHILE_HIDDEN = 'Masqué, ce modèle reste utilisé par les relances automatiques et les scénarios.';
export const whileHidden = (id: string): string | null => WHILE_HIDDEN[id] ?? (isAutomatedTemplate(id) ? AUTOMATED_WHILE_HIDDEN : null);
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
