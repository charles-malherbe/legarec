import { createServer, type Server, type Socket } from 'node:net';
import { openSocket, type Connector } from '../src/verify/smtp';

export interface FakeSmtpOptions {
  /** The reply to RCPT TO of an address; by default 250 for `accepted`, 550 for the others. */
  rcpt?: (address: string) => string;
  /** Every address accepted: a catch-all server. */
  catchAll?: boolean;
  /** Addresses accepted when not a catch-all. */
  accepted?: string[];
  greeting?: string;
  mailFrom?: string;
  /** Offers STARTTLS, answers 220, then drops the connection: a TLS that fails. */
  brokenStartTls?: boolean;
}

/**
 * A mail server of the tests, on the loopback: it speaks enough SMTP for a probe, records every command, and counts a DATA
 * or a BDAT as a fault: the tests check `messages` is still 0.
 */
export class FakeSmtp {
  readonly commands: string[] = [];
  /** DATA or BDAT received: must stay 0. */
  messages = 0;
  connections = 0;
  private readonly server: Server;
  private readonly sockets = new Set<Socket>();

  constructor(private readonly options: FakeSmtpOptions = {}) {
    this.server = createServer((socket) => this.serve(socket));
  }

  async start(): Promise<number> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return (this.server.address() as { port: number }).port;
  }

  /** Every host name leads to this server. */
  connector(): Connector {
    const { port } = this.server.address() as { port: number };
    return (_host, _port, timeoutMs) => openSocket('127.0.0.1', port, timeoutMs);
  }

  rcpts(): string[] {
    return this.commands.filter((command) => command.startsWith('RCPT TO:')).map((command) => command.slice(9, -1));
  }

  async stop(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private serve(socket: Socket): void {
    this.connections += 1;
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => {});
    socket.setEncoding('latin1');
    const say = (line: string) => socket.write(`${line}\r\n`);
    say(this.options.greeting ?? '220 mx.test.invalid ESMTP');
    let buffer = '';
    let tlsTried = false;
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      let end: number;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        this.commands.push(line);
        const verb = line.split(/[ :]/u)[0]?.toUpperCase() ?? '';
        if (verb === 'DATA' || verb === 'BDAT') {
          this.messages += 1;
          say('354 go ahead');
        } else if (verb === 'EHLO') {
          if (this.options.brokenStartTls && !tlsTried) say('250-mx.test.invalid\r\n250-STARTTLS\r\n250 SIZE 10240000');
          else say('250-mx.test.invalid\r\n250 SIZE 10240000');
        } else if (verb === 'HELO') say('250 mx.test.invalid');
        else if (verb === 'STARTTLS') {
          tlsTried = true;
          say('220 ready');
          setTimeout(() => socket.end('not tls at all\r\n'), 5);
        } else if (verb === 'MAIL') say(this.options.mailFrom ?? '250 2.1.0 ok');
        else if (verb === 'RCPT') {
          const address = /<([^>]*)>/u.exec(line)?.[1] ?? '';
          say(
            this.options.rcpt?.(address) ??
              (this.options.catchAll || this.options.accepted?.includes(address.toLowerCase()) ? '250 2.1.5 ok' : '550 5.1.1 no such user'),
          );
        } else if (verb === 'RSET' || verb === 'NOOP') say('250 ok');
        else if (verb === 'QUIT') {
          say('221 bye');
          socket.end();
        } else say('502 5.5.2 command not recognized');
      }
    });
  }
}
