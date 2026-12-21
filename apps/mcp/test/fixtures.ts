import type { AssistantCase, AssistantCreditor, AssistantDashboard } from '@legarec/contracts';
import type { Fetch } from '../src/client';

/** A well-formed token, made up for the tests: it opens nothing. */
export const FAKE_TOKEN = `lgp_${'Zq9_'.repeat(10)}k-7`;

export const WHOAMI = { name: 'Camille Martin', role: 'Gestionnaire de créances', firm: 'Cabinet Exemple' };

export const CASE: AssistantCase = {
  key: 'c_123',
  debtor: 'Boulangerie Dupont',
  identifier: 'SIREN 123 456 789',
  reference: 'D-2026-0042',
  creditor: 'Fournil SAS',
  status: 'Relance en cours',
  officer: 'Camille Martin',
  facts: [
    { label: 'Total dû', value: '1 250.00 €' },
    { label: 'Ouvert le', value: '3 novembre 2026' },
  ],
  invoices: [
    { number: 'F-001', reference: 'CMD|77', due: '1 octobre 2026', daysLate: 81, left: '750.00 €', state: 'Impayée' },
    { number: 'F-002', reference: 'CMD-78', due: '1 novembre 2026', daysLate: 1, left: '500.00 €', state: 'Impayée' },
  ],
  history: [{ date: '18 décembre 2026', title: 'Relance envoyée par e-mail' }],
  url: 'https://espace.legarec.fr/dossiers/c_123',
};

export const CREDITOR: AssistantCreditor = {
  key: 'k_9',
  name: 'Fournil SAS',
  siren: '987 654 321',
  facts: [{ label: 'Dossiers ouverts', value: '12' }],
  mandate: [{ label: 'Commission', value: '10,15 %' }],
  debtors: [{ key: 'c_123', name: 'Boulangerie Dupont', invoices: 2, owed: '1 250.00 €', daysLate: 81, status: 'Relance en cours' }],
  url: 'https://espace.legarec.fr/creanciers/k_9',
};

export const DASHBOARD: AssistantDashboard = {
  scope: 'Mes dossiers',
  date: '21 décembre 2026',
  facts: [{ label: 'En recouvrement', value: '45 300.00 €' }],
  priorities: ['3 promesses de paiement échues'],
  topDebtors: [{ name: 'Boulangerie Dupont', owed: '1 250.00 €' }],
};

export type Call = { url: string; init: RequestInit };

/** A fetch that answers from a table of paths, and records what it was asked. */
export const fakeFetch = (routes: Record<string, () => Response | Promise<Response>>) => {
  const calls: Call[] = [];
  const impl: Fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    calls.push({ url: url.toString(), init });
    const route = routes[url.pathname + url.search] ?? routes[url.pathname];
    return route ? route() : new Response('{"message":"Not Found"}', { status: 404 });
  };
  return { impl, calls };
};

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
