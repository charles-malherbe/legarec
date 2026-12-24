import type { z } from 'zod';

/** The API answered, and refused. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API error ${status}`);
  }
  get code(): string | undefined {
    const { code } = (this.body ?? {}) as { code?: unknown };
    return typeof code === 'string' ? code : undefined;
  }
}
/** The API answered something this version does not know: the application is older than the server. */
export class OutdatedError extends Error {}
/** Nothing came back: no network, or a server out of reach. */
export class OfflineError extends Error {}

const parsed = (text: string): unknown => {
  try {
    return text ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    return null;
  }
};

const TIMEOUT_MS = 20_000;

export interface Init {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Asked by the screen itself: it does not keep the session open. */
  background?: boolean;
  signal?: AbortSignal;
}
interface Options {
  send: (path: string, init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }) => Promise<Response>;
  /** Names a change, so that the API makes it once however many times it is sent. */
  key: () => string;
  answered?: (headers: Headers) => void;
}

export function client({ send, key, answered }: Options) {
  const lost = new Set<() => void>();
  const locked = new Set<() => void>();
  const listen = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener);
    return () => void set.delete(listener);
  };

  async function api<T extends z.ZodType>(schema: T, path: string, init: Init = {}): Promise<z.infer<T>> {
    const method = init.method ?? 'GET';
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
    const cancel = () => stop.abort();
    if (init.signal?.aborted) cancel();
    init.signal?.addEventListener('abort', cancel);
    let response: Response;
    let body: unknown;
    try {
      response = await send(path, {
        method,
        headers: {
          Accept: 'application/json',
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(method === 'GET' ? {} : { 'Idempotency-Key': key() }),
          ...(init.background ? { 'X-Background': '1' } : {}),
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: stop.signal,
      });
      const text = response.status === 204 ? '' : await response.text();
      // A page instead of an answer: the proxy speaks, not the API.
      body = parsed(text);
    } catch (error) {
      // The reason alone: neither what was asked nor what was sent.
      console.warn(`No answer (${error instanceof Error ? `${error.name}: ${error.message}` : 'unknown'})`);
      throw new OfflineError('No answer', { cause: error });
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', cancel);
    }
    answered?.(response.headers);
    if (!response.ok) {
      // The sign-in itself answers for the proof that it was given.
      if (response.status === 401 && !path.startsWith('/auth/')) for (const tell of lost) tell();
      if (response.status === 423 && (body as { session?: unknown } | undefined)?.session === 'LOCKED') for (const tell of locked) tell();
      throw new ApiError(response.status, body);
    }
    const read = schema.safeParse(body);
    if (!read.success) throw new OutdatedError('Unknown answer', { cause: read.error });
    return read.data;
  }
  return { api, onSessionLost: listen(lost), onSessionLocked: listen(locked) };
}

export interface Trouble {
  title: string;
  text: string;
  retry: boolean;
}
/** What a person is told when a screen could not be read. */
export function troubleOf(error: unknown): Trouble {
  // An answer this version cannot read, or a version the API no longer serves.
  if (error instanceof OutdatedError || (error instanceof ApiError && error.status === 426))
    return { title: 'Application à mettre à jour', text: 'Le serveur Legarec a changé. Installez la dernière version de l’application.', retry: true };
  if (error instanceof OfflineError) return { title: 'Connexion impossible', text: 'Vérifiez votre connexion à Internet, puis réessayez.', retry: true };
  if (error instanceof ApiError) {
    if (error.code === 'MAINTENANCE') return { title: 'Maintenance en cours', text: 'Legarec revient dans quelques instants.', retry: true };
    if (error.status === 403)
      return { title: 'Accès refusé', text: 'Ce contenu est suivi par un autre collaborateur ou ne fait pas partie de vos droits.', retry: false };
    if (error.status === 404) return { title: 'Introuvable', text: 'Ce contenu n’existe pas ou n’existe plus.', retry: false };
    if (error.status === 429) return { title: 'Trop de demandes', text: 'Attendez une minute, puis réessayez.', retry: true };
  }
  return { title: 'Une erreur est survenue', text: 'Le serveur n’a pas pu répondre. Réessayez dans quelques instants.', retry: true };
}
