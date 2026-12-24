import { randomUUID } from 'expo-crypto';
import type { Sent } from '../lib/client';

/**
 * What the simulated server of the web portal uses of MSW, for a phone: MSW itself asks for things that only a browser has
 * (service worker, web socket). metro.config.cjs puts this in its place, in the demonstration alone.
 */
type Method = 'GET' | 'POST' | 'PUT' | 'DELETE' | null;
type Body = string | Uint8Array | null;
type Init = { status?: number; headers?: Record<string, string> };

// The simulation draws its identifiers from the browser's generator; nothing here is secret.
globalThis.crypto ??= {} as Crypto;
globalThis.crypto.randomUUID ??= randomUUID as Crypto['randomUUID'];
globalThis.crypto.getRandomValues ??= ((bytes: Uint8Array) => bytes.map(() => Math.floor(Math.random() * 256))) as Crypto['getRandomValues'];

class Names {
  private readonly values: Map<string, string>;
  constructor(init: Record<string, string> = {}) {
    this.values = new Map(Object.entries(init).map(([name, value]) => [name.toLowerCase(), value]));
  }
  get = (name: string) => this.values.get(name.toLowerCase()) ?? null;
}
export class HttpResponse {
  readonly status: number;
  readonly ok: boolean;
  readonly headers: Names;
  constructor(
    private readonly body: Body = null,
    init: Init = {},
  ) {
    this.status = init.status ?? 200;
    this.ok = this.status < 300;
    this.headers = new Names(init.headers);
  }
  static json = (value: unknown, init?: Init) => new HttpResponse(JSON.stringify(value), init);
  text = async () => (typeof this.body === 'string' ? this.body : '');
  arrayBuffer = async () =>
    (typeof this.body === 'string' ? Uint8Array.from(this.body, (char) => char.charCodeAt(0)) : (this.body ?? new Uint8Array()).slice()).buffer;
}
class DemoRequest {
  readonly headers: Names;
  constructor(
    readonly url: string,
    readonly method: string,
    private readonly init: Sent,
  ) {
    this.headers = new Names(init.headers);
  }
  text = async () => (typeof this.init.body === 'object' ? new TextDecoder().decode(this.init.body) : (this.init.body ?? ''));
  json = async (): Promise<unknown> => JSON.parse((await this.text()) || 'null');
  arrayBuffer = async () => (typeof this.init.body === 'object' ? this.init.body.slice().buffer : new ArrayBuffer(0));
  clone = () => this;
}
type Resolver = (info: { request: DemoRequest; params: Record<string, string> }) => HttpResponse | undefined | Promise<HttpResponse | undefined>;
export interface HttpHandler {
  method: Method;
  path: RegExp;
  resolve: Resolver;
}

const on =
  (method: Method) =>
  (path: string, resolve: Resolver): HttpHandler => ({
    method,
    // « /api/cases/:id »: each name takes one segment; « * » takes the rest.
    path: new RegExp(`^${path.replace(/:(\w+)/gu, '(?<$1>[^/]+)').replace(/\*/gu, '.*')}$`, 'u'),
    resolve,
  });
export const http = { all: on(null), get: on('GET'), post: on('POST'), put: on('PUT'), delete: on('DELETE') };

const ORIGIN = 'https://demo.legarec.invalid';
/** The first handler that answers, in their order. */
export async function answer(handlers: HttpHandler[], path: string, init: Sent): Promise<HttpResponse> {
  const request = new DemoRequest(ORIGIN + path, init.method, init);
  const pathname = path.split('?')[0]!;
  for (const handler of handlers) {
    if (handler.method !== null && handler.method !== init.method) continue;
    const found = handler.path.exec(pathname);
    if (!found) continue;
    const params = Object.fromEntries(Object.entries(found.groups ?? {}).map(([name, value]) => [name, decodeURIComponent(value)]));
    const response = await handler.resolve({ request, params });
    if (response) return response;
  }
  return HttpResponse.json({ code: 'NOT_FOUND' }, { status: 404 });
}
