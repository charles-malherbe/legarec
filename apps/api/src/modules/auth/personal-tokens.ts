import type { Delegation, Role } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { newToken } from '../../platform/crypto/keyring';
import type { Actor } from '../../platform/database/actor';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import { Accounts } from './accounts';
import { AuthKeys } from './keys';

/** `lgp_` then 256 bits: recognisable in a leak, and never mistaken for a session nor a service account. */
export const PERSONAL_TOKEN = /^lgp_[\w-]{43}$/u;
const BEARER = /^Bearer (lgp_[\w-]{43})$/u;
/** Every request of `/assistant`, by network: Claude reads a few things at a time. */
export const ASSISTANT_REQUESTS: RateLimit = { name: 'assistant', max: 120, seconds: 60, sliding: true };
/** Tokens refused, by network: nobody tries a token for long. */
export const ASSISTANT_FAILURES: RateLimit = { name: 'assistant-failures', max: 20, seconds: 600 };

interface Row {
  user_id: string;
  role: Exclude<Role, 'CREDITOR'>;
  delegations: Delegation[];
}

/**
 * Personal tokens of Claude (21/12/2026): drawn here, shown once, only their keyed digest kept. The member they belong to,
 * with their role and delegations as they are now; nobody while « Accès de Claude (MCP) » is off.
 */
@Injectable()
export class PersonalTokens {
  constructor(
    @Inject(Accounts) private readonly accounts: Accounts,
    @Inject(AuthKeys) private readonly keys: AuthKeys,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  draw(): { token: string; digest: Buffer } {
    const token = `lgp_${newToken()}`;
    return { token, digest: this.keys.personalHash(token) };
  }

  /** Counted before it is checked; without Valkey, refused. */
  async resolve(authorization: unknown): Promise<Actor | null> {
    await this.limits.take(ASSISTANT_REQUESTS);
    const token = typeof authorization === 'string' ? BEARER.exec(authorization)?.[1] : undefined;
    const [row] = token
      ? await this.accounts.nobody((tx) => tx.$queryRaw<Row[]>`SELECT * FROM app.resume_personal_token(${this.keys.personalHashes(token)}::text[])`)
      : [];
    if (!row) {
      await this.limits.take(ASSISTANT_FAILURES);
      return null;
    }
    return { kind: 'staff', userId: row.user_id, role: row.role, delegations: row.delegations, via: 'assistant' };
  }
}
