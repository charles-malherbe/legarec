import { z } from 'zod';
import { nativeHost } from './host';

const BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';
/** The one door to the API: the browser and its cookie, or the native side of the desktop application, which keeps it. */
const request = (path: string, init: RequestInit): Promise<Response> =>
  nativeHost()?.send(path, init) ?? fetch(BASE + path, { ...init, credentials: 'include' });

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API error ${status}`);
  }
}

const lost = new Set<() => void>();
/** Told when the API knows nobody any more: the session has ended, by itself, elsewhere or by someone else. */
export function onSessionLost(listener: () => void): () => void {
  lost.add(listener);
  return () => void lost.delete(listener);
}

const locked = new Set<() => void>();
/**
 * Told when the API answers that the session is locked (12/12/2026): by « Verrouiller », after thirty minutes, or from
 * another tab. The screen then shows the lock screen, and keeps nothing of the page.
 */
export function onSessionLocked(listener: () => void): () => void {
  locked.add(listener);
  return () => void locked.delete(listener);
}
const isLocked = (status: number, body: unknown) => status === 423 && (body as { session?: unknown } | undefined)?.session === 'LOCKED';

/** Asks whoever is there for a proof of identity; false when they give none. */
type ProofAsker = (method: string, path: string) => Promise<boolean>;
let prover: ProofAsker | null = null;
/** What the API asks before what matters most. One screen at a time. */
export function onProofRequired(asker: ProofAsker): () => void {
  prover = asker;
  return () => {
    if (prover === asker) prover = null;
  };
}
const needsProof = ({ status, body }: ApiError) => status === 403 && (body as { code?: unknown } | undefined)?.code === 'PROOF_REQUIRED';

/**
 * Mode maintenance (12/12/2026): the API answers 503 `MAINTENANCE` to everyone but the Directors and the Developers. Kept
 * here for the whole page, which shows its maintenance page while it lasts; an answer that goes through ends it.
 */
let closed = false;
const closings = new Set<() => void>();
export function onMaintenance(listener: () => void): () => void {
  closings.add(listener);
  return () => void closings.delete(listener);
}
export const underMaintenance = (): boolean => closed;
/** « Retour prévu » (13/12/2026), an instant in ISO 8601 sent with the 503, or null: the page counts down to it. */
let endsAt: string | null = null;
export const maintenanceEndsAt = (): string | null => endsAt;
/** When a scheduled maintenance started, and « Message affiché » (17/12/2026), sent with the 503; null otherwise. */
let startsAt: string | null = null;
let message: string | null = null;
export const maintenanceStartsAt = (): string | null => startsAt;
export const maintenanceMessage = (): string | null => message;
/**
 * A scheduled maintenance announced by the API during « Prévenir les utilisateurs » (17/12/2026), with each answer of a
 * route; null when none is. The same object while it does not change, as `useSyncExternalStore` wants.
 */
export interface PlannedMaintenance {
  startsAt: string;
  endsAt: string | null;
}
let planned: PlannedMaintenance | null = null;
export const plannedMaintenance = (): PlannedMaintenance | null => planned;
function tellAll(): void {
  for (const tell of closings) tell();
}
function setClosed(value: boolean): void {
  if (closed === value) return;
  closed = value;
  tellAll();
}
const instant = (value: unknown) => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null);
/** Read on the answers of a route only (they carry the separator of the firm): an answer refused before says nothing of it. */
function notePlannedMaintenance(response: Response): void {
  if (!response.headers.get('x-cents-separator')) return;
  const start = instant(response.headers.get('x-maintenance-starts'));
  const end = instant(response.headers.get('x-maintenance-ends'));
  if (start === (planned?.startsAt ?? null) && end === (planned?.endsAt ?? null)) return;
  planned = start ? { startsAt: start, endsAt: end } : null;
  tellAll();
}
const isMaintenance = (status: number, body: unknown) => status === 503 && (body as { code?: unknown } | undefined)?.code === 'MAINTENANCE';

/**
 * « Séparateur des centimes » of the firm (14/12/2026), sent by the API with each answer of a route. Each portal hands it
 * to `setCentsSeparator` once, at its start: every amount written afterwards by `formatCents` on the page follows it.
 * Without it (the simulations), nothing is told and the point of the decision of 13/12/2026 stays.
 */
type CentsSeparator = 'point' | 'comma';
const separatorListeners = new Set<(separator: CentsSeparator) => void>();
export function onCentsSeparator(listener: (separator: CentsSeparator) => void): () => void {
  separatorListeners.add(listener);
  return () => void separatorListeners.delete(listener);
}
function noteCentsSeparator(response: Response): void {
  const sent = response.headers.get('x-cents-separator');
  if (sent === 'point' || sent === 'comma') for (const tell of separatorListeners) tell(sent);
}

async function read<T extends z.ZodType>(schema: T, response: Response, path: string): Promise<z.infer<T>> {
  noteCentsSeparator(response);
  notePlannedMaintenance(response);
  const body: unknown = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  const maintenance = isMaintenance(response.status, body);
  if (maintenance) {
    const sent = body as { endsAt?: unknown; startsAt?: unknown; message?: unknown };
    endsAt = instant(sent.endsAt);
    startsAt = instant(sent.startsAt);
    message = typeof sent.message === 'string' && sent.message.trim() ? sent.message.trim().slice(0, 300) : null;
  }
  setClosed(maintenance);
  if (response.ok) return schema.parse(body);
  // The sign-in itself answers for the proof that it was given.
  if (response.status === 401 && !path.startsWith('/auth/')) for (const tell of lost) tell();
  if (isLocked(response.status, body)) for (const tell of locked) tell();
  throw new ApiError(response.status, body);
}

/**
 * Keys of the changes whose outcome is unknown. Clicked twice, or cut by the network then tried again, a change
 * keeps its key: the API acts once and gives the same answer. Memory only, for an hour or until the session is closed,
 * and under a print of the change: what was typed is not kept.
 */
const unknownOutcome = new Map<string, { key: string; until: number }>();
const MAX_UNKNOWN = 50;
const KEPT_MS = 60 * 60 * 1000;

const [SEED = 0] = crypto.getRandomValues(new Uint32Array(1));
/**
 * 64 bits, drawn differently by each page: enough to recognise a change among fifty (the API compares the whole body).
 * Computed at once, unlike a digest of the browser: the changes leave in the order they were made, whatever their size.
 */
function printOf(change: string): string {
  let a = 0xdeadbeef ^ SEED;
  let b = 0x41c6ce57 ^ SEED;
  for (let i = 0; i < change.length; i += 1) {
    const code = change.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${a >>> 0}-${b >>> 0}`;
}

