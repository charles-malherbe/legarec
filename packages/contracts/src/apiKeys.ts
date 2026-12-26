import { z } from 'zod';
import { caseStatus } from './dashboard';
import { atMost, ID_MAX } from './limits';
import { cents } from './money';

/**
 * API keys (26/12/2026, « Créer documentation API disponible api.legarec.fr »): a tool of the firm reads Legarec through the
 * `/open` routes, described at https://api.legarec.fr/docs. Read only, with the rights of whoever made the key. Never put
 * in an application given to users: the web, desktop and phone applications keep the session of each person.
 */
/** Days a key may live, by what is chosen. */
export const API_KEY_DAYS = { '90': '3 mois', '180': '6 mois', '365': '1 an' } as const;
export type ApiKeyDays = keyof typeof API_KEY_DAYS;
/** Live keys of the firm at once. */
export const API_KEYS_MAX = 10;
export const API_KEY_NAME_MAX = 60;
/** Requests a minute of one key. */
export const API_KEY_RATE = 120;
/** Cases on a page. */
export const OPEN_PAGE = 50;
const QUERY_MAX = 200;

export const newApiKey = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: 'Saisissez un nom, par exemple « Logiciel comptable ».' })
    .max(API_KEY_NAME_MAX, atMost(API_KEY_NAME_MAX))
    .regex(/^[^\p{C}]*$/u, { error: 'Le nom ne peut contenir que des caractères affichables.' }),
  days: z.enum(Object.keys(API_KEY_DAYS) as [ApiKeyDays, ...ApiKeyDays[]], { error: 'Choisissez une durée de la liste.' }),
});
export const apiKeyItem = z.object({
  id: z.string(),
  name: z.string(),
  createdBy: z.string(),
  created: z.string(),
  /** « 26 mars 2027 » */
  expires: z.string(),
  used: z.string(),
});
export type ApiKeyItem = z.infer<typeof apiKeyItem>;
/** Paramètres techniques › Intégrations et API: the live keys, and where their documentation is. */
export const apiKeysData = z.object({ docsUrl: z.string(), items: z.array(apiKeyItem) });
/** Drawn by the API and returned once, never again. */
export const issuedApiKey = z.object({ key: z.string(), expires: z.string() });

// ---------------------------------------------------------------- What a key reads (`/open`), described in French: the
// documentation is written from these schemas. Never an access code, an IBAN, a phone number, an e-mail address nor a note.

const amount = (text: string) => cents.describe(`${text}, en centimes d’euro`);
const day = (text: string) => z.iso.date().describe(`${text} (AAAA-MM-JJ)`);
const count = (text: string) => z.number().int().describe(text);
const text = (what: string) => z.string().describe(what);

export const openAccount = z.object({
  firm: text('Nom du cabinet'),
  key: text('Nom donné à la clé'),
  expires: day('Dernier jour de validité de la clé'),
  owner: text('Personne qui a créé la clé : la clé lit ce que cette personne lit'),
});

/** The search travels in the body: a name never stands in an address, which journals keep. */
export const openCaseSearch = z.object({
  query: z
    .string()
    .trim()
    .max(QUERY_MAX, atMost(QUERY_MAX))
    .default('')
    .describe('Nom du débiteur, SIRET, référence ou numéro de facture ; vide : tous les dossiers'),
  creditorId: z.string().max(ID_MAX).optional().describe('Limite aux dossiers d’un créancier'),
  page: z.number().int().min(1).max(1000).default(1).describe(`Numéro de page, ${OPEN_PAGE} dossiers par page`),
});
const openCaseItem = z.object({
  id: text('Identifiant du dossier'),
  reference: text('Référence du dossier'),
  debtor: text('Nom du débiteur'),
  identifier: text('SIRET du débiteur, ou « Particulier »'),
  creditorId: text('Identifiant du créancier'),
  creditor: text('Nom du créancier'),
  status: caseStatus.describe('Statut du dossier'),
  statusLabel: text('Statut, tel qu’affiché dans l’espace'),
  principalLeft: amount('Principal restant dû'),
  daysLate: z.number().int().nullable().describe('Jours de retard, ou null si rien n’est échu'),
  officer: z.string().nullable().describe('Gestionnaire, ou null'),
});
export const openCases = z.object({
  total: count('Nombre de dossiers trouvés'),
  page: count('Page rendue'),
  pages: count('Nombre de pages'),
  items: z.array(openCaseItem).describe('Dossiers de la page'),
});
const openFigures = z
  .object({
    principal: amount('Principal'),
    interest: amount('Intérêts'),
    fees: amount('Frais'),
    total: amount('Total'),
    paid: amount('Déjà payé'),
    left: amount('Reste à payer'),
  })
  .describe('Montants');
export const openCase = openCaseItem.extend({
  creditorRef: text('Référence chez le créancier'),
  amounts: openFigures,
  invoices: z
    .array(
      z.object({
        id: text('Identifiant de la facture'),
        number: text('Numéro de la facture'),
        issued: day('Date d’émission'),
        due: day('Échéance'),
        state: text('État de la facture'),
        daysLate: count('Jours de retard'),
        amounts: openFigures,
      }),
    )
    .describe('Factures du dossier, la plus ancienne d’abord'),
  url: text('Adresse du dossier dans l’espace'),
});
export const openCreditorItem = z.object({
  id: text('Identifiant du créancier'),
  name: text('Nom du créancier'),
  siren: text('SIREN'),
  debtors: count('Nombre de débiteurs'),
  invoices: count('Nombre de factures impayées'),
  outstanding: amount('Encours confié'),
  recovered: amount('Montant recouvré'),
});
export const openCreditors = z.object({ items: z.array(openCreditorItem).describe('Créanciers') });
export const openCreditor = openCreditorItem.extend({
  mandateSince: day('Date du mandat'),
  url: text('Adresse du créancier dans l’espace'),
});
export const openFiguresOfDay = z.object({
  date: day('Jour des chiffres'),
  outstanding: amount('Encours'),
  debtors: count('Nombre de débiteurs'),
  invoices: count('Nombre de factures'),
  overdue30: amount('Échu depuis plus de 30 jours'),
  recoveredWeek: amount('Recouvré cette semaine'),
  recoveredMonth: amount('Recouvré ce mois'),
  recoveredYear: amount('Recouvré cette année'),
});
