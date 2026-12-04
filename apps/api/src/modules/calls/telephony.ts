/**
 * The telephony of the firm, behind one interface: the rest of the API knows no provider. 3CX has no test mode
 * (`docs/api.md`, « Clés et secrets »): outside production, and in production until its two keys and the address of the
 * instance are typed, the simulated one answers, and nothing leaves this machine. The first real connection is made by the
 * firm, in production.
 */
export interface Ringing {
  /** The reference of the call at 3CX. */
  id: string;
  /** The number it comes from, digits only. */
  caller: string;
  /** The extension it rings on. */
  extension: string;
}
export interface Telephony {
  readonly simulated: boolean;
  /** Ends the call under way on an extension; nothing when there is none. */
  drop(extension: string): Promise<void>;
  /** Calls ringing now on the extensions of the firm. */
  ringing(): Promise<Ringing[]>;
}
export class TelephonyError extends Error {
  override readonly name = 'TelephonyError';
}

/** Nothing rings, nothing is dropped: the screens work, no call is placed. */
export class SimulatedTelephony implements Telephony {
  readonly simulated = true;
  async drop(): Promise<void> {}
  async ringing(): Promise<Ringing[]> {
    return [];
  }
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
interface Participant {
  id?: number;
  status?: string;
  party_caller_id?: string;
  callid?: number;
}
interface DnState {
  dn?: string;
  participants?: Participant[];
}
const TIMEOUT_MS = 10_000;
const EXTENSION = /^[0-9]{2,6}$/u;
const digitsOf = (value: string) => value.replace(/\D/gu, '').replace(/^33(?=\d{9}$)/u, '0');

/**
 * The Call Control API of 3CX (version 20, licence Enterprise 8SC or more, question 71): a token by the client
 * credentials of Console 3CX › Integrations › API, then the state of the extensions and the drop of a participant. Never
 * a redirection, never the body of an answer in an error: only the status.
 */
export class CallControlTelephony implements Telephony {
  readonly simulated = false;
  private token: { value: string; until: number } | null = null;

  constructor(
    private readonly base: string,
    private readonly credentials: { clientId: string; secret: string },
    private readonly fetcher: Fetch = fetch,
  ) {
    if (!/^https:\/\/[^/?#]+$/u.test(base)) throw new TelephonyError('address of the instance');
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    const response = await this.fetcher(`${this.base}${path}`, { ...init, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new TelephonyError(`status ${response.status}`);
    return response;
  }

  private async bearer(): Promise<string> {
    if (this.token && this.token.until > Date.now()) return this.token.value;
    const response = await this.request('/connect/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.credentials.clientId, client_secret: this.credentials.secret, grant_type: 'client_credentials' }).toString(),
    });
    const answer = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof answer.access_token !== 'string') throw new TelephonyError('no token');
    const seconds = typeof answer.expires_in === 'number' ? answer.expires_in : 60;
    this.token = { value: answer.access_token, until: Date.now() + Math.max(0, seconds - 30) * 1000 };
    return this.token.value;
  }

  private async states(): Promise<DnState[]> {
    const response = await this.request('/callcontrol', { headers: { authorization: `Bearer ${await this.bearer()}` } });
    const answer = (await response.json()) as unknown;
    return Array.isArray(answer) ? (answer as DnState[]) : [];
  }

  async drop(extension: string): Promise<void> {
    if (!EXTENSION.test(extension)) return;
    const found = (await this.states()).find((state) => state.dn === extension);
    for (const participant of found?.participants ?? []) {
      if (typeof participant.id !== 'number') continue;
      await this.request(`/callcontrol/${extension}/participants/${participant.id}/drop`, {
        method: 'POST',
        headers: { authorization: `Bearer ${await this.bearer()}` },
      });
    }
  }

  async ringing(): Promise<Ringing[]> {
    return (await this.states()).flatMap((state) =>
      (state.participants ?? []).flatMap((participant) => {
        const caller = digitsOf(participant.party_caller_id ?? '');
        const id = participant.callid ?? participant.id;
        return state.dn && EXTENSION.test(state.dn) && participant.status === 'Ringing' && /^[0-9]{3,20}$/u.test(caller) && typeof id === 'number'
          ? [{ id: String(id), caller, extension: state.dn }]
          : [];
      }),
    );
  }
}
