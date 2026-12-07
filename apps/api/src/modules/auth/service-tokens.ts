import { SERVICE_SCOPES, type ServiceScope } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { newToken } from '../../platform/crypto/keyring';
import type { Actor } from '../../platform/database/actor';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import { Accounts } from './accounts';
import { AuthKeys } from './keys';

/** `lgs_` then 256 bits: recognisable in a leak, and never mistaken for a session. */
export const SERVICE_TOKEN = /^lgs_[\w-]{43}$/u;
const BEARER = /^Bearer (lgs_[\w-]{43})$/u;
/** Every request of `/service`, by network: n8n alone is there, Caddy closes the path to the Internet. */
export const SERVICE_REQUESTS: RateLimit = { name: 'service', max: 300, seconds: 60, sliding: true };
/** Tokens refused, by network: nobody tries a token for long. */
export const SERVICE_FAILURES: RateLimit = { name: 'service-failures', max: 20, seconds: 600 };

interface Row {
  account_id: string;
  scopes: string[];
}

/** Tokens of the service accounts (lot X): drawn here, shown once, only their keyed digest kept. */
@Injectable()
export class ServiceTokens {
  constructor(
    @Inject(Accounts) private readonly accounts: Accounts,
    @Inject(AuthKeys) private readonly keys: AuthKeys,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  draw(): { token: string; digest: Buffer } {
    const token = `lgs_${newToken()}`;
    return { token, digest: this.keys.serviceHash(token) };
  }

  /**
   * The account of `Authorization: Bearer lgs_…`, live, with the scopes of the closed list only. Counted before it is
   * checked; without Valkey, refused.
   */
  async resolve(authorization: unknown): Promise<Actor | null> {
    await this.limits.take(SERVICE_REQUESTS);
    const token = typeof authorization === 'string' ? BEARER.exec(authorization)?.[1] : undefined;
    const [row] = token
      ? await this.accounts.nobody((tx) => tx.$queryRaw<Row[]>`SELECT * FROM app.resume_service_account(${this.keys.serviceHashes(token)}::text[])`)
      : [];
    if (!row) {
      await this.limits.take(SERVICE_FAILURES);
      return null;
    }
    const scopes = row.scopes.filter((scope): scope is ServiceScope => Object.hasOwn(SERVICE_SCOPES, scope));
    return { kind: 'service', accountId: row.account_id, scopes };
  }
}
