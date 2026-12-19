import { afterEach, describe, expect, it, vi } from 'vitest';
import { compose } from '../src/compose';
import { readConfig } from '../src/config/config';
import { Digests } from '../src/crypto/digest';
import { Enricher } from '../src/enrich/enricher';
import type { Source } from '../src/enrich/source';
import { recordInput } from '../src/model/fields';
import { OptOutList } from '../src/optout/optout';
import { EmailSource } from '../src/sources/email/email';
import { KnownFormats } from '../src/sources/email/known-formats';
import type { SiteFacts } from '../src/sources/site/crawler';
import { openDatabase } from '../src/storage/database';
import { TEST_HASH_KEY, testVerifier, type VerifyParts } from './app';
import { FakeSmtp, type FakeSmtpOptions } from './smtp-server';

const servers: FakeSmtp[] = [];
afterEach(async () => {
  // Whatever the test did: no message was ever started.
  for (const server of servers.splice(0)) {
    expect(server.messages).toBe(0);
    await server.stop();
  }
});

const MARIE = { firstName: 'Marie', lastName: 'Dubreuil', website: 'exemple.fr' };
const page: SiteFacts = { domain: 'exemple.fr', url: 'https://exemple.fr/', title: '', sirens: [], phones: [], emails: [], people: [], address: null };

async function world(
  options: FakeSmtpOptions,
  more: { parts?: VerifyParts; published?: string[]; site?: Partial<SiteFacts>; trust?: number; unconfirmed?: boolean } = {},
) {
  const server = new FakeSmtp(options);
  await server.start();
  servers.push(server);
  const db = openDatabase(':memory:');
  const digests = new Digests(TEST_HASH_KEY);
  const optOut = new OptOutList(db, digests);
  const dns = { resolveMx: async () => [{ exchange: 'mx.exemple.net', priority: 1 }], resolve4: async () => ['93.184.216.34'], resolve6: async () => [] };
  const verifier = testVerifier(db, digests, optOut, { dns, connect: server.connector(), randomLocal: () => 'zz-random', ...more.parts });
  const personDigest = (email: string) => digests.of('site-person', email);
  const people = (more.published ?? []).map((email) => ({ digest: personDigest(email), url: 'https://exemple.fr/equipe' }));
  const crawler = { personDigest, seen: (domain: string) => (domain === 'exemple.fr' ? { ...page, people, ...more.site } : null) };
  const formats = new KnownFormats(db, digests, 180);
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const site: Source = {
    id: 'website',
    provides: ['domain', 'genericEmail'],
    applies: ({ record }) => record.website !== undefined,
    run: async (context) =>
      more.unconfirmed
        ? context.unknown('domain', false)
        : context.report('domain', { value: 'exemple.fr', method: 'siren-on-the-site', confidence: more.trust ?? 0.97, verifies: true }),
  };
  const enricher = new Enricher([[site], [new EmailSource(verifier, crawler, formats)]], optOut, logger);
  return {
    server,
    db,
    optOut,
    formats,
    logger,
    asked: () => server.commands.filter((command) => /^RCPT/iu.test(command)).map((command) => /<(.*)>/u.exec(command)?.[1]),
    email: async (record: Record<string, string> = MARIE) =>
      (await enricher.enrich(recordInput.parse(record), { overwrite: false, timeoutMs: 10_000 })).fields.email,
  };
}