function keyOf(print: string): string {
  const known = unknownOutcome.get(print);
  const kept = known && known.until > Date.now() ? known : { key: crypto.randomUUID(), until: Date.now() + KEPT_MS };
  unknownOutcome.delete(print);
  unknownOutcome.set(print, kept);
  const oldest = unknownOutcome.keys().next().value;
  if (unknownOutcome.size > MAX_UNKNOWN && oldest !== undefined) unknownOutcome.delete(oldest);
  return kept.key;
}

export interface ApiInit {
  method?: string;
  body?: unknown;
  /** Asked by the screen itself, at regular intervals: it does not keep the session open. */
  background?: boolean;
}

/** Session travels in an httpOnly cookie: no token is ever readable here. */
export async function api<T extends z.ZodType>(schema: T, path: string, init: ApiInit = {}): Promise<z.infer<T>> {
  const method = init.method ?? 'GET';
  const body = init.body === undefined ? undefined : JSON.stringify(init.body);
  const send = async (): Promise<z.infer<T>> => {
    if (path.endsWith('/logout')) unknownOutcome.clear();
    const print = method === 'GET' ? null : printOf(`${method} ${path} ${body ?? ''}`);
    const response = await request(path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(print === null ? {} : { 'idempotency-key': keyOf(print) }),
        ...(init.background ? { 'x-background': '1' } : {}),
      },
      body,
    });
    // After a failure of the API or of the proxy, nobody knows whether the change was made: the key is kept.
    if (print !== null && response.status < 500) unknownOutcome.delete(print);
    return read(schema, response, path);
  };
  try {
    return await send();
  } catch (error) {
    // Refused before anything was done: asked once, then sent again as it was.
    if (!(error instanceof ApiError) || !needsProof(error) || !prover || !(await prover(method, path))) throw error;
    return send();
  }
}

/**
 * A file given by the API (a document once ClamAV found it clean, an export), under the neutral name it gives. With a body,
 * asked by POST: what was typed in a search stays out of the URL. `signal` stops a file no longer wanted (a preview left).
 */
export async function download(path: string, body?: unknown, { signal }: { signal?: AbortSignal } = {}): Promise<{ blob: Blob; name: string }> {
  const response = await request(
    path,
    body === undefined ? { signal } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal },
  );
  if (!response.ok) await read(z.unknown(), response, path);
  const name = /filename="([^"]+)"/u.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? 'document';
  return { blob: await response.blob(), name };
}

/** Sends a file as is: the API checks and analyses it. Its name never goes into the URL nor a header. */
export async function upload<T extends z.ZodType>(schema: T, path: string, file: File): Promise<z.infer<T>> {
  const response = await request(path, {
    method: 'POST',
    // A key for each sending: the screen never sends again a file already received (DocumentsPage).
    headers: { 'content-type': file.type || 'application/octet-stream', 'idempotency-key': crypto.randomUUID() },
    body: await file.arrayBuffer(),
  });
  return read(schema, response, path);
}
