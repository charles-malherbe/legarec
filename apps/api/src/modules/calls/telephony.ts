import { z } from 'zod';
import { isArchivePath } from '../../platform/storage/recordings';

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
/** The state of an extension, as 3CX gives it (question 243): the page Appels names it, and greys a transfer to it when busy or away. */
export const PRESENCE_STATES = ['AVAILABLE', 'ON_CALL', 'PAUSE', 'ABSENT'] as const;
export type PresenceState = (typeof PRESENCE_STATES)[number];
export interface Presence {
  extension: string;
  state: PresenceState;
}
export interface Telephony {
  readonly simulated: boolean;
  /** Ends the call under way on an extension; nothing when there is none. */
  drop(extension: string): Promise<void>;
  /** Calls ringing now on the extensions of the firm. */
  ringing(): Promise<Ringing[]>;
  /**
   * The recording of a call, WAV, in memory only (proposal 19 of 07/12/2026): null when 3CX has none, or not yet. It is
   * never deleted at 3CX (questions 366 and 384): the summary keeps it in memory, `call-recording` copies it (question 245).
   */
  recording(query: RecordingQuery): Promise<Uint8Array | null>;
  /**
   * Where 3CX keeps the recording of a call, relative to the folder it archives on the SFTP server of the firm, and its
   * length (12/12/2026): nothing is downloaded. Null when 3CX has none, or not yet, or names it in a way that is not a path.
   */
  recordingFile(query: RecordingQuery): Promise<{ path: string; seconds: number } | null>;
  /** The state of the extensions whose state is known; the others are left out (« Statut inconnu »). */
  presence(): Promise<Presence[]>;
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
  /** `recordings: false` in production (« Simulé »): no call has left anything to copy nor to summarize. */
  constructor(private readonly options: { recordings: boolean } = { recordings: true }) {}
  async drop(): Promise<void> {}
  async ringing(): Promise<Ringing[]> {
    return [];
  }
  async recording(): Promise<Uint8Array | null> {
    return this.options.recordings ? silentWav(2) : null;
  }
  async recordingFile({ extension, from }: RecordingQuery): Promise<{ path: string; seconds: number } | null> {
    return this.options.recordings ? { path: `${extension}/simulation-${from.getTime()}.wav`, seconds: 2 } : null;
  }
  /** No extension is known without 3CX: every colleague stays « Statut inconnu ». */
  async presence(): Promise<Presence[]> {
    return [];
  }
}

/**
 * The licence of 3CX with 4 extensions, without the Call Control API (19/12/2026): Legarec asks 3CX nothing. The call
 * leaves from the 3CX app by the `tel:` link; nothing rings in Legarec, no state of an extension is known, nothing is
 * dropped, and no recording is ever looked for. Not a simulation: no example either.
 */
export class NoApiTelephony implements Telephony {
  readonly simulated = false;
  async drop(): Promise<void> {}
  async ringing(): Promise<Ringing[]> {
    return [];
  }
  async recording(): Promise<Uint8Array | null> {
    return null;
  }
  async recordingFile(): Promise<{ path: string; seconds: number } | null> {
    return null;
  }
  async presence(): Promise<Presence[]> {
    return [];
  }
}

