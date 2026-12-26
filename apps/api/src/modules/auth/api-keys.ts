import { API_KEY_RATE } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { newToken } from '../../platform/crypto/keyring';
import type { Actor } from '../../platform/database/actor';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import { Accounts } from './accounts';
import { AuthKeys } from './keys';

/** `lga_` then 256 bits: recognisable in a leak, and never mistaken for a session nor for a service account. */
const BEARER = /^Bearer (lga_[\w-]{43})$/u;
/** Requests of one key. */
export const OPEN_REQUESTS: RateLimit = { name: 'open', max: API_KEY_RATE, seconds: 60, sliding: true };
/** Every request of `/open` of one network, a wrong key included: counted before anything is read. */
export const OPEN_NETWORK: RateLimit = { name: 'open-network', max: 600, seconds: 60, sliding: true };
/** Keys refused, by network: nobody tries a key for long. */
export const OPEN_FAILURES: RateLimit = { name: 'open-failures', max: 20, seconds: 600 };

interface Row {
  key_id: string;
  user_id: string;
  role: 'DIRECTOR' | 'DEVELOPER';
}

/** API keys (26/12/2026): drawn here, shown once, only their keyed digest kept. A key reads as whoever made it. */
@Injectable()
export class ApiKeys {
  constructor(
    @Inject(Accounts) private readonly accounts: Accounts,
    @Inject(AuthKeys) private readonly keys: AuthKeys,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  draw(): { key: string; digest: Buffer } {
    const key = `lga_${newToken()}`;
    return { key, digest: this.keys.apiKeyHash(key) };
  }

  /** Counted before it is checked; without Valkey, refused. */
  async resolve(authorization: unknown): Promise<Actor | null> {
    await this.limits.take(OPEN_NETWORK);
    const key = typeof authorization === 'string' ? BEARER.exec(authorization)?.[1] : undefined;
    const [row] = key ? await this.accounts.nobody((tx) => tx.$queryRaw<Row[]>`SELECT * FROM app.resume_api_key(${this.keys.apiKeyHashes(key)}::text[])`) : [];
    if (!row) {
      await this.limits.take(OPEN_FAILURES);
      return null;
    }
    await this.limits.take(OPEN_REQUESTS, row.key_id);
    return { kind: 'staff', userId: row.user_id, role: row.role, delegations: [], apiKey: row.key_id };
  }
}
