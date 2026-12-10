import { createHash } from 'node:crypto';

/** OVH answered with a refusal, or did not answer: `code` is ours, never what OVH said. */
export class OvhRefused extends Error {
  override readonly name = 'OvhRefused';
  constructor(
    readonly code: 'OVH_REFUSED' | 'OVH_UNREACHABLE' | 'OVH_NOT_FOUND',
    readonly status = 0,
  ) {
    super(code);
  }
}

/** What the worker asks of OVH for the mailboxes of legarec.fr. Nothing else of the account is ever reached. */
export interface MailApi {
  createAccount(local: string, password: string, sizeMb: number): Promise<void>;
  changePassword(local: string, password: string): Promise<void>;
  /** Removes the mailbox and all its messages for good (10/12/2026); one OVH no longer has counts as removed. */
  deleteAccount(local: string): Promise<void>;
  /** The identifier given by OVH, or null when OVH has not made the redirection yet. */
  addRedirection(from: string, to: string): Promise<string | null>;
  changeRedirection(id: string, to: string): Promise<void>;
  removeRedirection(id: string): Promise<void>;
  setResponder(local: string, text: string, until: string | null, replace: boolean): Promise<void>;
  removeResponder(local: string): Promise<void>;
  /** The mailboxes OVH has for legarec.fr, with their size and the space used, in megabytes (`mailbox-census`). */
  listAccounts(): Promise<OvhAccount[]>;
}

export interface OvhAccount {
  local: string;
  sizeMb: number;
  usedMb: number;
}

export interface OvhKeys {
  appKey: string;
  appSecret: string;
  consumerKey: string;
}
/** `fetch`, or a fake in the tests: no test ever reaches OVH. */
export type JsonClient = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal },
) => Promise<{ status: number; json(): Promise<unknown> }>;

export const OVH_ENDPOINT = 'https://eu.api.ovh.com/1.0';
const DOMAIN = '/email/domain/legarec.fr';
const TIMEOUT_MS = 12_000;
const LOCAL = /^[a-z0-9](?:[a-z0-9.-]{0,30}[a-z0-9])?$/u;
const OVH_ID = /^[A-Za-z0-9._:-]{1,64}$/u;
const BYTES_PER_MB = 1_000_000;
/** More than an MX Plan holds: the rest waits for the next night. */
export const ACCOUNTS_AT_ONCE = 200;
const megabytes = (bytes: unknown): number | null =>
  typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0 ? Math.round(bytes / BYTES_PER_MB) : null;

const local = (value: string): string => {
  if (!LOCAL.test(value)) throw new OvhRefused('OVH_REFUSED');
  return value;
};
const ovhId = (value: string): string => {
  if (!OVH_ID.test(value)) throw new OvhRefused('OVH_REFUSED');
  return encodeURIComponent(value);
};
/** Last moment of the day in Paris, as OVH reads a date: the reply stops at the end of that day. */
const endOf = (day: string) => `${day}T23:59:59+01:00`;

/** `$1$` and the SHA-1 of the secret, the consumer key, the method, the address, the body and the time (OVH's own rule). */
export function ovhSignature(keys: OvhKeys, method: string, url: string, body: string, timestamp: number): string {
  const raw = [keys.appSecret, keys.consumerKey, method, url, body, String(timestamp)].join('+');
  return `$1$${createHash('sha1').update(raw).digest('hex')}`;
}

/**
 * Signed calls to the API of OVHcloud (no `ovh` package: it dates from 2019), limited to `/email/domain/legarec.fr/*`:
 * any other path is refused here, before it leaves, whatever the rights of the consumer key at OVH.
 */
export class OvhMailClient implements MailApi {
  constructor(
    private readonly client: JsonClient,
    private readonly keys: OvhKeys,
    private readonly now: () => number = Date.now,
  ) {}

  async createAccount(name: string, password: string, sizeMb: number): Promise<void> {
    await this.call('POST', '/account', { accountName: local(name), password, size: sizeMb * BYTES_PER_MB });
  }

  async changePassword(name: string, password: string): Promise<void> {
    await this.call('POST', `/account/${local(name)}/changePassword`, { password });
  }

  async deleteAccount(name: string): Promise<void> {
    await this.call('DELETE', `/account/${local(name)}`).catch((error: unknown) => {
      // Already gone at OVH: what was asked is done.
      if (!(error instanceof OvhRefused && error.code === 'OVH_NOT_FOUND')) throw error;
    });
  }

