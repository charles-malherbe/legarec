import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from './logger';

const capture = () => {
  const lines: string[] = [];
  const logger = createLogger('debug', new Writable({ write: (chunk, _encoding, done) => (lines.push(String(chunk)), done()) }) as never);
  return { lines, logger };
};

describe('logger', () => {
  it('writes only the fields of its list, and only technical values', () => {
    const { lines, logger } = capture();
    logger.info(
      {
        route: '/v1/optout',
        status: 204,
        email: 'marie@exemple.fr',
        name: 'Marie Durand',
        phone: '+33612345678',
        kind: 'marie@exemple.fr',
        context: 'Marie Durand',
      },
      'request',
    );
    const written = lines.join('');
    expect(written).toContain('"route":"/v1/optout"');
    for (const value of ['marie', 'Marie', '+336', 'exemple']) expect(written).not.toContain(value);
  });

  it('describes an error by its type and stack, never by its message', () => {
    const { lines, logger } = capture();
    logger.error(new TypeError('adresse marie@exemple.fr refusée'), 'unexpected');
    const written = lines.join('');
    expect(written).toContain('TypeError');
    expect(written).not.toContain('marie');
  });

  it('replaces a message that is not a constant', () => {
    const { lines, logger } = capture();
    logger.warn({}, 'refusé pour marie@exemple.fr');
    expect(lines.join('')).not.toContain('marie');
  });
});
