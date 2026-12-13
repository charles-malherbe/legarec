import { simulatedHunterAnswer, type EmailCheckVerdict, type SimulatedHunterAnswer } from '@legarec/contracts';
import { z } from 'zod';

/** What Hunter.io is asked through: `fetch`, or a fake in the tests. No test ever reaches Hunter.io. */
export type HunterFetch = (
  url: string,
  init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

/**
 * What Hunter.io said of an address, in our words. `verdict`: recorded on the coordinate, and counted in the month. `later`:
 * Hunter.io asks to be called again (202 still under way, 222 an unexpected answer of the mail server, 403 too many
 * requests): nothing is recorded. `exhausted`: the credits of the month are spent (429). `failed`: anything else; nothing is
 * recorded, the address may be checked again by hand. `billed`: Hunter.io may have counted a credit for it.
 */
export type HunterAnswer =
  | { kind: 'verdict'; verdict: EmailCheckVerdict; score: number | null }
  | { kind: 'later'; code: 'HUNTER_PENDING' | 'HUNTER_SMTP' | 'HUNTER_BUSY' }
  | { kind: 'exhausted' }
  | { kind: 'failed'; code: 'HUNTER_KEY_REFUSED' | 'HUNTER_REFUSED' | 'HUNTER_UNREACHABLE' | 'HUNTER_FAILED'; billed: boolean };

/** What the worker asks of the verification: the address alone, never a name nor a debt. */
export interface EmailVerifier {
  verify(address: string, key: string): Promise<HunterAnswer>;
}

const ENDPOINT = 'https://api.hunter.io/v2/email-verifier';
/** Hunter.io answers 202 itself past some 20 seconds: beyond this, the request is given up. */
const TIMEOUT_MS = 30_000;
/** Hunter.io allows 10 requests a second and 300 a minute: never more than 5 a second from here. */
const GAP_MS = 200;

/**
 * The statuses of Hunter.io in our words: `accept_all` (the server accepts any address) and `webmail` (a mailbox Hunter.io
 * does not look into) confirm nothing, as an unknown status does not.
 */
const VERDICTS: Record<string, EmailCheckVerdict> = {
  valid: 'VALID',
  invalid: 'INVALID',
  disposable: 'DISPOSABLE',
  accept_all: 'RISKY',
  webmail: 'RISKY',
  unknown: 'UNKNOWN',
};
export const verdictOf = (status: string): EmailCheckVerdict => (Object.hasOwn(VERDICTS, status) ? VERDICTS[status]! : 'UNKNOWN');

/** What is read of an answer: the status and the score, nothing else (the rest names the address and its server). */
const answer = z.object({ data: z.object({ status: z.string().max(40), score: z.number().int().min(0).max(100).nullish() }) });
const refusal = z.object({ errors: z.array(z.object({ id: z.string().max(80).optional() })).max(10) });

/**
 * Hunter.io, Email Verifier (Paramètres techniques › Vérification des e-mails, 13/12/2026). The key goes in the header
 * `X-API-KEY`, never in the address of the request; it is given for each call and kept nowhere. Neither the address, nor
 * the key, nor what Hunter.io answers is logged or thrown. The calls of a worker wait for each other: 5 a second at most.
 */
export class HunterClient implements EmailVerifier {
  private next = 0;

  constructor(
    private readonly http: HunterFetch,
    private readonly timeoutMs = TIMEOUT_MS,
    private readonly gapMs = GAP_MS,
  ) {}

  async verify(address: string, key: string): Promise<HunterAnswer> {
    await this.turn();
    let reply: Awaited<ReturnType<HunterFetch>>;
    try {
      reply = await this.http(`${ENDPOINT}?${new URLSearchParams({ email: address }).toString()}`, {
        method: 'GET',
        headers: { accept: 'application/json', 'x-api-key': key },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      // Cut or too slow: the request may have been counted, and its cause may quote it. Nothing more is asked.
      return { kind: 'failed', code: 'HUNTER_UNREACHABLE', billed: true };
    }
    const body = await reply.json().catch(() => null);
    switch (reply.status) {
      case 200: {
        const read = answer.safeParse(body);
        return read.success
          ? { kind: 'verdict', verdict: verdictOf(read.data.data.status), score: read.data.data.score ?? null }
          : { kind: 'failed', code: 'HUNTER_FAILED', billed: true };
      }
      case 202:
        return { kind: 'later', code: 'HUNTER_PENDING' };
      case 222:
        return { kind: 'later', code: 'HUNTER_SMTP' };
      case 400: {
        // An address that cannot be one is not checked: it cannot exist.
        const errors = refusal.safeParse(body);
        return errors.success && errors.data.errors.some((error) => error.id === 'invalid_email')
          ? { kind: 'verdict', verdict: 'INVALID', score: null }
          : { kind: 'failed', code: 'HUNTER_REFUSED', billed: false };
      }
      case 401:
        return { kind: 'failed', code: 'HUNTER_KEY_REFUSED', billed: false };
      case 403:
        return { kind: 'later', code: 'HUNTER_BUSY' };
      case 429:
        return { kind: 'exhausted' };
      // The owner of the address asked Hunter.io to leave it alone: nothing is known of it.
      case 451:
        return { kind: 'verdict', verdict: 'UNKNOWN', score: null };
      default:
        return { kind: 'failed', code: 'HUNTER_FAILED', billed: false };
    }
  }

  /** One call after the other, `gapMs` apart. */
  private async turn(): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.gapMs;
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
  }
}

/** The scores the simulation gives, as Hunter.io would. */
const SCORES: Partial<Record<SimulatedHunterAnswer, number>> = { valid: 96, invalid: 12, disposable: 40, accept_all: 62, webmail: 70 };

/**
 * Hunter.io as the tests and development see it (`simulatedHunterAnswer`): the answer is drawn from the address itself,
 * and nothing leaves. It counts how many addresses it was asked, never which.
 */
export class SimulatedVerifier implements EmailVerifier {
  asked = 0;

  verify(address: string): Promise<HunterAnswer> {
    this.asked += 1;
    const said = simulatedHunterAnswer(address);
    if (said === 'pending') return Promise.resolve({ kind: 'later', code: 'HUNTER_PENDING' });
    if (said === 'quota') return Promise.resolve({ kind: 'exhausted' });
    return Promise.resolve({ kind: 'verdict', verdict: verdictOf(said), score: SCORES[said] ?? null });
  }
}
