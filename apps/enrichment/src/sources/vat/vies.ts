import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { safeFetch, type Resolve, type Transport } from '../../net/safe-fetch';
import type { Throttle } from '../../net/throttle';
import type { Cache } from '../../storage/cache';

/**
 * VIES, the European register of VAT numbers, by its REST service (contract `swagger_publicVAT.yaml`, read and tried on
 * 19/12/2026). What the contract does not say, and the trial showed: an error also comes with status 200, as
 * `actionSucceed: false`; an answer may take more than ten seconds, or never come. The limits are on simultaneous requests,
 * for all users together, and are not published: « busy » is ordinary.
 */
export const VIES = 'https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number';
/** The page where anyone may check the same number by hand. */
export const VIES_PAGE = 'https://ec.europa.eu/taxation_customs/vies/';

/** The name and the address VIES also returns are not read: its terms forbid extracting them, and the register has better. */
const verdict = z.object({ valid: z.boolean(), countryCode: z.string(), vatNumber: z.string() });
const failure = z.object({ actionSucceed: z.literal(false), errorWrappers: z.array(z.object({ error: z.string() })).optional() });

/** VIES did not say whether the number is active: never to be read as « inactive ». The reason is its own code. */
export class ViesUnavailable extends Error {
  override readonly name = 'ViesUnavailable';
  constructor(readonly reason: string) {
    super(`VIES unavailable: ${reason}`);
  }
}

const TIMEOUT_MS = 25_000;
/** Too many requests at that moment, ours or others': asked again after these pauses, then given up. */
const BUSY = /MAX_CONCURRENT_REQ/u;
const PAUSES_MS = [1_000, 3_000];
/** We are refused by name: insisting would only make it last. */
const BLOCKED = /BLOCKED/u;
const BLOCKED_MS = 3_600_000;
/** An inactive number may become active tomorrow. */
const INACTIVE_DAYS = 1;

export interface VatVerdict {
  active: boolean;
  checkedAt: string;
}

export class ViesClient {
  private readonly running = new Map<string, Promise<VatVerdict>>();
  private blockedUntil = 0;

  constructor(
    private readonly parts: {
      cache: Cache;
      throttle: Throttle;
      userAgent: string;
      transport?: Transport;
      resolve?: Resolve;
      now?: () => number;
      pause?: (ms: number) => Promise<unknown>;
    },
  ) {}

  /**
   * Whether a number, country included (« FR39356000000 »), is active. The request outlives the caller that gives up: VIES is
   * often slower than an answer may wait, and its verdict, once in the cache, serves the next attempt.
   */
  check(number: string): Promise<VatVerdict> {
    const kept = this.parts.cache.get('vies', number);
    const value = z.boolean().safeParse(kept?.value);
    if (kept && value.success && (value.data || this.parts.cache.get('vies', number, INACTIVE_DAYS)))
      return Promise.resolve({ active: value.data, checkedAt: kept.checkedAt });
    const already = this.running.get(number);
    if (already) return already;
    const asked = this.ask(number, 0)
      .then((active) => ({ active, checkedAt: this.parts.cache.set('vies', number, active) }))
      .finally(() => this.running.delete(number));
    // Whoever waited may be gone: a failure nobody hears is not a crash.
    asked.catch(() => undefined);
    this.running.set(number, asked);
    return asked;
  }

  private async ask(number: string, attempt: number): Promise<boolean> {
    const { throttle, userAgent, transport, resolve, now = Date.now, pause = sleep } = this.parts;
    if (now() < this.blockedUntil) throw new ViesUnavailable('BLOCKED');
    await throttle.turn();
    const countryCode = number.slice(0, 2);
    const vatNumber = number.slice(2);
    const response = await safeFetch(VIES, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': userAgent },
      body: JSON.stringify({ countryCode, vatNumber }),
      timeoutMs: TIMEOUT_MS,
      maxBytes: 64 * 1024,
      maxRedirects: 0,
      transport,
      resolve,
    });
    const body = parse(response.body);
    const refused = failure.safeParse(body);
    const reason = refused.success ? (refused.data.errorWrappers?.[0]?.error ?? 'UNKNOWN') : response.status === 200 ? null : `HTTP_${response.status}`;
    if (reason === null) {
      const said = verdict.safeParse(body);
      // An answer about another number would be worse than none.
      if (!said.success || said.data.countryCode !== countryCode || said.data.vatNumber !== vatNumber) throw new ViesUnavailable('UNEXPECTED_ANSWER');
      return said.data.valid;
    }
    if (BLOCKED.test(reason)) this.blockedUntil = now() + BLOCKED_MS;
    const wait = BUSY.test(reason) ? PAUSES_MS[attempt] : undefined;
    if (wait === undefined) throw new ViesUnavailable(reason);
    await pause(wait);
    return this.ask(number, attempt + 1);
  }
}

function parse(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString('utf8')) as unknown;
  } catch {
    return null;
  }
}