  async addRedirection(from: string, to: string): Promise<string | null> {
    await this.call('POST', '/redirection', { from, to, localCopy: true });
    const found = await this.call('GET', `/redirection?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    const first = Array.isArray(found) ? found[0] : undefined;
    return typeof first === 'string' && OVH_ID.test(first) ? first : null;
  }

  async changeRedirection(id: string, to: string): Promise<void> {
    await this.call('POST', `/redirection/${ovhId(id)}/changeRedirection`, { to });
  }

  async removeRedirection(id: string): Promise<void> {
    await this.call('DELETE', `/redirection/${ovhId(id)}`).catch((error: unknown) => {
      // Already gone at OVH: what was asked is done.
      if (!(error instanceof OvhRefused && error.code === 'OVH_NOT_FOUND')) throw error;
    });
  }

  async setResponder(name: string, text: string, until: string | null, replace: boolean): Promise<void> {
    const dates = until ? { from: new Date(this.now()).toISOString(), to: endOf(until) } : {};
    const body = { content: text, copy: true, ...dates };
    if (replace) await this.call('PUT', `/responder/${local(name)}`, body);
    else await this.call('POST', '/responder', { account: local(name), ...body });
  }

  async removeResponder(name: string): Promise<void> {
    await this.call('DELETE', `/responder/${local(name)}`).catch((error: unknown) => {
      if (!(error instanceof OvhRefused && error.code === 'OVH_NOT_FOUND')) throw error;
    });
  }

  async listAccounts(): Promise<OvhAccount[]> {
    const names = await this.call('GET', '/account');
    const found: OvhAccount[] = [];
    // A name OVH gives is checked like one of ours before it goes into an address.
    for (const name of (Array.isArray(names) ? names : [])
      .filter((item): item is string => typeof item === 'string' && LOCAL.test(item))
      .slice(0, ACCOUNTS_AT_ONCE)) {
      const account = (await this.call('GET', `/account/${name}`)) as { size?: unknown } | null;
      const usage = (await this.call('GET', `/account/${name}/usage`)) as { quota?: unknown } | null;
      const sizeMb = megabytes(account?.size);
      if (!sizeMb) continue;
      found.push({ local: name, sizeMb, usedMb: megabytes(usage?.quota) ?? 0 });
    }
    return found;
  }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    if (!/^\/[\w/.%?=&:~!*()'-]*$/u.test(path) || path.includes('..')) throw new OvhRefused('OVH_REFUSED');
    const url = `${OVH_ENDPOINT}${DOMAIN}${path}`;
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

/** OVH as the tests and development see it: it remembers, answers at once, and reaches nobody. */
export class SimulatedMailApi implements MailApi {
  readonly accounts = new Map<string, { password: string; sizeMb: number }>();
  readonly redirections = new Map<string, { from: string; to: string }>();
  readonly responders = new Map<string, { text: string; until: string | null }>();
  private next = 1;

  createAccount(name: string, password: string, sizeMb: number): Promise<void> {
    if (this.accounts.has(local(name))) return Promise.reject(new OvhRefused('OVH_REFUSED', 409));
    this.accounts.set(name, { password, sizeMb });
    return Promise.resolve();
  }

  changePassword(name: string, password: string): Promise<void> {
    const account = this.accounts.get(local(name));
    if (account) account.password = password;
    else this.accounts.set(name, { password, sizeMb: 5000 });
    return Promise.resolve();
  }

  deleteAccount(name: string): Promise<void> {
    this.accounts.delete(local(name));
    this.responders.delete(name);
    return Promise.resolve();
  }

  addRedirection(from: string, to: string): Promise<string | null> {
    const id = `sim-${this.next++}`;
    this.redirections.set(id, { from, to });
    return Promise.resolve(id);
  }

  changeRedirection(id: string, to: string): Promise<void> {
    const found = this.redirections.get(id);
    if (!found) return Promise.reject(new OvhRefused('OVH_NOT_FOUND', 404));
    found.to = to;
    return Promise.resolve();
  }

  removeRedirection(id: string): Promise<void> {
    this.redirections.delete(id);
    return Promise.resolve();
  }

  setResponder(name: string, text: string, until: string | null): Promise<void> {
    this.responders.set(local(name), { text, until });
    return Promise.resolve();
  }

  removeResponder(name: string): Promise<void> {
    this.responders.delete(local(name));
    return Promise.resolve();
  }

  /** The space used, as a test sets it: none otherwise. */
  readonly used = new Map<string, number>();

  listAccounts(): Promise<OvhAccount[]> {
    return Promise.resolve([...this.accounts].map(([name, { sizeMb }]) => ({ local: name, sizeMb, usedMb: this.used.get(name) ?? 0 })));
  }
}
