import { z } from 'zod';
import { atMost } from './limits';

/**
 * Claude, connected by MCP (21/12/2026, « mcp pour claude lié au site ? », answers 1 and 2): a member of the team reads,
 * from Claude, what they read in the Espace, with a personal token. Read only, `/assistant` routes alone; refused while
 * « Accès de Claude (MCP) » is off in Paramètres techniques › Intégrations et API.
 */

/** `lgp_` then 256 bits: recognisable in a leak, and never mistaken for a session nor a service account. */
export const PERSONAL_TOKEN_DAYS = 90;
/** Live tokens a person may hold at once: one per computer, and no more. */
export const PERSONAL_TOKENS_MAX = 5;
export const PERSONAL_TOKEN_NAME_MAX = 60;

export const newPersonalToken = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: 'Saisissez un nom, par exemple « Claude sur mon ordinateur ».' })
    .max(PERSONAL_TOKEN_NAME_MAX, atMost(PERSONAL_TOKEN_NAME_MAX))
    .regex(/^[^\p{C}]*$/u, { error: 'Le nom ne peut contenir que des caractères affichables.' }),
});
export const personalTokenItem = z.object({
  id: z.string(),
  name: z.string(),
  created: z.string(),
  /** « 21 mars 2027 » */
  expires: z.string(),
  used: z.string(),
});
export type PersonalTokenItem = z.infer<typeof personalTokenItem>;
/** Mon compte › Sécurité et connexion › Claude (MCP): whether the firm opened the access, and the live tokens of this person. */
export const personalTokensData = z.object({ enabled: z.boolean(), items: z.array(personalTokenItem) });
/** Drawn by the API and returned once, never again. */
export const issuedPersonalToken = z.object({ token: z.string(), expires: z.string() });

// ---------------------------------------------------------------- What Claude reads (`/assistant`)

/** `GET /assistant/whoami` */
export const assistantWhoami = z.object({ name: z.string(), role: z.string(), firm: z.string() });

/** `GET /assistant/search?q=`: debtors (their case), creditors and invoices this person reads. */
export const assistantHit = z.object({
  kind: z.enum(['DEBTOR', 'CREDITOR', 'INVOICE']),
  /** What `GET /assistant/cases/:key` or `/assistant/creditors/:key` takes. */
  key: z.string(),
  title: z.string(),
  detail: z.string(),
});
export const assistantSearch = z.object({ hits: z.array(assistantHit) });

const line = z.object({ label: z.string(), value: z.string() });
/**
 * `GET /assistant/cases/:key`: a case as a sentence-sized summary, amounts in euros already written. Never the access code
 * of the debtor, an IBAN, a phone number, an e-mail address nor a note.
 */
export const assistantCase = z.object({
  key: z.string(),
  debtor: z.string(),
  identifier: z.string(),
  reference: z.string(),
  creditor: z.string(),
  status: z.string(),
  officer: z.string(),
  facts: z.array(line),
  invoices: z.array(z.object({ number: z.string(), reference: z.string(), due: z.string(), daysLate: z.number().int(), left: z.string(), state: z.string() })),
  /** The last steps of the case, newest first. */
  history: z.array(z.object({ date: z.string(), title: z.string() })),
  url: z.string(),
});
export type AssistantCase = z.infer<typeof assistantCase>;

/** `GET /assistant/creditors/:key`: the creditor, its mandate and its largest debtors. */
export const assistantCreditor = z.object({
  key: z.string(),
  name: z.string(),
  siren: z.string(),
  facts: z.array(line),
  mandate: z.array(line),
  debtors: z.array(
    z.object({ key: z.string(), name: z.string(), invoices: z.number().int(), owed: z.string(), daysLate: z.number().int(), status: z.string() }),
  ),
  url: z.string(),
});
export type AssistantCreditor = z.infer<typeof assistantCreditor>;

/** `GET /assistant/dashboard`: the figures of the Tableau de bord of this person. */
export const assistantDashboard = z.object({
  scope: z.string(),
  date: z.string(),
  facts: z.array(line),
  priorities: z.array(z.string()),
  topDebtors: z.array(z.object({ name: z.string(), owed: z.string() })),
});
export type AssistantDashboard = z.infer<typeof assistantDashboard>;
