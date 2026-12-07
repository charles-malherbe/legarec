import { z } from 'zod';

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
/** The call whose recording is looked for: its end is known, its start only roughly (a `tel:` link is placed by 3CX). */
export interface RecordingQuery {
  /** The extension of the colleague who called or answered. */
  extension: string;
  /** The numbers of the case, as written: one of them is the other party. */
  numbers: string[];
  /** The recording started between these two instants. */
  from: Date;
  to: Date;
}
export interface Telephony {
  readonly simulated: boolean;
  /** Ends the call under way on an extension; nothing when there is none. */
  drop(extension: string): Promise<void>;
  /** Calls ringing now on the extensions of the firm. */
  ringing(): Promise<Ringing[]>;
  /**
   * The recording of a call, WAV, in memory only (proposal 19 of 07/12/2026): null when 3CX has none, or not yet. It is
   * neither copied nor deleted at 3CX here (question 366).
   */
  recording(query: RecordingQuery): Promise<Uint8Array | null>;
}
export class TelephonyError extends Error {
  override readonly name = 'TelephonyError';
}
/** A recording longer than what is ever sent to be transcribed. */
export class RecordingTooLong extends Error {
  override readonly name = 'RecordingTooLong';
}
/** 25 MB: the most a transcription takes (about 25 minutes of a call recorded at 8 kHz). */
export const RECORDING_MAX_BYTES = 25 * 1024 * 1024;

/** Seconds of silence, WAV 8 kHz 16 bits mono: what the simulated telephony has recorded. */
export function silentWav(seconds: number): Uint8Array {
  const rate = 8000;
  const data = rate * 2 * seconds;
  const wav = new Uint8Array(44 + data);
  const view = new DataView(wav.buffer);
  const text = (at: number, value: string) => [...value].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + data, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, data, true);
  return wav;
}

/** Nothing rings, nothing is dropped: the screens work, no call is placed; every call has left a short silence. */
export class SimulatedTelephony implements Telephony {
  readonly simulated = true;
  async drop(): Promise<void> {}
  async ringing(): Promise<Ringing[]> {
    return [];
  }
  async recording(): Promise<Uint8Array | null> {
    return silentWav(2);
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
/** A recording of 25 MB, from the instance of the firm. */
const DOWNLOAD_TIMEOUT_MS = 60_000;
/** Started at most an hour before the end of the call, and listed among the last ones of the instance. */
const RECORDINGS_LISTED = 50;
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

  private async request(path: string, init: RequestInit, timeout = TIMEOUT_MS): Promise<Response> {
    const response = await this.fetcher(`${this.base}${path}`, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeout) });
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

  /**
   * The Configuration API of 3CX (version 20, `xapi`, the same client with the access to it): the last recordings of the
   * instance, then the sound of the one of this call, the latest that matches the extension, a number of the case and the
   * time. Its addresses and fields are not in the public documentation of 3CX: checked with the firm when 3CX is
   * connected (question 366). What 3CX answered is never quoted.
   */
  async recording({ extension, numbers, from, to }: RecordingQuery): Promise<Uint8Array | null> {
    const wanted = new Set(numbers.map((number) => digitsOf(number).slice(-9)).filter((number) => number.length === 9));
    if (!EXTENSION.test(extension) || wanted.size === 0) return null;
    const authorization = { authorization: `Bearer ${await this.bearer()}` };
    const listed = recordingList.safeParse(
      await (await this.request(`/xapi/v1/Recordings?$orderby=StartTime%20desc&$top=${RECORDINGS_LISTED}`, { headers: authorization })).json(),
    );
    if (!listed.success) throw new TelephonyError('recordings');
    const found = listed.data.value.find((item) => {
      const start = Date.parse(item.StartTime);
      const parties = [item.FromCallerNumber, item.ToCallerNumber].map((number) => digitsOf(number ?? '').slice(-9));
      return (
        (item.FromDn === extension || item.ToDn === extension) && start >= from.getTime() && start <= to.getTime() && parties.some((party) => wanted.has(party))
      );
    });
    if (!found) return null;
    const sound = await this.request(`/xapi/v1/Recordings/Pbx.DownloadRecording(recId=${found.Id})`, { headers: authorization }, DOWNLOAD_TIMEOUT_MS);
    return readAtMost(sound, RECORDING_MAX_BYTES);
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

/** What the Configuration API lists of the recordings: only the fields read here, the others are left. */
const recordingList = z.object({
  value: z.array(
    z.object({
      Id: z.number().int().nonnegative(),
      StartTime: z.string().max(40),
      FromDn: z.string().max(20).nullish(),
      ToDn: z.string().max(20).nullish(),
      FromCallerNumber: z.string().max(40).nullish(),
      ToCallerNumber: z.string().max(40).nullish(),
    }),
  ),
});

/** The body of an answer, refused as soon as it is longer than `limit`: never more than that in memory. */
async function readAtMost(response: Response, limit: number): Promise<Uint8Array> {
  const announced = Number(response.headers.get('content-length') ?? '0');
  if (announced > limit) throw new RecordingTooLong();
  if (!response.body) return new Uint8Array(0);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.byteLength;
    if (size > limit) throw new RecordingTooLong();
    parts.push(part);
  }
  const sound = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    sound.set(part, at);
    at += part.byteLength;
  }
  return sound;
}
