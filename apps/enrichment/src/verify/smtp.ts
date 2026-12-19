import { connect as connectTcp, isIP, type Socket } from 'node:net';
import { connect as connectTls, type TLSSocket } from 'node:tls';
import { isPublicAddress } from '../net/addresses';
import type { DnsClient } from './dns';

/** A reply of the server: its code, its enhanced code (RFC 3463) when it gives one, and its text, lines joined. */
export interface Reply {
  code: number;
  enhanced: string | null;
  text: string;
}

/** Raised before writing anything that would start a message: this code never sends mail. */
export class ForbiddenCommand extends Error {
  override readonly name = 'ForbiddenCommand';
}

/** A command that would start the content of a message (DATA, or BDAT of RFC 3030): refused here, whatever happens. */
const STARTS_A_MESSAGE = /^\s*(DATA|BDAT)\b/iu;

/** How a connection to a mail host is opened: by its name, to an address checked first. */
export type Connector = (host: string, port: number, timeoutMs: number) => Promise<Socket>;

/**
 * The connector of production: the address of the host is resolved here and must be a public one (no private, loopback or
 * reserved range, src/net/addresses.ts), and the socket is opened to that very address, so that DNS cannot change it in
 * between. IPv4 first, then IPv6.
 */
export function publicConnector(dns: DnsClient): Connector {
  return async (host, port, timeoutMs) => {
    const candidates = isIP(host) ? [host] : [...(await dns.resolve4(host).catch(() => [])), ...(await dns.resolve6(host).catch(() => []))];
    const address = candidates.find(isPublicAddress);
    if (!address) throw new Error('no public address');
    return openSocket(address, port, timeoutMs);
  };
}

/** A plain TCP connection, failing after `timeoutMs`. */
export function openSocket(address: string, port: number, timeoutMs: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connectTcp({ host: address, port });
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('connect timeout'));
    }, timeoutMs);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

/** A reply is a few lines: a server that says more, or never ends, is left there. */
const LINES_MAX = 100;
const BYTES_MAX = 64 * 1024;
/** A whole conversation lasts at most this many times the time given to one step. */
const STEPS_MAX = 6;

/** One SMTP conversation: replies read line by line, every command checked before it is written. */
class Session {
  private buffer = '';
  private lines: string[] = [];
  private waiting: ((line: string | Error) => void) | null = null;
  private failure: Error | null = null;

  constructor(
    private socket: Socket | TLSSocket,
    private readonly timeoutMs: number,
  ) {
    this.listen(socket);
  }

  private listen(socket: Socket | TLSSocket): void {
    socket.setEncoding('latin1');
    socket.on('data', (chunk: string) => {
      this.buffer += chunk;
      if (this.buffer.length > BYTES_MAX || this.lines.length > LINES_MAX) return void this.abort();
      let end: number;
      while ((end = this.buffer.indexOf('\n')) >= 0) {
        this.push(this.buffer.slice(0, end).replace(/\r$/u, ''));
        this.buffer = this.buffer.slice(end + 1);
      }
    });
    const fail = (error: Error) => {
      this.failure ??= error;
      const waiting = this.waiting;
      this.waiting = null;
      waiting?.(this.failure);
    };
    socket.on('error', fail);
    socket.on('close', () => fail(new Error('connection closed')));
  }

  /** Out of time, or flooded: nothing more is read. */
  abort(): void {
    this.buffer = '';
    this.lines = [];
    this.socket.destroy(new Error('conversation aborted'));
  }

  private push(line: string): void {
    const waiting = this.waiting;
    if (waiting) {
      this.waiting = null;
      waiting(line);
    } else this.lines.push(line);
  }

