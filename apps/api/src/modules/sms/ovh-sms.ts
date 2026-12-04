import { OVH_ENDPOINT, OvhRefused, ovhSignature, type JsonClient, type OvhKeys } from '../mailboxes/ovh';

const TIMEOUT_MS = 12_000;
/** The name OVH gives an SMS account: `sms-ab12345-1`. */
export const SMS_SERVICE = /^sms-[a-z0-9]{1,20}-[0-9]{1,4}$/iu;
const INCOMING_ID = /^[0-9]{1,20}$/u;

export interface IncomingSms {
  /** Given by OVH: an SMS is written once by it. */
  id: string;
  sender: string;
  text: string;
  date: Date;
}
/** What became of an SMS sent: still on its way, delivered (when), or not delivered. */
export type SmsReport = { state: 'PENDING' } | { state: 'DELIVERED'; at: Date } | { state: 'FAILED' };
/**
 * The final codes of OVH (`ptt`) that say an SMS was not delivered: expired, invalid or barred number, absent subscriber,
 * incompatible handset, refused as spam or content… (OVHcloud, « Tout savoir sur les utilisateurs SMS »).
 */
const FAILED_PTT: ReadonlySet<number> = new Set([5, 8, 20, 21, 23, 24, 25, 26, 27, 28, 29, 33, 39, 73, 74, 76, 202]);
/**
 * An outgoing SMS as OVH describes it: `deliveryReceipt` 1 delivered, 2 failed, 16 error (not billed), anything else on its
 * way; `ptt` 4 delivered, a final failure code otherwise. Nothing is decided on what is not understood.
 */
export function reportOf(item: { deliveryReceipt?: unknown; ptt?: unknown; deliveredAt?: unknown } | null, now: Date): SmsReport {
  const receipt = typeof item?.deliveryReceipt === 'number' ? item.deliveryReceipt : null;
  const ptt = typeof item?.ptt === 'number' ? item.ptt : null;
  if (receipt === 1 || ptt === 4) {
    const at = typeof item?.deliveredAt === 'string' ? new Date(item.deliveredAt) : now;
    return { state: 'DELIVERED', at: Number.isNaN(at.getTime()) || at > now ? now : at };
  }
  if (receipt === 2 || receipt === 16 || (ptt !== null && FAILED_PTT.has(ptt))) return { state: 'FAILED' };
  return { state: 'PENDING' };
}

/** What the worker asks of the SMS account of OVH. Nothing else of the account is ever reached. */
export interface SmsApi {
  /** `to` in the international form (+33…). The identifier OVH gave the sending. */
  send(to: string, text: string): Promise<string>;
  /** What arrived since then, oldest first. */
  incoming(since: Date): Promise<IncomingSms[]>;
  /** What became of an SMS sent, by the identifier OVH gave it. */
  report(id: string): Promise<SmsReport>;
}

/** +33612345678 for 06 12 34 56 78; a number abroad stays in its international form. */
export function internationalOf(phone: string): string {
  return /^0[1-9][0-9]{8}$/u.test(phone) ? `+33${phone.slice(1)}` : phone;
}
/** 0612345678 for +33612345678 or 0033612345678 (as the contacts of a case are kept); +… for a number abroad. */
export function nationalOf(raw: string): string | null {
  const digits = raw.replace(/[\s.()-]/gu, '').replace(/^00/u, '+');
  if (/^\+33[1-9][0-9]{8}$/u.test(digits)) return `0${digits.slice(3)}`;
  if (/^0[1-9][0-9]{8}$/u.test(digits)) return digits;
  if (/^\+[1-9][0-9]{6,14}$/u.test(digits)) return digits;
  return null;
}

/**
 * Signed calls to the API of OVHcloud, limited to `/sms/<account>/*`: any other path is refused here, before it leaves.
 * The answers go to the number of the account (`senderForResponse`): the debtor can answer, and say STOP.
 */
export class OvhSmsClient implements SmsApi {
  private readonly base: string;

  constructor(
    private readonly client: JsonClient,
    private readonly keys: OvhKeys,
    service: string,
    private readonly now: () => number = Date.now,
  ) {
    if (!SMS_SERVICE.test(service)) throw new OvhRefused('OVH_REFUSED');
    this.base = `/sms/${service}`;
  }

