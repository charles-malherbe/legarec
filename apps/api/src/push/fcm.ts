import type { FirebaseAccount } from '@legarec/contracts';
import { createSign } from 'node:crypto';
import { z } from 'zod';

/**
 * Firebase Cloud Messaging, HTTP v1 (24/12/2026): the only way to a phone whose application is closed. What passes through
 * Google is a sentence that names nobody, no case and no amount. Its addresses are written here, never read in the key.
 */
const TOKENS = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TIMEOUT_MS = 10_000;
/** A phone switched off is told when it comes back, within the day. */
const KEPT_S = 86_400;
/** The channel the application creates on the phone (apps/mobile/src/lib/push.ts). */
export const PUSH_CHANNEL = 'legarec';

export type PushHttp = (
  url: string,
  init: { method: 'POST'; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<Pick<Response, 'status' | 'json'>>;
/** GONE: the application is no longer on that phone. */
export type PushOutcome = 'SENT' | 'GONE' | 'FAILED';
/** Speaks to the phones for one round. */
export type PushSender = (token: string, body: string) => Promise<PushOutcome>;
export interface PushGateway {
  /** Proves who we are before anything is taken: a key that Google refuses loses no message. Throws a code of ours. */
  open(account: FirebaseAccount): Promise<PushSender>;
}

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const granted = z.object({ access_token: z.string().min(1) });
const refusal = z.object({ error: z.object({ details: z.array(z.looseObject({ errorCode: z.string().optional() })).default([]) }) });

export class FcmGateway implements PushGateway {
  constructor(
    private readonly http: PushHttp,
    private readonly now: () => number = Date.now,
  ) {}

  async open(account: FirebaseAccount): Promise<PushSender> {
    const at = Math.floor(this.now() / 1000);
    const claim = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: account.client_email, scope: SCOPE, aud: TOKENS, iat: at, exp: at + 3600 })}`;
    const assertion = `${claim}.${createSign('RSA-SHA256').update(claim).sign(account.private_key, 'base64url')}`;
    const answer = await this.post(
      TOKENS,
      { 'Content-Type': 'application/x-www-form-urlencoded' },
      new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    );
    if (answer.status !== 200) throw new Error(answer.status < 500 ? 'PROVIDER_REFUSED_KEY' : 'PROVIDER_FAILED');
    const { access_token: bearer } = granted.parse(await answer.json());
    const url = `https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`;
    return (token, body) => this.send(url, bearer, token, body);
  }

  private async send(url: string, bearer: string, token: string, body: string): Promise<PushOutcome> {
    const message = {
      // Takes the addresses of today and the installation identifiers (`fid`) that Firebase replaces them with (read 24/12/2026).
      token,
      notification: { title: 'Legarec', body },
      android: { priority: 'HIGH', ttl: `${KEPT_S}s`, notification: { channel_id: PUSH_CHANNEL, visibility: 'PUBLIC' } },
    };
    try {
      const answer = await this.post(url, { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` }, JSON.stringify({ message }));
      if (answer.status === 200) return 'SENT';
      const why = refusal.safeParse(await answer.json().catch(() => null));
      return why.data?.error.details.some(({ errorCode }) => errorCode === 'UNREGISTERED') ? 'GONE' : 'FAILED';
    } catch {
      return 'FAILED';
    }
  }

  private post(url: string, headers: Record<string, string>, body: string) {
    return this.http(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
  }
}
