import { z } from 'zod';

export const templateKind = z.enum(['LETTER', 'EMAIL', 'SMS', 'INVOICE', 'CONTRACT']);
export const templateStatus = z.enum(['PUBLISHED', 'IMPORTED', 'RESTORED', 'WAITING']);
export const templateCheck = z.object({ level: z.enum(['OK', 'WARNING', 'ERROR']), label: z.string(), detail: z.string() });
export type TemplateCheck = z.infer<typeof templateCheck>;
/** The line a check names (« Champ inconnu, ligne 43 »), to lead the editor of the espace to it; null when it names none. */
export const checkLine = (check: { label: string }): number | null => {
  const found = /, ligne (\d+)$/u.exec(check.label)?.[1];
  return found ? Number(found) : null;
};

/** The zone a check of a text template names (« HTML dans « Corps du courrier », ligne 3 »), by its label; null when none. */
export const checkZone = (check: { label: string }): string | null => /« ([^»]+) »/u.exec(check.label)?.[1] ?? null;

/** The file imported and waiting, its checks, and its text (14/12/2026): corrected in the editor of the espace, compared with the version in service. */
export const templateImport = z.object({ fileName: z.string(), accepted: z.boolean(), checks: z.array(templateCheck), source: z.string() });
export type TemplateImport = z.infer<typeof templateImport>;
/** The documents of Facturation a template writes (24/12/2026). */
export const billingModelKind = z.enum(['INVOICE', 'QUOTE', 'CONTRACT', 'CREDIT_NOTE']);
export type BillingModelKind = z.infer<typeof billingModelKind>;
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
  /** The document of Facturation it writes; null for a letter, an e-mail or an SMS. */
  billing: billingModelKind.nullable(),
  /** Used as it is: one of the catalogue, or one of the firm with a version published. */
  ready: z.boolean(),
});
export type TemplateSummary = z.infer<typeof templateSummary>;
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
  avoir: 'Masqué, ce modèle reste utilisé pour imprimer les avoirs.',
  demeure: 'Masquée, la mise en demeure n’est plus proposée dans la page Rédaction ; les relances automatiques et les scénarios continuent de l’utiliser.',
};
export const AUTOMATED_WHILE_HIDDEN = 'Masqué, ce modèle reste utilisé par les relances automatiques et les scénarios.';
export const whileHidden = (id: string): string | null => WHILE_HIDDEN[id] ?? (isAutomatedTemplate(id) ? AUTOMATED_WHILE_HIDDEN : null);
/**
 * The model of Facturation that a template of the catalogue stands for: `<type>:<model>`. One for each type since 24/12/2026
 * (« Ne laisser qu'un modèle… »); « forfait » is the code an invoice typed by hand has always been kept with.
 */
export const BILLING_MODEL_OF: Record<'fac-com' | 'dev-amiable' | 'con-convention', string> = {
  'fac-com': 'INVOICE:forfait',
  'dev-amiable': 'QUOTE:amiable',
  'con-convention': 'CONTRACT:convention',
};
/** A zone of a template as the espace edits it (15/12/2026): its name in the file, its label, its limits and its text. */
export const templateZone = z.object({
  name: z.string(),
  label: z.string(),
  max: z.number().int(),
  singleLine: z.boolean(),
  text: z.string(),
});
export type TemplateZone = z.infer<typeof templateZone>;
/** A version imported and waiting, its checks, and its zones: corrected in the editor of the espace, compared zone by zone. */
export const templateZonesImport = z.object({
  fileName: z.string(),
  accepted: z.boolean(),
  checks: z.array(templateCheck),
  zones: z.record(z.string(), z.string()),
});
export type TemplateZonesImport = z.infer<typeof templateZonesImport>;
export const templateDetail = templateSummary.extend({
  kind: templateKind,
  registered: z.boolean(),
  quote: z.boolean(),
  /** A credit note: an invoice that corrects another. */
  credit: z.boolean(),
  version: z.number().int(),
  author: z.string(),
  usedBy: z.string(),
  subject: z.string().nullable(),
  body: z.string(),
  /** The `.txt` file of the version in service (`## zone` sections, question 465), and its name. */
  fileName: z.string(),
  fileSize: z.string(),
  source: z.string(),
  /** The zones of the version in service, in the order of the template. */
  zones: z.array(templateZone),
  /** The fields this template may name, for « Insérer un champ de fusion ». */
  fields: z.array(z.string()),
  status: templateStatus,
  canImport: z.boolean(),
  canValidate: z.boolean(),
  validator: z.string(),
  pending: templateZonesImport.nullable(),
  versions: z.array(z.object({ number: z.number().int(), what: z.string(), who: z.string(), state: z.enum(['PUBLISHED', 'ARCHIVED']) })),
  samples: z.array(z.object({ id: z.string(), label: z.string(), values: z.record(z.string(), z.string()) })),
});
export type TemplateDetail = z.infer<typeof templateDetail>;

