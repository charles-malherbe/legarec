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
/** A file takes longer than a line, on the network of a phone. */
const FILE_TIMEOUT_MS = 120_000;

export interface FileToSend {
  bytes: Uint8Array;
  type: string;
}
export interface Init {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Sent as it is, instead of `body`: the API checks and analyses it. */
  file?: FileToSend;
  /** Asked by the screen itself: it does not keep the session open. */
  background?: boolean;
  signal?: AbortSignal;
}
export interface Sent {
  method: string;
  headers: Record<string, string>;
  body?: string | Uint8Array;
  signal: AbortSignal;
}
interface Options {
  send: (path: string, init: Sent) => Promise<Response>;
  /** Names a change, so that the API makes it once however many times it is sent. */
  key: () => string;
  answered?: (headers: Headers) => void;
}
/** Asks whoever holds the phone for a proof of identity; false when they give none. */
export type ProofAsker = (method: string, path: string) => Promise<boolean>;

/** 64 bits that recognise a change among fifty, so that what was typed is not kept (as packages/platform/src/http.ts). */
function printOf(change: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < change.length; i += 1) {
    const code = change.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return `${a >>> 0}-${b >>> 0}-${change.length}`;
}
const MAX_UNKNOWN = 50;
const KEPT_MS = 60 * 60 * 1000;

export function client({ send, key, answered }: Options) {
  const lost = new Set<() => void>();
  const locked = new Set<() => void>();
  const listen = (set: Set<() => void>) => (listener: () => void) => {
    set.add(listener);
    return () => void set.delete(listener);
  };
  let prover: ProofAsker | null = null;
  /**
   * The changes whose outcome is unknown. Cut by the network, then tried again, a change keeps its key: the API makes it
   * once and gives the same answer. A payment is never recorded twice.
   */
  const unknown = new Map<string, { key: string; until: number }>();
  const keyOf = (print: string) => {
    const known = unknown.get(print);
    const kept = known && known.until > Date.now() ? known : { key: key(), until: Date.now() + KEPT_MS };
    unknown.delete(print);
    unknown.set(print, kept);
    const oldest = unknown.keys().next().value;
    if (unknown.size > MAX_UNKNOWN && oldest !== undefined) unknown.delete(oldest);
    return kept.key;
  };

  /** One exchange with the API; `raw`: what it gives is a file. */
  async function exchange(path: string, init: Init, raw: boolean): Promise<{ body: unknown; bytes: Uint8Array; headers: Headers }> {
    const method = init.method ?? 'GET';
    const json = init.body === undefined ? undefined : JSON.stringify(init.body);
    if (path === '/auth/logout') unknown.clear();
    // A file is sent again by hand only: the screen never sends one already received.
    const print = method === 'GET' || init.file ? null : printOf(`${method} ${path} ${json ?? ''}`);
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), raw || init.file ? FILE_TIMEOUT_MS : TIMEOUT_MS);
    const cancel = () => stop.abort();
    if (init.signal?.aborted) cancel();
    init.signal?.addEventListener('abort', cancel);
    let response: Response;
    let body: unknown;
    let bytes = new Uint8Array();
    try {
      const content = init.file?.bytes ?? json;
      response = await send(path, {
        method,
        headers: {
          Accept: raw ? '*/*' : 'application/json',
          ...(content === undefined ? {} : { 'Content-Type': init.file?.type ?? 'application/json' }),
          ...(method === 'GET' ? {} : { 'Idempotency-Key': print === null ? key() : keyOf(print) }),
          ...(init.background ? { 'X-Background': '1' } : {}),
        },
        ...(content === undefined ? {} : { body: content }),
        signal: stop.signal,
      });
      if (raw && response.ok) bytes = new Uint8Array(await response.arrayBuffer());
      // A page instead of an answer: the proxy speaks, not the API.
      else body = parsed(response.status === 204 ? '' : await response.text());
    } catch (error) {
      // The reason alone: neither what was asked nor what was sent.
      console.warn(`No answer (${error instanceof Error ? `${error.name}: ${error.message}` : 'unknown'})`);
      throw new OfflineError('No answer', { cause: error });
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', cancel);
    }
    // After a failure of the API or of the proxy, nobody knows whether the change was made: the key is kept.
    if (print !== null && response.status < 500) unknown.delete(print);
    answered?.(response.headers);
    if (response.ok) return { body, bytes, headers: response.headers };
    // The sign-in itself answers for the proof that it was given.
    if (response.status === 401 && !path.startsWith('/auth/')) for (const tell of lost) tell();
    if (response.status === 423 && (body as { session?: unknown } | undefined)?.session === 'LOCKED') for (const tell of locked) tell();
    throw new ApiError(response.status, body);
  }
  /** Refused until who asks has proved who they are: asked once, then sent again as it was. */
  async function proved(path: string, init: Init, raw = false) {
    try {
      return await exchange(path, init, raw);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 403 || error.code !== 'PROOF_REQUIRED') throw error;
      if (!prover || !(await prover(init.method ?? 'GET', path))) throw error;
      return exchange(path, init, raw);
    }
  }

  async function api<T extends z.ZodType>(schema: T, path: string, init: Init = {}): Promise<z.infer<T>> {
    const read = schema.safeParse((await proved(path, init)).body);
    if (!read.success) throw new OutdatedError('Unknown answer', { cause: read.error });
    return read.data;
  }
  /** A file the API gives, under the neutral name it gives. With a body, the choice of what goes in it (an export). */
  async function download(path: string, body?: unknown): Promise<{ bytes: Uint8Array; name: string; type: string }> {
    const { bytes, headers } = await proved(path, body === undefined ? {} : { method: 'POST', body }, true);
    return {
      bytes,
      name: /filename="([^"]+)"/u.exec(headers.get('content-disposition') ?? '')?.[1] ?? 'document',
      type: headers.get('content-type')?.split(';')[0] ?? 'application/octet-stream',
    };
  }
  return {
    api,
    download,
    onSessionLost: listen(lost),
    onSessionLocked: listen(locked),
    /** One screen at a time. */
    onProofRequired: (asker: ProofAsker) => {
      prover = asker;
      return () => {
        if (prover === asker) prover = null;
      };
    },
  };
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
