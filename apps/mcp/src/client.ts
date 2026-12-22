import type { z } from 'zod';
import type { Config } from './config';
import { logger } from './log';

export const TIMEOUT_MS = 15_000;
/** An answer of `/assistant` is a page of text: anything bigger is not one. */
const MAX_BYTES = 2_000_000;

/** A message for the person, in French, safe to hand to Claude: no token, no URL, no raw answer. */
export class LegarecError extends Error {
  override readonly name = 'LegarecError';
}

export const MESSAGES = {
  401: 'Jeton refusé : il est peut-être expiré ou révoqué, ou l’accès de Claude est coupé dans Paramètres techniques › Intégrations et API. Créez un jeton dans Mon compte › Sécurité et connexion › Claude (MCP).',
  403: 'Vous n’avez pas accès à cet élément.',
  404: 'Introuvable, ou hors de vos dossiers.',
  429: 'Trop de demandes : réessayez dans une minute.',
  503: 'Legarec est en maintenance : réessayez dans quelques minutes.',
  400: 'Demande refusée par Legarec : vérifiez ce qui a été demandé.',
  server: 'Legarec a rencontré une erreur : réessayez plus tard.',
  unexpected: 'Réponse inattendue de Legarec : mettez à jour l’extension Legarec, ou prévenez le Développeur du cabinet.',
  timeout: 'Legarec n’a pas répondu en 15 secondes : réessayez dans un instant.',
  network: 'Legarec est injoignable : vérifiez votre connexion à Internet et l’adresse de l’API (LEGAREC_API_URL).',
} as const;

const messageFor = (status: number) => {
  if (status === 401 || status === 403 || status === 404 || status === 429 || status === 503 || status === 400) return MESSAGES[status];
  if (status >= 500) return MESSAGES.server;
  return MESSAGES.unexpected;
};

export type Fetch = typeof fetch;

/** Reads `/assistant` with the person's token: GET only, JSON only, every answer checked against its schema. */
export class LegarecClient {
  constructor(
    private readonly config: Config,
    private readonly fetchImpl: Fetch = fetch,
    private readonly timeoutMs = TIMEOUT_MS,
  ) {}

  async get<S extends z.ZodType>(path: string, schema: S): Promise<z.infer<S>> {
    const base = this.config.apiUrl;
    const url = new URL(base.pathname.replace(/\/$/u, '') + path, base.origin);
    const started = Date.now();
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${this.config.token}`, Accept: 'application/json' },
        // A redirect would carry the token elsewhere: refused.
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      logger.warn(timedOut ? 'api timeout' : 'api unreachable', { ms: Date.now() - started });
      throw new LegarecError(timedOut ? MESSAGES.timeout : MESSAGES.network);
    }
    logger.info('api answered', { status: response.status, ms: Date.now() - started });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new LegarecError(messageFor(response.status));
    }
    let body: unknown;
    try {
      const text = await response.text();
      if (text.length > MAX_BYTES) throw new Error('too large');
      body = JSON.parse(text);
    } catch {
      logger.warn('api answer unreadable', { status: response.status });
      throw new LegarecError(MESSAGES.unexpected);
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      logger.warn('api answer off contract', { status: response.status });
      throw new LegarecError(MESSAGES.unexpected);
    }
    return parsed.data;
  }
}
