import { invoke } from '@tauri-apps/api/core';
import type { Head } from './wire';

/** What was last known of the API: said in the status bar. */
export interface Link {
  online: boolean;
  /** Of the last answer; null before the first one. */
  at: number | null;
}
let link: Link = { online: true, at: null };
const watchers = new Set<() => void>();
export const linkNow = (): Link => link;
export function onLink(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}
function noteLink(online: boolean): void {
  link = { online, at: online ? Date.now() : link.at };
  for (const tell of watchers) tell();
}

const bytesOf = async (body: BodyInit | null | undefined): Promise<Uint8Array> =>
  body === null || body === undefined ? new Uint8Array() : new Uint8Array(await new Response(body).arrayBuffer());

/** Statuses whose answer has no body: `Response` refuses one. */
const EMPTY = new Set([204, 205, 304]);

/** The answer of the native side: the length of its head on four bytes, its head in JSON, then the body as it came. */
export function readAnswer(answer: ArrayBuffer | number[]): Response {
  const bytes = answer instanceof ArrayBuffer ? new Uint8Array(answer) : Uint8Array.from(answer);
  const size = new DataView(bytes.buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size))) as Head;
  return new Response(EMPTY.has(head.status) ? null : bytes.slice(4 + size), { status: head.status, headers: head.headers });
}

/** What the first screen will ask, asked while it is still being read (26/12/2026). */
const early = new Map<string, Promise<Response>>();
/** Past it, what was asked early is no longer news. */
const FRESH = 10_000;
export function askEarly(paths: readonly string[]): void {
  for (const path of paths) {
    const answer = request(path, {});
    // Nobody may ever take it: its failure is said to whoever does.
    answer.catch(() => undefined);
    early.set(path, answer);
  }
  setTimeout(() => early.clear(), FRESH);
}

/**
 * No session is kept on this computer: the first question, « who is there? », has its answer here, and the sign-in page
 * is drawn at once, however slow the network (26/12/2026). Given once: every later question goes to the API.
 */
export function nobodyIsThere(): void {
  early.set('/auth/session', Promise.resolve(Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 })));
}

/** `fetch` for the screens (packages/platform): what was asked early is given once, to the first who reads it. */
export async function send(path: string, init: RequestInit): Promise<Response> {
  const asked = (init.method ?? 'GET') === 'GET' ? early.get(path) : undefined;
  if (!asked) {
    // A change, a sign-in among them: what was read before it is out of date.
    if ((init.method ?? 'GET') !== 'GET') early.clear();
    return request(path, init);
  }
  early.delete(path);
  return asked;
}

/** The readings of this window that may still be given up, each under its number. */
let readings = 0;

/**
 * The request itself leaves from the native side, which adds the session. No cookie nor token is ever readable here.
 * A reading that nobody waits for any more (a page left, a search typed further) is given up on the native side too
 * (28/12/2026): nothing more is downloaded. A change always goes to its end.
 */
async function request(path: string, init: RequestInit): Promise<Response> {
  const { signal } = init;
  const method = init.method ?? 'GET';
  const body = await bytesOf(init.body);
  // After the wait above: an abort during it would be heard by nobody.
  signal?.throwIfAborted();
  const headers = new Headers(init.headers);
  // A header holds only ASCII: written as a browser writes an address.
  const { pathname, search } = new URL(path, 'https://legarec.invalid');
  const number = signal && method === 'GET' ? ++readings : null;
  const asked = invoke<ArrayBuffer | number[]>('request', body, {
    headers: {
      'x-method': method,
      'x-path': pathname + search,
      ...(headers.has('content-type') && { 'x-kind': headers.get('content-type')! }),
      ...(headers.has('idempotency-key') && { 'x-key': headers.get('idempotency-key')! }),
      ...(headers.has('x-background') && { 'x-quiet': '1' }),
      ...(number !== null && { 'x-id': String(number) }),
    },
  });
  let leave = () => undefined as void;
  const left = new Promise<never>((_, reject) => {
    leave = () => {
      if (number !== null) void invoke('leave', { number }).catch(() => undefined);
      reject(signal?.reason as Error);
    };
    signal?.addEventListener('abort', leave, { once: true });
  });
  try {
    const response = readAnswer(await Promise.race([asked, left]));
    noteLink(true);
    return response;
  } catch (error) {
    if (signal?.aborted) throw error;
    noteLink(false);
    // What `fetch` throws without a network: the screens already know what to say.
    throw new TypeError('Failed to fetch', { cause: error });
  } finally {
    // A signal may live longer than its request: it keeps nothing of it.
    signal?.removeEventListener('abort', leave);
  }
}
