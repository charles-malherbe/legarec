import { describe, expect, it } from 'vitest';
import { ConfigError, parseApiUrl, readConfig, readToken } from '../src/config';
import { FAKE_TOKEN } from './fixtures';

describe('API address', () => {
  it('defaults to the production API', () => {
    expect(parseApiUrl(undefined).toString()).toBe('https://api.legarec.fr/');
    expect(parseApiUrl('  ').toString()).toBe('https://api.legarec.fr/');
  });

  it('takes https anywhere, and plain http on the computer itself only', () => {
    expect(parseApiUrl('https://api.example.test').host).toBe('api.example.test');
    expect(parseApiUrl('http://localhost:3000').port).toBe('3000');
    expect(parseApiUrl('http://127.0.0.1:3000').hostname).toBe('127.0.0.1');
  });

  it.each(['http://api.legarec.fr', 'http://192.168.1.10:3000', 'http://localhost.evil.test', 'ftp://api.legarec.fr', 'pas une adresse'])(
    'refuses %s',
    (value) => {
      expect(() => parseApiUrl(value)).toThrow(ConfigError);
    },
  );

  it('refuses credentials and parameters in the address', () => {
    expect(() => parseApiUrl('https://a:b@api.legarec.fr')).toThrow(/identifiant/u);
    expect(() => parseApiUrl('https://api.legarec.fr/?x=1')).toThrow(ConfigError);
  });

  it('explains the refusal of http in French', () => {
    expect(() => parseApiUrl('http://api.legarec.fr')).toThrow('https est obligatoire');
  });
});

describe('token', () => {
  it('reads LEGAREC_TOKEN, trimmed', () => {
    expect(readToken({ env: { LEGAREC_TOKEN: ` ${FAKE_TOKEN}\n` } })).toBe(FAKE_TOKEN);
  });

  it('reads LEGAREC_TOKEN_FILE, with ~ for the home directory', () => {
    const read: string[] = [];
    const token = readToken({
      env: { LEGAREC_TOKEN_FILE: '~/.config/legarec/jeton-dev' },
      home: () => '/home/someone',
      readFile: (path) => {
        read.push(path);
        return `${FAKE_TOKEN}\n`;
      },
    });
    expect(token).toBe(FAKE_TOKEN);
    expect(read).toEqual(['/home/someone/.config/legarec/jeton-dev']);
  });

  it('says so when no token is given', () => {
    expect(() => readToken({ env: {} })).toThrow(/Mon compte › Sécurité et connexion › Claude \(MCP\)/u);
  });

  it('refuses an unreadable file without quoting its path', () => {
    const attempt = () =>
      readToken({
        env: { LEGAREC_TOKEN_FILE: '/secret/place/jeton' },
        readFile: () => {
          throw new Error('ENOENT /secret/place/jeton');
        },
      });
    expect(attempt).toThrow(ConfigError);
    expect(attempt).not.toThrow(/secret\/place/u);
  });

  it.each([
    ['too short', 'lgp_abc'],
    ['wrong prefix', `lgx_${'a'.repeat(43)}`],
    ['one character too many', `lgp_${'a'.repeat(44)}`],
    ['forbidden character', `lgp_${'a'.repeat(42)}=`],
    ['a session cookie', 'eyJhbGciOiJIUzI1NiJ9.e30.abc'],
  ])('refuses a token with the wrong format (%s), without quoting it', (_, token) => {
    let message = '';
    try {
      readToken({ env: { LEGAREC_TOKEN: token } });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/^Jeton mal formé/u);
    expect(message).not.toContain(token);
  });

  it('builds the whole configuration', () => {
    const config = readConfig({ env: { LEGAREC_API_URL: 'http://localhost:3000', LEGAREC_TOKEN: FAKE_TOKEN } });
    expect(config.apiUrl.origin).toBe('http://localhost:3000');
    expect(config.token).toBe(FAKE_TOKEN);
  });
});