  private nextLine(): Promise<string> {
    const line = this.lines.shift();
    if (line !== undefined) return Promise.resolve(line);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting = null;
        reject(new Error('reply timeout'));
      }, this.timeoutMs);
      this.waiting = (value) => {
        clearTimeout(timer);
        if (value instanceof Error) reject(value);
        else resolve(value);
      };
    });
  }

  /** A whole reply, its continuation lines (« 250-… ») included. */
  async reply(): Promise<Reply> {
    const texts: string[] = [];
    while (texts.length < LINES_MAX) {
      const line = await this.nextLine();
      const match = /^(\d{3})([ -]?)(.*)$/u.exec(line);
      if (!match) throw new Error('not an SMTP reply');
      texts.push(match[3] ?? '');
      if (match[2] !== '-') {
        const text = texts.join(' ').trim();
        return { code: Number(match[1]), enhanced: /^([245]\.\d{1,3}\.\d{1,3})\b/u.exec(text)?.[1] ?? null, text };
      }
    }
    throw new Error('reply too long');
  }

  /** Writes a command, then reads its reply. DATA and BDAT never leave. */
  async command(line: string): Promise<Reply> {
    if (STARTS_A_MESSAGE.test(line) || /[\r\n]/u.test(line)) throw new ForbiddenCommand('refused command');
    this.socket.write(`${line}\r\n`);
    return this.reply();
  }

  /** STARTTLS accepted: the same connection, now ciphered. The certificate is not checked: nothing secret is said here. */
  async upgrade(servername: string): Promise<void> {
    const plain = this.socket;
    plain.removeAllListeners('data');
    plain.removeAllListeners('error');
    plain.removeAllListeners('close');
    const secure = await new Promise<TLSSocket>((resolve, reject) => {
      const tls = connectTls({ socket: plain, servername: isIP(servername) ? undefined : servername, rejectUnauthorized: false, minVersion: 'TLSv1.2' });
      const timer = setTimeout(() => {
        tls.destroy();
        reject(new Error('tls timeout'));
      }, this.timeoutMs);
      tls.once('secureConnect', () => {
        clearTimeout(timer);
        resolve(tls);
      });
      tls.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    this.socket = secure;
    this.buffer = '';
    this.lines = [];
    this.failure = null;
    this.listen(secure);
  }

  /** QUIT, a short wait for its reply, and the connection closed whatever happens. */
  async close(): Promise<void> {
    try {
      if (!this.failure) {
        this.socket.write('QUIT\r\n');
        await Promise.race([this.reply(), new Promise((resolve) => setTimeout(resolve, Math.min(this.timeoutMs, 2000)))]);
      }
    } catch {
      // Already gone: nothing more to say.
    } finally {
      this.socket.destroy();
    }
  }
}

export interface ProbeOptions {
  port: number;
  timeoutMs: number;
  helo: string;
  mailFrom: string;
  connect: Connector;
  /**
   * The next address to ask with RCPT TO, given the replies so far; null ends the conversation. Asked once before the first
   * RCPT, then after each reply.
   */
  next: (replies: readonly { address: string; reply: Reply }[]) => string | null;
}

/** How a conversation with one host ended. */
export type ProbeOutcome =
  /** Connection refused, timeout, a reply that is not SMTP: the next host may be tried. */
  | { kind: 'unreachable' }
  /** The server would not talk (greeting or EHLO/HELO refused). */
  | { kind: 'refused'; reply: Reply }
  /** MAIL FROM refused: our sender or our address is at stake, not the recipient. */
  | { kind: 'sender-refused'; reply: Reply }
  /** The replies to each RCPT TO, in order. */
  | { kind: 'replies'; replies: { address: string; reply: Reply }[] };

const ok = (reply: Reply) => reply.code >= 200 && reply.code < 300;

/**
 * One conversation with one mail host: greeting, EHLO (HELO if refused), STARTTLS when offered (a failure is tolerated: the
 * conversation starts again in clear), MAIL FROM, then RCPT TO as long as `next` gives an address, then QUIT. Never DATA:
 * the session stops after RCPT TO, and the command itself is refused by the code.
 */
export async function probeHost(host: string, options: ProbeOptions, tls = true): Promise<ProbeOutcome> {
  let session: Session;
  try {
    session = new Session(await options.connect(host, options.port, options.timeoutMs), options.timeoutMs);
  } catch {
    return { kind: 'unreachable' };
  }
  const deadline = setTimeout(() => session.abort(), options.timeoutMs * STEPS_MAX);
  try {
    const greeting = await session.reply();
    if (!ok(greeting)) return { kind: 'refused', reply: greeting };
    let hello = await session.command(`EHLO ${options.helo}`);
    if (!ok(hello)) {
      hello = await session.command(`HELO ${options.helo}`);
      if (!ok(hello)) return { kind: 'refused', reply: hello };
    } else if (tls && /\bSTARTTLS\b/iu.test(hello.text)) {
      const answer = await session.command('STARTTLS');
      if (ok(answer)) {
        try {
          await session.upgrade(host);
        } catch {
          await session.close();
          return probeHost(host, options, false);
        }
        hello = await session.command(`EHLO ${options.helo}`);
        if (!ok(hello)) return { kind: 'refused', reply: hello };
      }
    }
    const from = await session.command(`MAIL FROM:<${options.mailFrom}>`);
    if (!ok(from)) return { kind: 'sender-refused', reply: from };
    const replies: { address: string; reply: Reply }[] = [];
    for (let address = options.next(replies); address !== null; address = options.next(replies)) {
      replies.push({ address, reply: await session.command(`RCPT TO:<${address}>`) });
    }
    return { kind: 'replies', replies };
  } catch (error) {
    if (error instanceof ForbiddenCommand) throw error;
    return { kind: 'unreachable' };
  } finally {
    clearTimeout(deadline);
    await session.close();
  }
}
