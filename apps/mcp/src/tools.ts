import { assistantCase, assistantCreditor, assistantDashboard, assistantSearch, assistantWhoami } from '@legarec/contracts';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { version } from '../package.json';
import { LegarecError, type LegarecClient } from './client';
import { ConfigError } from './config';
import { logger } from './log';
import { renderCase, renderCreditor, renderDashboard, renderSearch, renderWhoami } from './render';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const RIGHTS =
  'Results respect the rights of the person in Legarec: only the cases, creditors and figures they can read in the Espace, nothing else. Read only: nothing is ever changed.';

const QUERY_MIN = 2;
const QUERY_MAX = 100;
const KEY_MAX = 200;

const INSTRUCTIONS = [
  'Legarec is the debt collection software of a French firm. These tools read, with the personal token of one member of its team, what that person can read in the Legarec Espace: nothing more, and never a change.',
  'Start with legarec_rechercher to find a debtor, a creditor or an invoice, then open it with legarec_dossier or legarec_creancier and the key of the hit.',
  'Answer in French. When you mention a case or a creditor, give the link to the Espace (`url`) so the person can open it.',
].join(' ');

/** Builds the client on the first call: a configuration error then reaches Claude, in French, instead of a silent exit. */
export type ClientFactory = () => LegarecClient;

const failure = (message: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text: message }] });

const run = async (tool: string, work: () => Promise<{ text: string; data: Record<string, unknown> }>): Promise<CallToolResult> => {
  try {
    const { text, data } = await work();
    return { content: [{ type: 'text', text }], structuredContent: data };
  } catch (error) {
    if (error instanceof LegarecError || error instanceof ConfigError) {
      logger.warn('tool failed', { tool, reason: error.name });
      return failure(error.message);
    }
    logger.error('tool crashed', { tool });
    return failure('Erreur inattendue de l’extension Legarec : réessayez, puis prévenez le Développeur du cabinet si elle revient.');
  }
};

const checkKey = (key: string) => {
  const value = key.trim();
  if (value.length === 0 || value.length > KEY_MAX || /\p{C}/u.test(value)) {
    throw new LegarecError('Clé invalide : reprenez la clé donnée par legarec_rechercher.');
  }
  return encodeURIComponent(value);
};

export const createServer = (client: ClientFactory) => {
  const server = new McpServer({ name: 'legarec', title: 'Legarec', version }, { instructions: INSTRUCTIONS });

  server.registerTool(
    'legarec_qui_suis_je',
    {
      title: 'Qui suis-je dans Legarec',
      description: `Tells who the Legarec token belongs to: name, role and firm. Use it first if unsure whose rights apply, or to check that the connection works. ${RIGHTS}`,
      outputSchema: assistantWhoami,
      annotations: { title: 'Qui suis-je dans Legarec', ...READ_ONLY },
    },
    () =>
      run('legarec_qui_suis_je', async () => {
        const me = await client().get('/assistant/whoami', assistantWhoami);
        return { text: renderWhoami(me), data: me };
      }),
  );

  server.registerTool(
    'legarec_rechercher',
    {
      title: 'Rechercher dans Legarec',
      description: `Searches Legarec for debtors (their case), creditors and invoices by name, SIREN, reference or invoice number (2 to 100 characters). Use it to find the key that legarec_dossier (DEBTOR or INVOICE hits) or legarec_creancier (CREDITOR hits) takes. ${RIGHTS}`,
      inputSchema: { query: z.string().describe('Text to look for: a name, a SIREN, a case reference or an invoice number (2 to 100 characters).') },
      outputSchema: assistantSearch,
      annotations: { title: 'Rechercher dans Legarec', ...READ_ONLY },
    },
    ({ query }) =>
      run('legarec_rechercher', async () => {
        const q = query.trim();
        if (q.length < QUERY_MIN || q.length > QUERY_MAX) throw new LegarecError('Recherche invalide : saisissez de 2 à 100 caractères.');
        const result = await client().get(`/assistant/search?q=${encodeURIComponent(q)}`, assistantSearch);
        return { text: renderSearch(q, result), data: result };
      }),
  );

  server.registerTool(
    'legarec_dossier',
    {
      title: 'Dossier Legarec',
      description: `Opens one collection case: debtor, creditor, status, officer, key figures, invoices with days late and amount left, and the last steps. Takes the key of a DEBTOR or INVOICE hit of legarec_rechercher (or of a debtor listed by legarec_creancier). Contains no access code, IBAN, phone number, e-mail address nor note. ${RIGHTS}`,
      inputSchema: { key: z.string().describe('Key of a DEBTOR or INVOICE hit, as given by legarec_rechercher.') },
      outputSchema: assistantCase,
      annotations: { title: 'Dossier Legarec', ...READ_ONLY },
    },
    ({ key }) =>
      run('legarec_dossier', async () => {
        const found = await client().get(`/assistant/cases/${checkKey(key)}`, assistantCase);
        return { text: renderCase(found), data: found };
      }),
  );

  server.registerTool(
    'legarec_creancier',
    {
      title: 'Créancier Legarec',
      description: `Opens one creditor (client of the firm): key figures, terms of its mandate and its largest debtors, each with the key legarec_dossier takes. Takes the key of a CREDITOR hit of legarec_rechercher. ${RIGHTS}`,
      inputSchema: { key: z.string().describe('Key of a CREDITOR hit, as given by legarec_rechercher.') },
      outputSchema: assistantCreditor,
      annotations: { title: 'Créancier Legarec', ...READ_ONLY },
    },
    ({ key }) =>
      run('legarec_creancier', async () => {
        const found = await client().get(`/assistant/creditors/${checkKey(key)}`, assistantCreditor);
        return { text: renderCreditor(found), data: found };
      }),
  );

  server.registerTool(
    'legarec_tableau_de_bord',
    {
      title: 'Tableau de bord Legarec',
      description: `Gives the figures of the person's Tableau de bord: key figures, priorities and largest debtors, over the scope their role allows. Use it for an overview or "how are we doing" questions. ${RIGHTS}`,
      outputSchema: assistantDashboard,
      annotations: { title: 'Tableau de bord Legarec', ...READ_ONLY },
    },
    () =>
      run('legarec_tableau_de_bord', async () => {
        const board = await client().get('/assistant/dashboard', assistantDashboard);
        return { text: renderDashboard(board), data: board };
      }),
  );

  return server;
};
