import { createHmac } from 'node:crypto';
import { webhookOriginOf, type ApiKeys } from '../auth/api-keys';
import type { Digests } from '../crypto/digest';
import type { AppLogger } from '../logging/logger';
import { safeFetch, type Resolve, type Transport } from '../net/safe-fetch';
import type { JobStore, Notice } from './store';

const RETRIES_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000];

/** The secret that signs the notices of a key. Drawn from its id: nothing more is kept. */
export const webhookSecret = (digests: Digests, keyId: string) => `whsec_${digests.of('webhook-secret', keyId)}`;

/** `t=<seconds>,v1=<HMAC-SHA-256 of "t.body", in hexadecimal>`: the receiver checks it, and refuses an old one. */
export function signature(secret: string, seconds: number, body: string): string {
  return `t=${seconds},v1=${createHmac('sha256', secret).update(`${seconds}.${body}`).digest('hex')}`;
}

/**
 * Tells the client that its job is finished: which one, never what is in it. Sent only to the origin allowed for its key,
 * checked again at each try, through the same guard as every other request (no private address, no redirect followed).
 */
export class WebhookNotifier {
  private sending = false;

  constructor(
    private readonly parts: {
      store: JobStore;
      keys: ApiKeys;
      digests: Digests;
      logger: AppLogger;
      userAgent: string;
      transport?: Transport | undefined;
      resolve?: Resolve | undefined;
      now?: () => number;
    },
  ) {}

  async send(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      for (const notice of this.parts.store.notices()) await this.tell(notice);
    } finally {
      this.sending = false;
    }
  }

  private async tell(notice: Notice): Promise<void> {
    const { store, keys, digests, logger, userAgent, transport, resolve, now = Date.now } = this.parts;
    const key = keys.byId(notice.keyId);
    if (!key?.webhookOrigin || webhookOriginOf(notice.url) !== key.webhookOrigin) return store.noticed(notice.jobId, null);
    const body = JSON.stringify({ event: 'job.finished', job: { id: notice.jobId, total: notice.total, finishedAt: notice.finishedAt } });
    const seconds = Math.floor(now() / 1000);
    let status = 0;
    try {
      const port = Number(new URL(notice.url).port);
      const answer = await safeFetch(notice.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': userAgent,
          'X-Legarec-Signature': signature(webhookSecret(digests, notice.keyId), seconds, body),
        },
        body,
        maxRedirects: 0,
        maxBytes: 64 * 1024,
        truncate: true,
        // The origin was allowed by hand, port included.
        ports: port ? [port] : [],
        transport,
        resolve,
      });
      status = answer.status;
    } catch (error) {
      logger.warn({ kind: 'webhook', errorType: error instanceof Error ? error.name : 'unknown' }, 'notice failed');
    }
    if (status >= 200 && status < 300) return store.noticed(notice.jobId, null);
    const next = RETRIES_MS[notice.attempts] ?? null;
    if (next === null) logger.warn({ kind: 'webhook', status }, 'notice given up');
    store.noticed(notice.jobId, next);
  }
}
