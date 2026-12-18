import type { LoggerService } from '@nestjs/common';
import { pino, type DestinationStream } from 'pino';

type Level = 'debug' | 'info' | 'warn' | 'error';
/** The whole surface of the log: nothing to derive, bind or format. */
export type AppLogger = Record<Level, (first: Record<string, unknown> | Error | string, message?: string) => void>;
export const LOGGER = Symbol('LOGGER');

/**
 * The only fields ever written: technical facts. Anything else, at any depth, is left out: an e-mail, a name, a phone number
 * or a domain can never reach the log, even by mistake, since nothing outside this list is written at all.
 */
const ALLOWED = new Set([
  'requestId',
  'method',
  'route',
  'status',
  'ms',
  'key',
  'errorType',
  'stack',
  'context',
  'port',
  'environment',
  'kind',
  'count',
  'removed',
  'reason',
  'source',
]);
/** Words, paths of our own code, numbers: nothing with an « @ », a space, a « + » or a dot followed by a word. */
const TECHNICAL = /^[A-Za-z0-9_:/*-]{0,120}$/u;

function technical(name: string, value: unknown): unknown {
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value !== 'string') return undefined;
  if (name === 'stack')
    return value
      .split('\n')
      .filter((line) => /^\s+at /u.test(line))
      .join('\n');
  return TECHNICAL.test(value) ? value : undefined;
}

function keep(fields: Record<string, unknown>): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (value instanceof Error) {
      kept.errorType = technical('errorType', value.name);
      kept.stack = technical('stack', value.stack);
    } else if (ALLOWED.has(name)) kept[name] = technical(name, value);
  }
  return kept;
}

export function createLogger(level: string, destination?: DestinationStream): AppLogger {
  const logger = pino({ level, base: undefined, timestamp: () => `,"time":"${new Date().toISOString()}"` }, destination as DestinationStream);
  // An error is described by its type and where it was thrown, never by its message: it may quote what was sent.
  const write = (name: Level) => (first: Record<string, unknown> | Error | string, message?: string) => {
    if (typeof first === 'string') logger[name]({}, TECHNICAL.test(first.replaceAll(' ', '_')) ? first : 'event');
    else
      logger[name](first instanceof Error ? keep({ error: first }) : keep(first), message && TECHNICAL.test(message.replaceAll(' ', '_')) ? message : 'event');
  };
  return { debug: write('debug'), info: write('info'), warn: write('warn'), error: write('error') };
}

/** Sends the messages of NestJS itself to the same log: where they come from, never what they quote. */
export class NestLogger implements LoggerService {
  constructor(private readonly logger: AppLogger) {}
  private write(level: Level, rest: unknown[]) {
    this.logger[level]({ context: rest.findLast((item) => typeof item === 'string' && TECHNICAL.test(item)) }, 'framework');
  }
  log(_message: unknown, ...rest: unknown[]) {
    this.write('debug', rest);
  }
  error(_message: unknown, ...rest: unknown[]) {
    this.write('error', rest);
  }
  warn(_message: unknown, ...rest: unknown[]) {
    this.write('warn', rest);
  }
  debug(_message: unknown, ...rest: unknown[]) {
    this.write('debug', rest);
  }
  verbose(_message: unknown, ...rest: unknown[]) {
    this.write('debug', rest);
  }
}