describe('the address of a person', () => {
  it('is the one the server accepts, when it refuses a random one', async () => {
    const { email, asked, formats } = await world({ accepted: ['mdubreuil@exemple.fr'] });
    expect(await email()).toMatchObject({
      value: 'mdubreuil@exemple.fr',
      status: 'VERIFIED',
      confidence: 0.95,
      source: 'mail-server',
      method: 'smtp-accepted',
    });
    // The random one first, and nothing after the accepted one.
    expect(asked()).toEqual(['zz-random@exemple.fr', 'marie.dubreuil@exemple.fr', 'mdubreuil@exemple.fr']);
    expect(formats.get('exemple.fr')).toBe('pnom');
  });

  it('costs one question once the format of the domain is known, and the file holds no address', async () => {
    const { email, asked, formats, db, logger } = await world({ accepted: ['mdubreuil@exemple.fr'] });
    formats.confirm('exemple.fr', 'pnom');
    expect(await email()).toMatchObject({ value: 'mdubreuil@exemple.fr', status: 'VERIFIED' });
    expect(asked()).toEqual(['zz-random@exemple.fr', 'mdubreuil@exemple.fr']);
    const dump = JSON.stringify([
      db.prepare('SELECT * FROM email_formats').all(),
      db.prepare('SELECT * FROM smtp_probes').all(),
      logger.warn.mock.calls,
      logger.info.mock.calls,
    ]);
    for (const text of ['dubreuil', 'exemple.fr']) expect(dump).not.toContain(text);
  });

  it('read on the site of the company, asks nothing of the mail server', async () => {
    const { email, asked, formats } = await world({}, { published: ['m.dubreuil@exemple.fr'] });
    expect(await email()).toMatchObject({ value: 'm.dubreuil@exemple.fr', status: 'VERIFIED', method: 'published', sourceUrl: 'https://exemple.fr/equipe' });
    expect(asked()).toEqual([]);
    expect(formats.get('exemple.fr')).toBe('p.nom');
  });

  it('is never guessed on a server that accepts anything: candidates only', async () => {
    const { email, asked } = await world({ catchAll: true });
    const result = await email();
    expect(result).toMatchObject({ value: null, status: 'AMBIGUOUS' });
    expect(result?.candidates?.map((item) => item.value)).toEqual(['marie.dubreuil@exemple.fr', 'mdubreuil@exemple.fr', 'm.dubreuil@exemple.fr']);
    expect(asked()).toEqual(['zz-random@exemple.fr']);
  });

  it('is probable, never verified, on such a server when the colleagues write theirs that way', async () => {
    const { email, formats } = await world({ catchAll: true });
    formats.confirm('exemple.fr', 'prenom.nom');
    expect(await email()).toMatchObject({ value: 'marie.dubreuil@exemple.fr', status: 'PROBABLE', confidence: 0.7, method: 'domain-format' });
  });

  it('is not found when every one is refused', async () => {
    expect(await (await world({})).email()).toMatchObject({ value: null, status: 'NOT_FOUND', retryable: false });
  });

  it('is to be asked again after a « not now », and not after a refusal of ourselves, which stops at once', async () => {
    const later = await world({ rcpt: (address) => (address.startsWith('zz-') ? '550 5.1.1 unknown' : '451 4.7.1 greylisted') });
    expect(await later.email()).toMatchObject({ value: null, status: 'UNKNOWN', retryable: true });
    const blocked = await world({ rcpt: () => '550 5.7.1 blocked by policy' });
    expect(await blocked.email()).toMatchObject({ value: null, status: 'UNKNOWN', retryable: false });
    expect(blocked.asked()).toHaveLength(1);
  });

  it('is to be asked again when even the random address is told « not now »', async () => {
    const { email, asked } = await world({ rcpt: () => '451 4.7.1 greylisted' });
    expect(await email()).toMatchObject({ value: null, status: 'UNKNOWN', retryable: true });
    expect(asked()).toHaveLength(1);
  });

  it('is not shown from the format alone when the server did not say it accepts anything', async () => {
    const JEAN = { firstName: 'Jean-François', lastName: 'Dupont', website: 'exemple.fr' };
    const { email, formats } = await world({ rcpt: (address) => (/^(?:zz-|jean-francois)/u.test(address) ? '550 5.1.1 unknown' : '451 4.2.0 later') });
    formats.confirm('exemple.fr', 'prenom.nom');
    expect(await email(JEAN)).toMatchObject({ value: null, status: 'UNKNOWN', retryable: true });
    const off = await world({}, { parts: { settings: { smtpEnabled: false } } });
    off.formats.confirm('exemple.fr', 'prenom.nom');
    expect(await off.email()).toMatchObject({ value: null, status: 'UNKNOWN', retryable: false });
  });

  it('is not looked for on a site that names another company, and only probable on one nothing confirms', async () => {
    const other = { siren: '552100554', named: true, role: null, legal: true, url: 'https://exemple.fr/mentions' };
    const wrong = await world({ accepted: ['marie.dubreuil@exemple.fr'] }, { site: { sirens: [other] }, unconfirmed: true });
    expect(await wrong.email()).toMatchObject({ value: null, status: 'UNKNOWN', retryable: false });
    expect(wrong.server.connections).toBe(0);
    const unread = await world({ accepted: ['marie.dubreuil@exemple.fr'] }, { unconfirmed: true });
    expect(await unread.email()).toMatchObject({ status: 'PROBABLE', confidence: 0.75 });
  });

  it('is unknown with the probe off, and no server is called', async () => {
    const { email, server } = await world({ accepted: ['marie.dubreuil@exemple.fr'] }, { parts: { settings: { smtpEnabled: false } } });
    expect(await email()).toMatchObject({ value: null, status: 'UNKNOWN', retryable: false });
    expect(server.connections).toBe(0);
  });

  it('is no surer than the domain', async () => {
    const { email } = await world({ accepted: ['marie.dubreuil@exemple.fr'] }, { trust: 0.75 });
    expect(await email()).toMatchObject({ status: 'PROBABLE', confidence: 0.75 });
  });

  it('is never asked for someone who refused, whatever the spelling', async () => {
    const { email, optOut, asked } = await world({ accepted: ['marie.dubreuil@exemple.fr', 'marie@exemple.fr'] });
    optOut.add('email', 'marie.dubreuil@exemple.fr', 'k');
    expect((await email())?.value).not.toBe('marie.dubreuil@exemple.fr');
    expect(asked()).not.toContain('marie.dubreuil@exemple.fr');
    optOut.add('domain', 'exemple.fr', 'k');
    const before = asked().length;
    expect(await email()).toMatchObject({ value: null, status: 'OPTED_OUT' });
    expect(asked()).toHaveLength(before);
  });

  it('is not looked for without a name, nor at a webmail', async () => {
    const { email, server } = await world({ catchAll: true });
    expect(await email({ website: 'exemple.fr' })).toMatchObject({ status: 'NOT_FOUND' });
    expect(server.connections).toBe(0);
  });
});

