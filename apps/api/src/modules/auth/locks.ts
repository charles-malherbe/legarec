import type { LockedSession } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { Audit } from '../../platform/audit/audit';
import { PASSWORDS, type Passwords } from '../../platform/crypto/passwords';
import type { Actor } from '../../platform/database/actor';
import type { Transaction } from '../../platform/database/database';
import { ApiError, unauthorized } from '../../platform/errors/api-error';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import { Accounts } from './accounts';
import { AuthKeys } from './keys';
import { Sessions } from './sessions';

type StaffActor = Extract<Actor, { kind: 'staff' }>;
/** By network, whatever the accounts. */
const UNLOCKS: RateLimit = { name: 'unlock', max: 30, seconds: 600 };
const initialsOf = (first: string, last: string) => `${first.slice(0, 1)}${last.slice(0, 1)}`.toUpperCase();

/**
 * Lock screen of the espace (12/12/2026). A code of four digits, hashed by Argon2id, opens again a session locked by
 * « Verrouiller » or after thirty minutes without activity. It is never a proof of identity: `provedAt` is left as it was.
 */
@Injectable()
export class Locks {
  constructor(
    @Inject(Accounts) private readonly accounts: Accounts,
    @Inject(AuthKeys) private readonly keys: AuthKeys,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(PASSWORDS) private readonly passwords: Passwords,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  /** When the code was chosen, or null without any. */
  chosenOn(tx: Transaction, userId: string): Promise<Date | null> {
    return tx.staffUnlockCode.findUnique({ where: { userId }, select: { updatedAt: true } }).then((code) => code?.updatedAt ?? null);
  }

  async hasCode(userId: string): Promise<boolean> {
    return (await this.accounts.about(userId, (tx) => this.chosenOn(tx, userId))) !== null;
  }

  /** Whom the lock screen greets: the first name and the initials, nothing else. */
  async greeting(userId: string): Promise<LockedSession> {
    const me = await this.accounts.about(userId, (tx) => tx.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } }));
    if (!me) throw unauthorized();
    return { locked: true, firstName: me.firstName, initials: initialsOf(me.firstName, me.lastName) };
  }

  /** Chosen or changed, after a proof of identity (`@RequiresProof`). */
  async choose(actor: StaffActor, code: string): Promise<void> {
    const codeHash = await this.passwords.hash(code);
    const { userId } = actor;
    await this.accounts.own(actor, async (tx) => {
      if (await tx.staffUnlockCode.findUnique({ where: { userId }, select: { userId: true } }))
        await tx.staffUnlockCode.update({ where: { userId }, data: { codeHash, updatedAt: new Date() }, select: { userId: true } });
      else await tx.staffUnlockCode.create({ data: { userId, codeHash }, select: { userId: true } });
      await this.audit.log({ action: 'UNLOCK_CODE_SET' });
    });
  }

  /** Without a code, thirty minutes without activity sign out again. */
  async remove(actor: StaffActor): Promise<void> {
    await this.accounts.own(actor, async (tx) => {
      const { count } = await tx.staffUnlockCode.deleteMany({ where: { userId: actor.userId } });
      if (count) await this.audit.log({ action: 'UNLOCK_CODE_REMOVED' });
    });
  }

  /** « Verrouiller », or thirty minutes without activity: refused without a code, which the screen then signs out. */
  async lock(actor: StaffActor): Promise<void> {
    const done = await this.accounts.own(actor, async (tx) => {
      if (!(await this.chosenOn(tx, actor.userId))) return false;
      if (actor.session && (await this.sessions.lock(tx, actor.session.id))) await this.audit.log({ action: 'SESSION_LOCKED' });
      return true;
    });
    if (!done) throw new ApiError(409, 'NO_UNLOCK_CODE');
  }

  /**
   * Counted before it is checked, with the same work and the same answer whether a code was chosen or not. The fifth wrong
   * code closes the session: a whole sign-in is then needed. Opened, the session takes another cookie.
   */
  async unlock(code: string): Promise<void> {
    await this.limits.take(UNLOCKS);
    const session = await this.sessions.current('staff');
    if (!session?.complete) throw unauthorized();
    if (!session.locked) throw new ApiError(409, 'NOT_LOCKED');
    const { userId } = session;
    this.passwords.refuseIfFull();
    const key = this.keys.attempt('unlock', userId);
    const attempt = await this.accounts.takeAttempt(key, 'UNLOCK');
    const hash = await this.accounts.about(userId, (tx) => tx.staffUnlockCode.findUnique({ where: { userId }, select: { codeHash: true } }));
    const known = (await this.passwords.verify(hash?.codeHash, code)) && attempt.allowed;
    if (known) {
      const opened = await this.accounts.as(userId, async (tx) => {
        // Changed or removed while it was being checked.
        const now = await tx.staffUnlockCode.findUnique({ where: { userId }, select: { codeHash: true } });
        if (now?.codeHash !== hash?.codeHash) return null;
        const given = await this.sessions.unlock(tx, session.id);
        if (!given) throw unauthorized();
        await this.accounts.clearAttempts(tx, key);
        await this.audit.log({ action: 'SESSION_UNLOCKED' });
        return given;
      });
      if (opened) return this.sessions.give('staff', opened);
    }
    await this.accounts.as(userId, () => this.audit.log({ action: 'UNLOCK_REFUSED' }));
    if (attempt.allowed && attempt.left > 0) throw new ApiError(422, 'INVALID_CODE', { attemptsLeft: attempt.left });
    await this.sessions.close('staff');
    throw new ApiError(423, 'LOCKED', { closed: true });
  }
}
