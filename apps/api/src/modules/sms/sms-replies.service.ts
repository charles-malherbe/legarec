import { Inject, Injectable } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { Database } from '../../platform/database/database';
import { unauthorized } from '../../platform/errors/api-error';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import { LOGGER, type AppLogger } from '../../platform/logging/logger';
import { Vault } from '../vault/vault';
import { replyToken } from './sms-partner';

/** By network: an answer is one request. Counted before the token is looked at: guessing costs a request each time. */
const REPLIES: RateLimit = { name: 'hook-smspartner', max: 300, seconds: 60 };
/** What SMS Partner posts for an answer to its short number: an answer, or a STOP. Anything else is left. */
const reply = z.object({
  type: z.enum(['response', 'stop']),
  phone_number: z.string().max(20),
  text: z.string().max(1600),
  message_id: z.union([z.number().int().nonnegative(), z.string().max(40)]).optional(),
});

/** The body as JSON, or `null` when it is not. */
function readJson(body: Uint8Array): unknown {
  try {
    return JSON.parse(Buffer.from(body).toString('utf8')) as unknown;
  } catch {
    return null;
  }
}

/**
 * The answers of the debtors to the SMS of the firm (`POST /hooks/smspartner/:token`). SMS Partner signs nothing: the
 * address carries a token drawn from the key of the firm, and without a key everything is refused. The answer is then
 * written once in `sms_inbox`, and the worker files it: nothing of a case is read here.
 */
@Injectable()
export class SmsRepliesService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(RateLimits) private readonly limits: RateLimits,
    @Inject(Vault) private readonly vault: Vault,
    @Inject(LOGGER) private readonly logger: AppLogger,
  ) {}

  async receive(token: string, body: Uint8Array): Promise<void> {
    await this.limits.take(REPLIES);
    const key = await this.key();
    const expected = Buffer.from(key ? replyToken(key) : 'no key', 'utf8');
    const given = Buffer.from(token.slice(0, 100), 'utf8');
    // The same answer, after the same work, whatever is wrong: no key, another token.
    if (!key || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      this.logger.warn({ kind: 'smspartner' }, 'webhook refused');
      throw unauthorized();
    }
    const answer = reply.safeParse(readJson(body));
    if (!answer.success) return;
    const phone = answer.data.phone_number.replace(/[\s.()-]/gu, '');
    if (!/^\+?[0-9]{6,16}$/u.test(phone)) return;
    // The same answer posted twice is one line.
    const digest = createHash('sha256')
      .update(`${String(answer.data.message_id ?? '')}|${phone}|${answer.data.text}`)
      .digest('hex');
    await this.database.tx.$executeRaw`SELECT app.receive_sms(${digest}, ${phone}, ${answer.data.text}, ${answer.data.type === 'stop'})`;
  }

  /** The key of SMS Partner, for this route alone (`app.hook_secret`). Empty when there is none, or when it cannot be opened. */
  private async key(): Promise<string> {
    const [stored] = await this.database.tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`
      SELECT * FROM app.hook_secret('SMSPARTNER_API_KEY')`;
    if (!stored?.id || !stored.value_cipher) return '';
    try {
      return this.vault.open(stored.id, stored.value_cipher);
    } catch {
      return '';
    }
  }
}
