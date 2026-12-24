import { invoke } from '@tauri-apps/api/core';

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
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size))) as { status: number; headers: [string, string][] };
  return new Response(EMPTY.has(head.status) ? null : bytes.slice(4 + size), { status: head.status, headers: head.headers });
}

/**
 * `fetch` for the screens (packages/platform): the request leaves from the native side, which adds the session. No cookie
 * nor token is ever readable here.
 */
export async function send(path: string, init: RequestInit): Promise<Response> {
  const { signal } = init;
  const body = await bytesOf(init.body);
  // After the wait above: an abort during it would be heard by nobody.
  signal?.throwIfAborted();
  const headers = new Headers(init.headers);
  // A header holds only ASCII: written as a browser writes an address.
  const { pathname, search } = new URL(path, 'https://legarec.invalid');
  const asked = invoke<ArrayBuffer | number[]>('request', body, {
    headers: {
      'x-method': init.method ?? 'GET',
      'x-path': pathname + search,
      ...(headers.has('content-type') && { 'x-kind': headers.get('content-type')! }),
      ...(headers.has('idempotency-key') && { 'x-key': headers.get('idempotency-key')! }),
      ...(headers.has('x-background') && { 'x-quiet': '1' }),
    },
  });
  const left = new Promise<never>((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason as Error), { once: true });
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
  }
}
