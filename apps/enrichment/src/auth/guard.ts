import { Inject, Injectable, SetMetadata, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { BlockList, isIP } from 'node:net';
import { forbidden, tooMany, unauthorized } from '../http/errors';
import { ApiKeys, type ApiKey } from './api-keys';
import { RateLimiter } from './rate-limit';

const PUBLIC = Symbol('public');
const ADMIN = Symbol('admin');
/** No key asked: the health check of Docker. Still behind the network filter. */
export const Public = () => SetMetadata(PUBLIC, true);
/** An admin key only (removal from the opt-out list). */
export const AdminOnly = () => SetMetadata(ADMIN, true);

export const NETWORKS = Symbol('NETWORKS');

export type KeyedRequest = Request & { apiKey?: ApiKey };

/** The key of the request, set by the guard; a route without @Public() never runs without one. */
export function keyOf(request: KeyedRequest): ApiKey {
  if (!request.apiKey) throw unauthorized();
  return request.apiKey;
}

const LOOPBACK = new BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

function inList(list: BlockList, address: string): boolean {
  const plain = address.startsWith('::ffff:') && isIP(address.slice(7)) === 4 ? address.slice(7) : address;
  const family = isIP(plain);
  return family !== 0 && list.check(plain, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * Every route, in this order: the caller's network (second barrier behind the proxy), then the key (401 when absent, unknown
 * or revoked), then the admin flag (403), then the rate of the key (429).
 */
@Injectable()
export class KeyGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ApiKeys) private readonly keys: ApiKeys,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(NETWORKS) private readonly allowed: BlockList | null,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<KeyedRequest>();
    const targets = [context.getHandler(), context.getClass()];
    const open = this.reflector.getAllAndOverride<boolean>(PUBLIC, targets);
    // The health check of the container asks from inside it, whatever the networks allowed.
    if (this.allowed && !inList(this.allowed, request.ip ?? '') && !(open && inList(LOOPBACK, request.ip ?? ''))) throw forbidden();
    if (open) return true;
    // `Authorization: Bearer <key>`, or `X-API-Key: <key>` (the verification of e-mails, 19/12/2026): the same keys.
    const header = request.headers.authorization ?? '';
    const apiKey = request.headers['x-api-key'];
    const token = /^Bearer (\S+)$/u.exec(header)?.[1] ?? (typeof apiKey === 'string' && /^\S+$/u.test(apiKey) ? apiKey : undefined);
    const key = token ? this.keys.verify(token) : null;
    if (!key) throw unauthorized();
    if (this.reflector.getAllAndOverride<boolean>(ADMIN, targets) && !key.admin) throw forbidden();
    const wait = this.limiter.take(key.id, key.ratePerMinute);
    if (wait > 0) throw tooMany(wait);
    request.apiKey = key;
    return true;
  }
}
