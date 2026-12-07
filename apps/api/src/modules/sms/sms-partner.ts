import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { SmsRefused, type JsonClient, type SmsApi, type SmsReport } from './sms-api';

const TIMEOUT_MS = 12_000;
export const SMS_PARTNER_ENDPOINT = 'https://api.smspartner.fr/v1';
/** The only routes ever called. */
const ROUTES = new Set(['/send', '/multi-status']);
/** The number is on the STOP list of SMS Partner. */
const ON_STOP_LIST = 14;
/** At most this many SMS asked about in one call (SMS Partner takes 500; 30 calls a minute per route). */
export const REPORTS_AT_ONCE = 100;

const sent = z.object({ success: z.literal(true), message_id: z.union([z.number().int().nonnegative(), z.string().regex(/^[0-9]{1,20}$/u)]) });
const refused = z.object({ success: z.literal(false), code: z.number().int() });
const statuses = z.object({
  success: z.literal(true),
  StatutResponse_List: z
    .array(
      z.object({
        messageId: z.union([z.number(), z.string()]).optional(),
        phoneNumber: z.string().max(20).optional(),
        status: z.string().max(100).optional(),
        date: z.union([z.number(), z.string()]).optional(),
      }),
    )
    .max(500),
});

/**
 * The token of the address SMS Partner posts the answers to (`/hooks/smspartner/<token>`): drawn from the key of the firm,
 * so that a new key closes the former address. Neither personal nor an access code; never written in a journal.
 */
export function replyToken(apiKey: string): string {
  return createHmac('sha256', apiKey).update('legarec-sms-replies').digest('base64url');
}

/** The day SMS Partner gives (seconds since 1970, or « 2026-12-07 10:15:00 »), never after now. */
function dayOf(raw: unknown, now: Date): Date {
  const at = typeof raw === 'number' || /^[0-9]{9,11}$/u.test(String(raw)) ? new Date(Number(raw) * 1000) : new Date(String(raw).replace(' ', 'T'));
  return Number.isNaN(at.getTime()) || at > now ? now : at;
}

/** `Delivered`, `Not delivered`, or still on its way (`Waiting`, anything else): nothing is decided on what is not understood. */
export function reportOf(status: string | undefined, date: unknown, now: Date): SmsReport {
  const said = (status ?? '').trim().toLowerCase();
  if (said === 'delivered') return { state: 'DELIVERED', at: dayOf(date, now) };
  if (said === 'not delivered' || said === 'ko') return { state: 'FAILED' };
  return { state: 'PENDING' };
}

/**
 * The API of SMS Partner, limited to sending and to the fate of what was sent: any other address is refused here, before it
 * leaves. No sender name: the SMS leaves from the short number of SMS Partner, so that the debtor can answer, and say
 * STOP (the mention is added). Each answer is posted to `replies`.
 */
export class SmsPartnerClient implements SmsApi {
  constructor(
    private readonly client: JsonClient,
    private readonly apiKey: string,
    private readonly replies: string,
    private readonly now: () => number = Date.now,
  ) {}

  async send(to: string, text: string): Promise<string> {
    if (!/^\+[1-9][0-9]{6,14}$/u.test(to)) throw new SmsRefused('SMS_REFUSED');
    const answer = await this.call('/send', { phoneNumbers: to, message: text, isStopSms: 1, urlResponse: this.replies });
    const done = sent.safeParse(answer);
    if (done.success) return String(done.data.message_id);
    const no = refused.safeParse(answer);
    throw new SmsRefused(no.success && no.data.code === ON_STOP_LIST ? 'STOPPED' : 'SMS_REFUSED');
  }

  async reports(items: readonly { id: string; to: string }[]): Promise<Map<string, SmsReport>> {
    const found = new Map<string, SmsReport>();
    const asked = items.filter((item) => /^[0-9]{1,20}$/u.test(item.id) && /^\+[1-9][0-9]{6,14}$/u.test(item.to)).slice(0, REPORTS_AT_ONCE);
    if (!asked.length) return found;
    const answer = statuses.safeParse(
      await this.call('/multi-status', { SMSStatut_List: asked.map((item) => ({ phoneNumber: item.to, messageId: Number(item.id) })) }),
    );
    if (!answer.success) throw new SmsRefused('SMS_REFUSED');
    const now = new Date(this.now());
    for (const row of answer.data.StatutResponse_List) {
      const id = row.messageId === undefined ? '' : String(row.messageId);
      if (asked.some((item) => item.id === id)) found.set(id, reportOf(row.status, row.date, now));
    }
    return found;
  }

  private async call(route: string, body: Record<string, unknown>): Promise<unknown> {
    if (!ROUTES.has(route)) throw new SmsRefused('SMS_REFUSED');
    let answer: Awaited<ReturnType<JsonClient>>;
    try {
      answer = await this.client(`${SMS_PARTNER_ENDPOINT}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ apiKey: this.apiKey, ...body }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new SmsRefused('SMS_UNREACHABLE');
    }
    if (answer.status === 429) throw new SmsRefused('SMS_BUSY', 429);
    // A refusal comes with its code in the body (a number on the STOP list among them): read it, whatever the status.
    const json = await answer.json().catch(() => null);
    if (answer.status >= 500) throw new SmsRefused('SMS_UNREACHABLE', answer.status);
    return json;
  }
}
