import type { Request, RequestHandler } from 'express';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import type { CentsSeparator } from '@legarec/contracts';
import type { Actor } from '../database/actor';
import { CookieJar } from './cookies';

/** Facts about the request kept with the audit log. Never a path, a query string or a body. */
export interface RequestFacts {
  requestId?: string;
  ip?: string;
}
interface RequestScope extends RequestFacts {
  cookies: CookieJar;
  agent: string;
  /** Asked by the screen itself, not by the person in front of it. */
  background: boolean;
  /** Announced type of that body. */
  contentType: string;
  /** What a provider writes beside the body of an event it signs. */
  signed: { id: string | undefined; timestamp: string | undefined; signature: string | undefined };
  actor?: Actor;
  /** « Séparateur des centimes » of the firm, read by the access guard (14/12/2026). */
  cents?: CentsSeparator;
}

const storage = new AsyncLocalStorage<RequestScope>();
const scope = (): RequestScope => {
  const current = storage.getStore();
  if (!current) throw new Error('No request');
  return current;
};

/** Facts of the request under way, wherever the code is; empty outside of one (worker, command). */
export const requestFacts = (): RequestFacts => {
  const { requestId, ip } = storage.getStore() ?? {};
  return { ...(requestId ? { requestId } : {}), ...(ip ? { ip } : {}) };
};
export const cookies = (): CookieJar => scope().cookies;
export const userAgent = (): string => scope().agent;
export const isBackground = (): boolean => scope().background;
export const uploadedType = (): string => scope().contentType;
/** Identifier, date and signature of a signed event (Svix): to be checked against the body, never trusted. */
export const signedDelivery = () => scope().signed;

/** Who was allowed in by the access guard. */
export function currentActor(): Actor {
  const { actor } = scope();
  if (!actor) throw new Error('No actor');
  return actor;
}
export function setCurrentActor(actor: Actor): void {
  const current = storage.getStore();
  if (current) current.actor = actor;
}

/** The separator of the amounts for the rest of the request, as the access guard has read it. */
export function setRequestCents(separator: CentsSeparator): void {
  const current = storage.getStore();
  if (current) current.cents = separator;
}
export const requestCents = (): CentsSeparator | undefined => storage.getStore()?.cents;

const one = (header: string | string[] | undefined) => (typeof header === 'string' ? header : undefined);
const addressOf = ({ ip }: Request) => (ip && isIP(ip) && !ip.includes('%') ? { ip } : {});

/** Number of the request, for the log, the audit and the answer. Never taken from the caller. */
export const openRequest: RequestHandler = (request, response, next) => {
  const requestId = randomUUID();
  response.setHeader('X-Request-Id', requestId);
  Object.assign(request, { requestId });
  const { headers } = request;
  storage.run(
    {
      requestId,
      // The proxy writes the address; anything else is left out rather than trusted (a zone, `%eth0`, is not an address).
      ...addressOf(request),
      cookies: new CookieJar(headers.cookie, response),
      agent: headers['user-agent'] ?? '',
      background: headers['x-background'] === '1',
      contentType: headers['content-type'] ?? '',
      signed: { id: one(headers['svix-id']), timestamp: one(headers['svix-timestamp']), signature: one(headers['svix-signature']) },
    },
    next,
  );
};
