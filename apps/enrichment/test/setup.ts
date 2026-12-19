import 'reflect-metadata';
import dns from 'node:dns';
import { Socket } from 'node:net';
import { syncBuiltinESMExports } from 'node:module';

/**
 * No test of the service reaches the network: only the loopback, for the servers the tests start themselves. Anything else
 * (a socket, a DNS lookup, a fetch) throws at once, so that a forgotten fake fails loudly instead of calling the world.
 * The integration tests (`*.integration.test.ts`) run in their own project, without this file.
 */
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+|localhost)$/u;

export class NetworkBlocked extends Error {
  override readonly name = 'NetworkBlocked';
}

const connect = Socket.prototype.connect;
Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
  const [first] = args;
  const options = (Array.isArray(first) ? first[0] : typeof first === 'object' && first !== null ? first : { port: first, host: args[1] }) as {
    host?: unknown;
    path?: unknown;
  };
  const host = typeof options.host === 'string' ? options.host : 'localhost';
  if (options.path === undefined && !LOOPBACK.test(host)) throw new NetworkBlocked('network blocked in tests');
  return (connect as (...rest: unknown[]) => Socket).apply(this, args);
} as typeof Socket.prototype.connect;

const refuse = () => {
  throw new NetworkBlocked('DNS blocked in tests');
};
// Listening on 127.0.0.1 asks the lookup too: the loopback alone passes.
const lookup = dns.lookup;
const lookupPromise = dns.promises.lookup;
dns.lookup = ((host: string, ...rest: unknown[]) =>
  LOOPBACK.test(host) ? (lookup as (...args: unknown[]) => unknown)(host, ...rest) : refuse()) as unknown as typeof dns.lookup;
dns.promises.lookup = ((host: string, ...rest: unknown[]) =>
  LOOPBACK.test(host) ? (lookupPromise as (...args: unknown[]) => unknown)(host, ...rest) : refuse()) as unknown as typeof dns.promises.lookup;
dns.resolve = refuse as unknown as typeof dns.resolve;
dns.promises.resolve = refuse as unknown as typeof dns.promises.resolve;
for (const method of ['resolve', 'resolve4', 'resolve6', 'resolveMx', 'resolveTxt', 'resolveAny', 'resolveNs', 'reverse'] as const) {
  dns.Resolver.prototype[method] = refuse as never;
  dns.promises.Resolver.prototype[method] = refuse as never;
}
syncBuiltinESMExports();

const realFetch = globalThis.fetch;
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  if (!LOOPBACK.test(url.hostname.replace(/^\[|\]$/gu, ''))) throw new NetworkBlocked('fetch blocked in tests');
  return realFetch(input, init);
}) as typeof fetch;