/** What the firm may add: a letter, simple or registered, an e-mail or an SMS of recovery. */
export const ADDABLE_TEMPLATE_KINDS = ['LETTER', 'REGISTERED_LETTER', 'EMAIL', 'SMS'] as const;
export type AddableTemplateKind = (typeof ADDABLE_TEMPLATE_KINDS)[number];
/** What a template of the firm may be: those of Facturation were added for a day (24/12/2026), and are kept, hidden. */
export const CUSTOM_TEMPLATE_KINDS = ['LETTER', 'REGISTERED_LETTER', 'EMAIL', 'SMS', 'INVOICE', 'QUOTE', 'CONTRACT', 'CREDIT_NOTE'] as const;
export type CustomTemplateKind = (typeof CUSTOM_TEMPLATE_KINDS)[number];
export const CUSTOM_TEMPLATE_CHANNELS: Record<CustomTemplateKind, string> = {
  LETTER: 'Courrier',
  REGISTERED_LETTER: 'LRAR',
  EMAIL: 'E-mail',
  SMS: 'SMS',
  INVOICE: 'Facture',
  QUOTE: 'Devis',
  CONTRACT: 'Contrat',
  CREDIT_NOTE: 'Avoir',
};
/** The code of a template of the firm, never one of the catalogue: as PostgreSQL draws it. */
export const isOwnTemplate = (code: string) => /^perso-[0-9a-f]{12}$/u.test(code);
export const templateCreated = z.object({ id: z.string() });
/** A PDF preview asked: written by the worker, then read at `GET /templates/previews/:id/file`. */
export const templatePreviewAsked = z.object({ id: z.string() });

/**
 * The preview of a template, rendered by the API as it leaves (React since 15/12/2026): its version in service, the file
 * imported and waiting, or an earlier version; filled with an example of the preview and the values of the firm.
 * `highlight`: each value filled in is marked with its field (« Repérer les champs »).
 */
export const templateRenderQuery = z.object({
  version: z
    .union([z.enum(['current', 'pending']), z.coerce.number().int().positive().max(100_000)])
    .catch('current')
    .default('current'),
  sample: z.string().min(1).max(20).catch('bp').default('bp'),
  highlight: z
    .enum(['0', '1'])
    .catch('0')
    .default('0')
    .transform((value) => value === '1'),
});
/**
 * A letter or an e-mail: its subject and its page, to show in a frame without any right (`sandbox`), the fields marked
 * `<mark class="champ">` when asked. A text message: its segments, each value with its field. `incomplete`: a value of the
 * firm, or a text of the template, still between brackets, so that nothing would leave with it.
 */
export const templateRender = z.object({
  subject: z.string(),
  html: z.string(),
  segments: z.array(z.object({ text: z.string(), field: z.string().nullable() })),
  incomplete: z.boolean(),
});
export type TemplateRender = z.infer<typeof templateRender>;
/**
 * `POST /templates/:id/draft` (14/12/2026): the text being written in the editor of the espace, checked as an import is and,
 * once accepted, rendered as the preview; nothing is kept. Saved, it is imported, checked again and validated as any file.
 */
export const templateDraft = z.object({ accepted: z.boolean(), checks: z.array(templateCheck), render: templateRender.nullable() });
export type TemplateDraft = z.infer<typeof templateDraft>;

/** 500 KB, as announced on the import screen. */
export const TEMPLATE_MAX_BYTES = 500_000;

/** The transactional e-mails are downloaded as a Handlebars file, `.hbs` (14/12/2026). */
export const TEMPLATE_FILE_TYPE = 'text/x-handlebars-template; charset=utf-8';
/** The templates of Paramètres › Modèles are a text file of sections, `.txt` (15/12/2026, question 465). */
export const TEMPLATE_TEXT_FILE_TYPE = 'text/plain; charset=utf-8';
