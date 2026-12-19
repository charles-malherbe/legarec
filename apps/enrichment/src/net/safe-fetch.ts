import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { isPublicAddress } from './addresses';

export type BlockReason = 'scheme' | 'credentials' | 'port' | 'private-address' | 'unresolved' | 'too-many-redirects';

/** The destination is refused before any byte leaves. The reason is a code, never the URL: it may name a person. */
export class BlockedDestination extends Error {
  override readonly name = 'BlockedDestination';
  constructor(readonly reason: BlockReason) {
    super(`Blocked destination: ${reason}`);
  }
}
export class ResponseTooLarge extends Error {
  override readonly name = 'ResponseTooLarge';
}
export class FetchTimeout extends Error {
  override readonly name = 'FetchTimeout';
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}
/** Every address of a name; the real resolver, or a fake in the tests. */
export type Resolve = (host: string) => Promise<ResolvedAddress[]>;

export interface Hop {
  url: URL;
  /** The vetted address the connection must reach: the transport never resolves the name again. */
  address: ResolvedAddress;
  method: string;
  headers: Record<string, string>;
  body: Buffer | undefined;
  timeoutMs: number;
  maxBytes: number;
  signal: AbortSignal | undefined;
}
export interface HopAnswer {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
  /** True when the body was cut at `maxBytes` (only with `truncate`). */
  truncated: boolean;
}
export type Transport = (hop: Hop) => Promise<HopAnswer>;

export interface SafeFetchOptions {
  method?: 'GET' | 'HEAD' | 'POST' | 'PATCH';
  headers?: Record<string, string>;
  body?: Buffer | string;
  /** Total time of one hop, connection included. */
  timeoutMs?: number;
  /** Gives up the request at once. */
  signal?: AbortSignal;
  /** The most bytes of a body read; past it, ResponseTooLarge, or a cut body with `truncate`. */
  maxBytes?: number;
  truncate?: boolean;
  /** 0: a redirect is answered as it is, never followed (webhooks). */
  maxRedirects?: number;
  /** Ports allowed besides those of the scheme (80, 443). */
  ports?: number[];
  resolve?: Resolve;
  transport?: Transport;
}
export interface SafeAnswer extends HopAnswer {
  /** The URL that answered, after the redirects. */
  url: URL;
}

export const systemResolve: Resolve = async (host) =>
  (await dnsLookup(host, { all: true, verbatim: true })).map(({ address, family }) => ({ address, family: family === 6 ? 6 : 4 }));

/**
 * Where a URL may lead: the scheme, the credentials, the port, then every address of its name. All of them must be public:
 * one private address among public ones is enough to refuse (a name that answers both is a trap). Returns the address to
 * connect to.
 */
export async function vetUrl(url: URL, options: { ports?: number[]; resolve?: Resolve } = {}): Promise<ResolvedAddress> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new BlockedDestination('scheme');
  if (url.username || url.password) throw new BlockedDestination('credentials');
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  if (![80, 443, ...(options.ports ?? [])].includes(port)) throw new BlockedDestination('port');
  const host = url.hostname.replace(/^\[|\]$/gu, '');
  const literal = isIP(host);
  if (literal) {
    if (!isPublicAddress(host)) throw new BlockedDestination('private-address');
    return { address: host, family: literal === 6 ? 6 : 4 };
  }
  let addresses: ResolvedAddress[];
  try {
    addresses = await (options.resolve ?? systemResolve)(host);
  } catch {
    throw new BlockedDestination('unresolved');
  }
  if (!addresses.length) throw new BlockedDestination('unresolved');
  if (addresses.some((item) => !isPublicAddress(item.address))) throw new BlockedDestination('private-address');
  return addresses.find((item) => item.family === 4) ?? (addresses[0] as ResolvedAddress);
}

/** The lookup given to Node: it hands over the vetted address, and refuses anything else, whatever the name. */
export function pinnedLookup(address: ResolvedAddress): LookupFunction {
  return (_host, options, callback) => {
    if (!isPublicAddress(address.address)) {
      callback(new BlockedDestination('private-address'), '', 0);
      return;
    }
    if ((options as { all?: boolean }).all) (callback as unknown as (error: null, list: { address: string; family: number }[]) => void)(null, [address]);
    else callback(null, address.address, address.family);
  };
}

/** The real transport: Node's HTTP client, connected to the vetted address only, the name kept for TLS and Host. */
export const nodeTransport: Transport = (hop) =>
  new Promise((resolve, reject) => {
    const request = (hop.url.protocol === 'https:' ? httpsRequest : httpRequest)(
      hop.url,
      {
        method: hop.method,
        headers: hop.headers,
        lookup: pinnedLookup(hop.address),
        // A socket of its own each time: a pooled one could have been opened for another address.
        agent: false,
        // A literal address is not a server name.
        servername: isIP(hop.url.hostname.replace(/^\[|\]$/gu, '')) ? undefined : hop.url.hostname,
        timeout: hop.timeoutMs,
        signal: hop.signal,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        response.on('data', (chunk: Buffer) => {
          if (truncated) return;
          size += chunk.length;
          if (size > hop.maxBytes) {
            truncated = true;
            chunks.push(chunk.subarray(0, chunk.length - (size - hop.maxBytes)));
            response.destroy();
            resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks), truncated: true });
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks), truncated: false }));
        response.on('error', reject);
      },
    );
    // The address the socket really reached is checked too: nothing private, even by a road nobody thought of.
    request.on('socket', (socket) =>
      socket.once('connect', () => {
        if (!socket.remoteAddress || !isPublicAddress(socket.remoteAddress)) request.destroy(new BlockedDestination('private-address'));
      }),
    );
    const timer = setTimeout(() => request.destroy(new FetchTimeout()), hop.timeoutMs);
    request.on('close', () => clearTimeout(timer));
    request.on('timeout', () => request.destroy(new FetchTimeout()));
    request.on('error', reject);
    request.end(hop.body);
  });

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/**
 * Every outgoing HTTP request of the service (crawl, registers, webhooks) goes through here: the URL and every redirect are
 * vetted, the connection reaches the vetted address only, the body read is bounded, and so is the time.
 */
export async function safeFetch(input: string | URL, options: SafeFetchOptions = {}): Promise<SafeAnswer> {
  let url = new URL(input);
  let method: string = options.method ?? 'GET';
  let body = typeof options.body === 'string' ? Buffer.from(options.body) : options.body;
  const maxRedirects = options.maxRedirects ?? 5;
  const transport = options.transport ?? nodeTransport;
  for (let hops = 0; ; hops += 1) {
    options.signal?.throwIfAborted();
    const address = await vetUrl(url, options);
    const headers = { 'Accept-Encoding': 'identity', ...options.headers };
    const answer = await transport({
      url,
      address,
      method,
      headers,
      body,
      timeoutMs: options.timeoutMs ?? 10_000,
      maxBytes: options.maxBytes ?? 2 * 1024 * 1024,
      signal: options.signal,
    });
    if (answer.truncated && !options.truncate) throw new ResponseTooLarge();
    const location = answer.headers.location;
    if (!REDIRECTS.has(answer.status) || typeof location !== 'string' || maxRedirects === 0) return { ...answer, url };
    if (hops >= maxRedirects) throw new BlockedDestination('too-many-redirects');
    url = new URL(location, url);
    if (answer.status === 303 || ((answer.status === 301 || answer.status === 302) && method === 'POST')) {
      method = 'GET';
      body = undefined;
    }
  }
}