/** How long a WAV lasts, from its header; null when it is not one. */
export function wavSeconds(sound: Uint8Array): number | null {
  if (sound.byteLength < 44) return null;
  const view = new DataView(sound.buffer, sound.byteOffset, sound.byteLength);
  const tag = (at: number) => String.fromCharCode(...sound.subarray(at, at + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let byteRate = 0;
  for (let at = 12; at + 8 <= sound.byteLength;) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === 'fmt ' && size >= 16 && at + 20 <= sound.byteLength) byteRate = view.getUint32(at + 16, true);
    if (tag(at) === 'data') return byteRate > 0 ? Math.max(1, Math.ceil(Math.min(size, sound.byteLength - at - 8) / byteRate)) : null;
    at += 8 + size + (size % 2);
  }
  return null;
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
/** The extensions of the firm: a few dozen, far fewer than this. */
const USERS_LISTED = 200;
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
  async recording(query: RecordingQuery): Promise<Uint8Array | null> {
    const found = await this.recordingOf(query);
    if (!found) return null;
    const authorization = { authorization: `Bearer ${await this.bearer()}` };
    const sound = await this.request(`/xapi/v1/Recordings/Pbx.DownloadRecording(recId=${found.Id})`, { headers: authorization }, DOWNLOAD_TIMEOUT_MS);
    return readAtMost(sound, RECORDING_MAX_BYTES);
  }

  /**
   * Where 3CX keeps it (`RecordingUrl` of the Configuration API, a path under its folder of recordings, the same under the
   * folder of its archives on the SFTP server of the firm: checked with the firm when 3CX is connected, question 447),
   * and its length.
   */
  async recordingFile(query: RecordingQuery): Promise<{ path: string; seconds: number } | null> {
    const found = await this.recordingOf(query);
    const path = found?.RecordingUrl?.replace(/^\/+/u, '').replace(/^recordings\//u, '');
    if (!found || !path || !isArchivePath(path)) return null;
    const start = Date.parse(found.StartTime);
    const end = found.EndTime ? Date.parse(found.EndTime) : Number.NaN;
    const seconds = Number.isFinite(end) && end > start ? Math.min(86_400, Math.max(1, Math.round((end - start) / 1000))) : 1;
    return { path, seconds };
  }

  /** The latest recording of the instance that matches the extension, a number of the case and the time. */
  private async recordingOf({ extension, numbers, from, to }: RecordingQuery) {
    const wanted = new Set(numbers.map((number) => digitsOf(number).slice(-9)).filter((number) => number.length === 9));
    if (!EXTENSION.test(extension) || wanted.size === 0) return null;
    const authorization = { authorization: `Bearer ${await this.bearer()}` };
    const listed = recordingList.safeParse(
      await (await this.request(`/xapi/v1/Recordings?$orderby=StartTime%20desc&$top=${RECORDINGS_LISTED}`, { headers: authorization })).json(),
    );
    if (!listed.success) throw new TelephonyError('recordings');
    return (
      listed.data.value.find((item) => {
        const start = Date.parse(item.StartTime);
        const parties = [item.FromCallerNumber, item.ToCallerNumber].map((number) => digitsOf(number ?? '').slice(-9));
        return (
          (item.FromDn === extension || item.ToDn === extension) &&
          start >= from.getTime() &&
          start <= to.getTime() &&
          parties.some((party) => wanted.has(party))
        );
      }) ?? null
    );
  }

  /**
   * The Call Control API says who is in a call (a participant on the extension, whatever its state); the Configuration API
   * says the status each one chose in 3CX (« Disponible », « Absent », « Ne pas déranger »…) and whether a phone is
   * registered. The fields of the second are not in the public documentation of 3CX: checked with the firm when 3CX is
   * connected (question 243). Unreadable, only the calls are known; an extension without a registered phone stays unknown.
   */
  async presence(): Promise<Presence[]> {
    const busy = new Set(
      (await this.states()).flatMap((state) => (state.dn && EXTENSION.test(state.dn) && (state.participants ?? []).length > 0 ? [state.dn] : [])),
    );
    let users: z.infer<typeof userList>['value'] = [];
    try {
      const listed = userList.safeParse(
        await (
          await this.request(`/xapi/v1/Users?$select=Number,CurrentProfileName,IsRegistered&$top=${USERS_LISTED}`, {
            headers: { authorization: `Bearer ${await this.bearer()}` },
          })
        ).json(),
      );
      if (listed.success) users = listed.data.value;
    } catch (error) {
      if (!(error instanceof TelephonyError)) throw error;
    }
    const known = new Map<string, PresenceState>();
    for (const user of users) {
      if (!EXTENSION.test(user.Number) || user.IsRegistered !== true) continue;
      known.set(user.Number, stateOfProfile(user.CurrentProfileName ?? ''));
    }
    for (const extension of busy) known.set(extension, 'ON_CALL');
    return [...known].map(([extension, state]) => ({ extension, state }));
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

/**
 * The status chosen in 3CX: « Available » is free; « Out of office » and « Do not disturb » away; « Away » and the
 * custom statuses a pause, still reachable as in the mockup.
 */
function stateOfProfile(profile: string): PresenceState {
  const name = profile.trim().toLowerCase();
  if (name === 'available') return 'AVAILABLE';
  if (name === 'out of office' || name === 'do not disturb' || name === 'dnd') return 'ABSENT';
  return 'PAUSE';
}
/** What the Configuration API lists of the users: only the fields read here, the others are left. */
const userList = z.object({
  value: z.array(
    z.object({
      Number: z.string().max(20),
      CurrentProfileName: z.string().max(60).nullish(),
      IsRegistered: z.boolean().nullish(),
    }),
  ),
});

/** What the Configuration API lists of the recordings: only the fields read here, the others are left. */
const recordingList = z.object({
  value: z.array(
    z.object({
      Id: z.number().int().nonnegative(),
      StartTime: z.string().max(40),
      EndTime: z.string().max(40).nullish(),
      RecordingUrl: z.string().max(600).nullish(),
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
