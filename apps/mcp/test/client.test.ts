import { assistantCase, assistantWhoami } from '@legarec/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegarecClient, LegarecError, MESSAGES, type Fetch } from '../src/client';
import { parseApiUrl } from '../src/config';
import { CASE, FAKE_TOKEN, WHOAMI, fakeFetch, json } from './fixtures';

const config = { apiUrl: parseApiUrl('https://api.legarec.fr'), token: FAKE_TOKEN };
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

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a failure');
};

describe('LegarecClient', () => {
  it('sends a GET with the token as Bearer, refuses redirects, and returns the checked answer', async () => {
    const { impl, calls } = fakeFetch({ '/assistant/whoami': () => json(WHOAMI) });
    await expect(new LegarecClient(config, impl).get('/assistant/whoami', assistantWhoami)).resolves.toEqual(WHOAMI);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.legarec.fr/assistant/whoami');
    expect(calls[0]!.init.method).toBe('GET');
    expect(calls[0]!.init.redirect).toBe('error');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FAKE_TOKEN}`);
  });

  it('keeps the path of an API mounted under a prefix', async () => {
    const { impl, calls } = fakeFetch({ '/api/assistant/whoami': () => json(WHOAMI) });
    await new LegarecClient({ ...config, apiUrl: parseApiUrl('http://localhost:3000/api/') }, impl).get('/assistant/whoami', assistantWhoami);
    expect(calls[0]!.url).toBe('http://localhost:3000/api/assistant/whoami');
  });

  it.each([
    [401, MESSAGES[401]],
    [403, 'Vous n’avez pas accès à cet élément.'],
    [404, 'Introuvable, ou hors de vos dossiers.'],
    [429, 'Trop de demandes : réessayez dans une minute.'],
    [503, MESSAGES[503]],
    [500, MESSAGES.server],
    [418, MESSAGES.unexpected],
  ])('turns a %i into a French message', async (status, message) => {
    const { impl } = fakeFetch({ '/assistant/whoami': () => json({ message: `détail interne ${FAKE_TOKEN}` }, status) });
    const error = await failure(new LegarecClient(config, impl).get('/assistant/whoami', assistantWhoami));
    expect(error).toBeInstanceOf(LegarecError);
    expect(error.message).toBe(message);
  });

  it('names the switch of the firm and Mon compte on a 401', () => {
    expect(MESSAGES[401]).toContain('Paramètres techniques › Intégrations et API');
    expect(MESSAGES[401]).toContain('Mon compte › Sécurité et connexion › Claude (MCP)');
  });

  it('never hands over an answer that breaks the contract', async () => {
    const { impl } = fakeFetch({ '/assistant/cases/c_1': () => json({ ...CASE, invoices: 'all of them', iban: 'FR76…' }) });
    const error = await failure(new LegarecClient(config, impl).get('/assistant/cases/c_1', assistantCase));
    expect(error.message).toBe(MESSAGES.unexpected);
    expect(error.message).not.toContain('FR76');
  });

  it('refuses an answer that is not JSON', async () => {
    const { impl } = fakeFetch({ '/assistant/whoami': () => new Response('<html>proxy</html>', { status: 200 }) });
    expect((await failure(new LegarecClient(config, impl).get('/assistant/whoami', assistantWhoami))).message).toBe(MESSAGES.unexpected);
  });

  it('says when the API cannot be reached', async () => {
    const impl: Fetch = () => Promise.reject(new TypeError('fetch failed: connect ECONNREFUSED'));
    expect((await failure(new LegarecClient(config, impl).get('/assistant/whoami', assistantWhoami))).message).toBe(MESSAGES.network);
  });

  it('gives up after the timeout', async () => {
    const impl: Fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    const error = await failure(new LegarecClient(config, impl, 20).get('/assistant/whoami', assistantWhoami));
    expect(error.message).toBe(MESSAGES.timeout);
  });

  it('writes no token, no path and no data in its log', async () => {
    const { impl } = fakeFetch({
      '/assistant/cases/c_123': () => json(CASE),
      '/assistant/whoami': () => json({}, 401),
    });
    const client = new LegarecClient(config, impl);
    await client.get('/assistant/cases/c_123', assistantCase);
    await failure(client.get('/assistant/whoami', assistantWhoami));
    const log = stderr.join('');
    expect(log).toContain('"status":200');
    expect(log).toContain('"status":401');
    for (const secret of [FAKE_TOKEN, 'c_123', 'Boulangerie', 'Bearer']) expect(log).not.toContain(secret);
  });
});