describe('the address given', () => {
  const given = { email: 'marie.dubreuil@exemple.fr' };
  it.each([
    [{ accepted: ['marie.dubreuil@exemple.fr'] }, { status: 'VERIFIED', method: 'smtp-accepted' }],
    [{ accepted: [] }, { status: 'INVALID', method: 'smtp-refused' }],
    [{ catchAll: true }, { status: 'PROBABLE', confidence: 0.5, method: 'catch-all' }],
    [{ rcpt: () => '451 4.2.0 later' }, { status: 'UNKNOWN', retryable: true }],
    [{ rcpt: (address) => (address.startsWith('zz-') ? '451 4.2.0 later' : '250 ok') }, { status: 'UNKNOWN', retryable: true }],
  ] as [FakeSmtpOptions, object][])('%j', async (options, expected) => {
    expect(await (await world(options)).email(given)).toMatchObject({ value: given.email, ...expected });
  });
  it('is confirmed by the site of the company, even with the probe off', async () => {
    const off = { settings: { smtpEnabled: false } };
    expect(await (await world({}, { parts: off, published: [given.email] })).email(given)).toMatchObject({ status: 'VERIFIED', method: 'published' });
    expect(await (await world({}, { parts: off })).email(given)).toMatchObject({ status: 'UNVERIFIED' });
  });
  it('is invalid at a domain that takes no mail', async () => {
    const dns = { resolveMx: async () => [{ exchange: '', priority: 0 }], resolve4: async () => [], resolve6: async () => [] };
    expect(await (await world({}, { parts: { dns } })).email(given)).toMatchObject({ value: given.email, status: 'INVALID', method: 'no-mail-server' });
  });
});

describe('the probe of the service', () => {
  const identity = {
    resolve4: async () => ['192.0.2.10'],
    reverse: async () => ['verif.exemple.fr'],
    resolveTxt: async () => [['v=spf1 ip4:192.0.2.10 -all']],
    resolveMx: async () => [{ exchange: 'mx.exemple.net', priority: 1 }],
  };
  const start = (env: Record<string, string> = {}) => {
    const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    return { logger, ...compose(readConfig({ ENRICHMENT_HASH_KEY: TEST_HASH_KEY, ...env }), openDatabase(':memory:'), logger) };
  };
  const wanted = {
    ENRICHMENT_SMTP_CHECK: 'true',
    ENRICHMENT_SMTP_HELO_HOSTNAME: 'verif.exemple.fr',
    ENRICHMENT_SMTP_MAIL_FROM: 'v@verif.exemple.fr',
    ENRICHMENT_SMTP_ADDRESS: '192.0.2.10',
  };

  it('stays closed unless it is wanted and everything about us agrees', async () => {
    const off = start();
    await off.openSmtp(identity);
    expect(off.verifier.smtpEnabled).toBe(false);
    const wrong = start(wanted);
    expect(wrong.verifier.smtpEnabled).toBe(false);
    await wrong.openSmtp({ ...identity, reverse: async () => ['vps-1.exemple.net'] });
    expect(wrong.verifier.smtpEnabled).toBe(false);
    expect(wrong.logger.error).toHaveBeenCalledWith({ kind: 'smtp', reason: 'reverse' }, 'probe closed');
    const right = start(wanted);
    await right.openSmtp(identity);
    expect(right.verifier.smtpEnabled).toBe(true);
  });
});
