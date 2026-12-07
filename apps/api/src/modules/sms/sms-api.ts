import type { JsonClient } from '../mailboxes/ovh';

export type { JsonClient };

/** Why SMS Partner did not take an SMS: a closed list, written on the exchange and in the journal. */
export type SmsRefusal = 'SMS_REFUSED' | 'SMS_UNREACHABLE' | 'SMS_BUSY' | 'STOPPED';
export class SmsRefused extends Error {
  constructor(
    readonly code: SmsRefusal,
    readonly status?: number,
  ) {
    super(code);
  }
}

/** What became of an SMS sent: still on its way, delivered (when), or not delivered. */
export type SmsReport = { state: 'PENDING' } | { state: 'DELIVERED'; at: Date } | { state: 'FAILED' };

/** What the worker asks of the SMS account. Nothing else of the account is ever reached. */
export interface SmsApi {
  /** `to` in the international form (+33…). The identifier SMS Partner gave the sending. */
  send(to: string, text: string): Promise<string>;
  /** What became of SMS sent, by the identifier given and the number they went to; those not named are still on their way. */
  reports(items: readonly { id: string; to: string }[]): Promise<Map<string, SmsReport>>;
}

/** +33612345678 for 06 12 34 56 78; a number abroad stays in its international form. */
export function internationalOf(phone: string): string {
  return /^0[1-9][0-9]{8}$/u.test(phone) ? `+33${phone.slice(1)}` : phone;
}
/** 0612345678 for +33612345678 or 0033612345678 (as the contacts of a case are kept); +… for a number abroad. */
export function nationalOf(raw: string): string | null {
  const digits = raw.replace(/[\s.()-]/gu, '').replace(/^00/u, '+');
  if (/^\+33[1-9][0-9]{8}$/u.test(digits)) return `0${digits.slice(3)}`;
  if (/^33[1-9][0-9]{8}$/u.test(digits)) return `0${digits.slice(2)}`;
  if (/^0[1-9][0-9]{8}$/u.test(digits)) return digits;
  if (/^\+[1-9][0-9]{6,14}$/u.test(digits)) return digits;
  return null;
}

/** The SMS account as the tests and development see it: it remembers, and reaches nobody. */
export class SimulatedSmsApi implements SmsApi {
  readonly sent: { to: string; text: string; id: string }[] = [];
  private next = 1;
  /** The next sending is refused, for this reason. */
  refuseNext: SmsRefusal | null = null;
  /** What SMS Partner says of each SMS sent: on its way until told otherwise. */
  readonly states = new Map<string, SmsReport>();

  send(to: string, text: string): Promise<string> {
    if (this.refuseNext) {
      const code = this.refuseNext;
      this.refuseNext = null;
      return Promise.reject(new SmsRefused(code, 400));
    }
    const id = String(this.next++);
    this.sent.push({ to, text, id });
    return Promise.resolve(id);
  }

  reports(items: readonly { id: string; to: string }[]): Promise<Map<string, SmsReport>> {
    return Promise.resolve(new Map(items.map((item) => [item.id, this.states.get(item.id) ?? { state: 'PENDING' }])));
  }
}