  async send(to: string, text: string): Promise<string> {
    if (!/^\+[1-9][0-9]{6,14}$/u.test(to)) throw new OvhRefused('OVH_REFUSED');
    const answer = (await this.call('POST', '/jobs', {
      message: text,
      receivers: [to],
      senderForResponse: true,
      noStopClause: false,
      priority: 'high',
      charset: 'UTF-8',
    })) as { ids?: unknown[]; invalidReceivers?: unknown[] } | null;
    const id = answer?.ids?.[0];
    if (answer?.invalidReceivers?.length || (typeof id !== 'number' && typeof id !== 'string')) throw new OvhRefused('OVH_REFUSED');
    return String(id);
  }

  async incoming(since: Date): Promise<IncomingSms[]> {
    const ids = await this.call('GET', `/incoming?creationDatetime.from=${encodeURIComponent(since.toISOString())}`);
    const found: IncomingSms[] = [];
    for (const id of Array.isArray(ids) ? ids.slice(0, 200) : []) {
      if (!INCOMING_ID.test(String(id))) continue;
      const item = (await this.call('GET', `/incoming/${String(id)}`)) as { sender?: unknown; message?: unknown; creationDatetime?: unknown } | null;
      if (typeof item?.sender !== 'string' || typeof item.message !== 'string') continue;
      const date = typeof item.creationDatetime === 'string' ? new Date(item.creationDatetime) : new Date(this.now());
      found.push({ id: String(id), sender: item.sender, text: item.message.slice(0, 1600), date: Number.isNaN(date.getTime()) ? new Date(this.now()) : date });
    }
    return found.sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  async report(id: string): Promise<SmsReport> {
    if (!INCOMING_ID.test(id)) throw new OvhRefused('OVH_REFUSED');
    const item = (await this.call('GET', `/outgoing/${id}`)) as { deliveryReceipt?: unknown; ptt?: unknown; deliveredAt?: unknown } | null;
    return reportOf(item, new Date(this.now()));
  }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    if (!/^\/[\w/.%?=&:~!*()'-]*$/u.test(path) || path.includes('..')) throw new OvhRefused('OVH_REFUSED');
    const url = `${OVH_ENDPOINT}${this.base}${path}`;
    const text = body === undefined ? '' : JSON.stringify(body);
    const timestamp = Math.floor(this.now() / 1000);
    let answer: Awaited<ReturnType<JsonClient>>;
    try {
      answer = await this.client(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-Ovh-Application': this.keys.appKey,
          'X-Ovh-Consumer': this.keys.consumerKey,
          'X-Ovh-Timestamp': String(timestamp),
          'X-Ovh-Signature': ovhSignature(this.keys, method, url, text, timestamp),
        },
        ...(text ? { body: text } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new OvhRefused('OVH_UNREACHABLE');
    }
    if (answer.status === 404) throw new OvhRefused('OVH_NOT_FOUND', 404);
    if (answer.status < 200 || answer.status >= 300) throw new OvhRefused('OVH_REFUSED', answer.status);
    return answer.json().catch(() => null);
  }
}

/** The SMS account as the tests and development see it: it remembers, and reaches nobody. */
export class SimulatedSmsApi implements SmsApi {
  readonly sent: { to: string; text: string; id: string }[] = [];
  private readonly received: IncomingSms[] = [];
  private next = 1;
  /** The next sending is refused. */
  refuseNext = false;
  /** What OVH says of each SMS sent: on its way until told otherwise. */
  readonly reports = new Map<string, SmsReport>();

  /** Someone writes to the number of the account. */
  arrive(sender: string, text: string, date = new Date()): IncomingSms {
    const item = { id: String(this.next++), sender, text, date };
    this.received.push(item);
    return item;
  }

  send(to: string, text: string): Promise<string> {
    if (this.refuseNext) {
      this.refuseNext = false;
      return Promise.reject(new OvhRefused('OVH_REFUSED', 400));
    }
    const id = String(this.next++);
    this.sent.push({ to, text, id });
    return Promise.resolve(id);
  }

  incoming(since: Date): Promise<IncomingSms[]> {
    return Promise.resolve(this.received.filter((item) => item.date >= since));
  }

  report(id: string): Promise<SmsReport> {
    return Promise.resolve(this.reports.get(id) ?? { state: 'PENDING' });
  }
}
