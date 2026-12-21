import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegarecClient, MESSAGES, type Fetch } from '../src/client';
import { ConfigError, parseApiUrl, readConfig } from '../src/config';
import { createServer, type ClientFactory } from '../src/tools';
import { CASE, CREDITOR, DASHBOARD, FAKE_TOKEN, WHOAMI, fakeFetch, json } from './fixtures';

const TOOLS = ['legarec_qui_suis_je', 'legarec_rechercher', 'legarec_dossier', 'legarec_creancier', 'legarec_tableau_de_bord'];
let stderr: string[];

beforeEach(() => {
  stderr = [];
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
    stderr.push(String(chunk));
    return true;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

const connect = async (factory: ClientFactory) => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(factory).connect(serverSide);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { client, call };
};

const withFetch = (impl: Fetch) => () => new LegarecClient({ apiUrl: parseApiUrl('https://api.legarec.fr'), token: FAKE_TOKEN }, impl);
const text = (result: CallToolResult) => result.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');

const api = () =>
  fakeFetch({
    '/assistant/whoami': () => json(WHOAMI),
    '/assistant/search?q=dupont': () => json({ hits: [{ kind: 'DEBTOR', key: 'c/1 2', title: 'Boulangerie Dupont', detail: 'D-2026-0042' }] }),
    '/assistant/cases/c%2F1%202': () => json(CASE),
    '/assistant/creditors/k_9': () => json(CREDITOR),
    '/assistant/dashboard': () => json(DASHBOARD),
  });

describe('MCP tools', () => {
  it('lists five read-only tools with French titles', async () => {
    const { client } = await connect(withFetch(api().impl));
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(TOOLS);
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false, destructiveHint: false });
      expect(tool.title).toMatch(/Legarec|Qui suis-je/u);
      expect(tool.description).toContain('rights of the person');
      expect(tool.outputSchema).toBeDefined();
    }
    expect(client.getServerVersion()?.name).toBe('legarec');
  });

  it('answers each tool with markdown and the checked object', async () => {
    const { impl, calls } = api();
    const { call } = await connect(withFetch(impl));

    const me = await call('legarec_qui_suis_je');
    expect(me.isError).toBeFalsy();
    expect(me.structuredContent).toEqual(WHOAMI);
    expect(text(me)).toContain('- Rôle : Gestionnaire de créances');

    const search = await call('legarec_rechercher', { query: '  dupont ' });
    expect(text(search)).toContain('(clé : `c/1 2`)');

    // The key goes into the path encoded, whatever it holds.
    const found = await call('legarec_dossier', { key: 'c/1 2' });
    expect(found.structuredContent).toEqual(CASE);
    expect(text(found)).toContain(CASE.url);

    const creditor = await call('legarec_creancier', { key: 'k_9' });
    expect(creditor.structuredContent).toEqual(CREDITOR);

    const board = await call('legarec_tableau_de_bord');
    expect(board.structuredContent).toEqual(DASHBOARD);

    expect(calls.map((c) => new URL(c.url).pathname + new URL(c.url).search)).toEqual([
      '/assistant/whoami',
      '/assistant/search?q=dupont',
      '/assistant/cases/c%2F1%202',
      '/assistant/creditors/k_9',
      '/assistant/dashboard',
    ]);
    expect(calls.every((c) => c.init.method === 'GET')).toBe(true);
  });

  it('checks the length of a search before asking the API', async () => {
    const { impl, calls } = api();
    const { call } = await connect(withFetch(impl));
    for (const query of ['a', ' b ', 'x'.repeat(101)]) {
      const result = await call('legarec_rechercher', { query });
      expect(result.isError).toBe(true);
      expect(text(result)).toBe('Recherche invalide : saisissez de 2 à 100 caractères.');
    }
    const empty = await call('legarec_dossier', { key: '  ' });
    expect(text(empty)).toMatch(/^Clé invalide/u);
    expect(calls).toHaveLength(0);
  });

  it.each([
    [401, MESSAGES[401]],
    [403, 'Vous n’avez pas accès à cet élément.'],
    [404, 'Introuvable, ou hors de vos dossiers.'],
    [429, 'Trop de demandes : réessayez dans une minute.'],
    [503, MESSAGES[503]],
  ])('fails cleanly on a %i, in French, without structured data', async (status, message) => {
    const { call } = await connect(withFetch(fakeFetch({ '/assistant/cases/c_1': () => json({ debtor: 'Boulangerie Dupont' }, status) }).impl));
    const result = await call('legarec_dossier', { key: 'c_1' });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe(message);
    expect(result.structuredContent).toBeUndefined();
  });

  it('never hands raw data over when the answer breaks the contract', async () => {
    const { call } = await connect(withFetch(fakeFetch({ '/assistant/creditors/k_9': () => json({ ...CREDITOR, debtors: null }) }).impl));
    const result = await call('legarec_creancier', { key: 'k_9' });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe(MESSAGES.unexpected);
    expect(JSON.stringify(result)).not.toContain('Fournil');
  });

  it('reports a wrong configuration from every tool, in French', async () => {
    const factory = () => readConfig({ env: { LEGAREC_API_URL: 'http://api.legarec.fr', LEGAREC_TOKEN: FAKE_TOKEN } }) as never;
    const { call } = await connect(factory);
    const result = await call('legarec_qui_suis_je');
    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/https est obligatoire/u);
    expect(() => factory()).toThrow(ConfigError);
  });

  it('never shows the token, in results nor in stderr', async () => {
    const leaky = fakeFetch({
      '/assistant/whoami': () => json({ message: `Bearer ${FAKE_TOKEN} refusé` }, 401),
      '/assistant/dashboard': () => json(DASHBOARD),
    });
    const { call } = await connect(withFetch(leaky.impl));
    const results = [await call('legarec_qui_suis_je'), await call('legarec_tableau_de_bord'), await call('legarec_dossier', { key: 'absent' })];
    const network = await connect(withFetch(() => Promise.reject(new Error(`connect failed with ${FAKE_TOKEN}`))));
    results.push(await network.call('legarec_qui_suis_je'));
    for (const result of results) expect(JSON.stringify(result)).not.toContain(FAKE_TOKEN.slice(4));
    expect(stderr.join('')).not.toContain(FAKE_TOKEN.slice(4));
    expect(stderr.join('')).not.toContain('Bearer');
  });
});
