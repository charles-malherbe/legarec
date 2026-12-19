import { createServer, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { Digests } from '../src/crypto/digest';
import { OptOutList } from '../src/optout/optout';
import { openDatabase } from '../src/storage/database';
import { MailDns, type DnsClient } from '../src/verify/dns';
import { DailyProbes, Semaphore } from '../src/verify/limits';
import { DisposableDomains, isRole, suggestDomain } from '../src/verify/lists';
import { similarity } from '../src/verify/similarity';
import { ForbiddenCommand, openSocket, probeHost } from '../src/verify/smtp';
import { parseAddress } from '../src/verify/syntax';
import { Verifier, scoreOf } from '../src/verify/verifier';
import { TEST_HASH_KEY, TEST_SMTP, testVerifier, type VerifyParts } from './app';
import { FakeSmtp, type FakeSmtpOptions } from './smtp-server';

const failure = (code: string) => Object.assign(new Error(code), { code });

/** A DNS of the tests: MX and addresses per domain; a domain not listed is NXDOMAIN; `broken`: the resolver fails. */
function fakeDns(zones: Record<string, { mx?: { exchange: string; priority: number }[]; a?: string[]; timeout?: boolean }>, broken = false) {
  const asked: string[] = [];
  const zone = (domain: string) => {
    if (broken) throw failure('ENOTFOUND');
    const found = zones[domain];
    if (!found) throw failure('ENOTFOUND');
    if (found.timeout) throw failure('ETIMEOUT');
    return found;
  };
  const dns: DnsClient = {
    resolveMx: async (domain) => {
      asked.push(`MX ${domain}`);
      if (domain === 'gmail.com' && !broken) return [{ exchange: 'gmail-smtp-in.l.google.com', priority: 5 }];
      const found = zone(domain);
      if (!found.mx?.length) throw failure('ENODATA');
      return found.mx;
    },
    resolve4: async (domain) => {
      const found = zone(domain);
      if (!found.a?.length) throw failure('ENODATA');
      return found.a;
    },
    resolve6: async (domain) => {
      zone(domain);
      throw failure('ENODATA');
    },
  };
  return { dns, asked };
}

const MX = {
  mx: [
    { exchange: 'mx2.exemple.fr', priority: 20 },
    { exchange: 'mx1.exemple.fr', priority: 10 },
  ],
};

const servers: FakeSmtp[] = [];
afterEach(async () => {
  // Never a message: the conversations stop after RCPT TO.
  for (const server of servers.splice(0)) {
    expect(server.messages).toBe(0);
    await server.stop();
  }
});

async function setUp(options: { smtp?: FakeSmtpOptions; zones?: Parameters<typeof fakeDns>[0]; broken?: boolean; parts?: VerifyParts } = {}) {
  const db = openDatabase(':memory:');
  const digests = new Digests(TEST_HASH_KEY);
  const optOut = new OptOutList(db, digests);
  const server = new FakeSmtp(options.smtp);
  servers.push(server);
  await server.start();
  const { dns, asked } = fakeDns(options.zones ?? { 'exemple.fr': MX }, options.broken);
  const verifier = testVerifier(db, digests, optOut, { dns, connect: server.connector(), randomLocal: () => 'zz-random0123456789', ...options.parts });
  return { verifier, server, asked, optOut, db, digests };
}

describe('syntax and flags', () => {
  it('parses an address by RFC 5322, its domain in lower case and in punycode', () => {
    expect(parseAddress(' Jean.Dupont@Exemple.FR ')).toEqual({ normalized: 'Jean.Dupont@exemple.fr', local: 'Jean.Dupont', domain: 'exemple.fr' });
    expect(parseAddress('contact@café.fr')?.domain).toBe('xn--caf-dma.fr');
    expect(parseAddress('"jean dupont"@exemple.fr')?.local).toBe('"jean dupont"');
    for (const wrong of [
      'jean',
      'jean@',
      '@exemple.fr',
      'jean@@exemple.fr',
      'jean..dupont@exemple.fr',
      'jean@exemple',
      'Jean <jean@exemple.fr>',
      'jean(commentaire)@exemple.fr',
      'jean dupont@exemple.fr',
      'jean@[192.0.2.1]',
      `${'a'.repeat(65)}@exemple.fr`,
    ])
      expect(parseAddress(wrong), wrong).toBeNull();
  });

  it('tells a role (before a « + »), a typing error of a free mailbox and a throwaway domain', () => {
    expect(isRole('Support+fr')).toBe(true);
    expect(isRole('jean.dupont')).toBe(false);
    expect(similarity('gmial.com', 'gmail.com')).toBeGreaterThan(0.82);
    expect(suggestDomain('gmial.com')).toBe('gmail.com');
    expect(suggestDomain('hotmial.fr')).toBe('hotmail.fr');
    expect(suggestDomain('gmail.com')).toBeNull();
    expect(suggestDomain('legarec.fr')).toBeNull();
    expect(DisposableDomains.load(null).has('mail.yopmail.com')).toBe(true);
  });

  it('scores 95, 55, 40 or 0, less 30, 10 and 20, between 0 and 100', () => {
    expect(scoreOf('deliverable', { disposable: false, role: false, suggestion: null })).toBe(95);
    expect(scoreOf('deliverable', { disposable: false, role: true, suggestion: 'gmail.com' })).toBe(65);
    expect(scoreOf('risky', { disposable: true, role: true, suggestion: 'gmail.com' })).toBe(0);
    expect(scoreOf('undeliverable', { disposable: false, role: false, suggestion: null })).toBe(0);
  });
});

describe('verification', () => {
  it('says an address that is not one undeliverable, without asking anything', async () => {
    const { verifier, asked } = await setUp();
    const result = await verifier.verify('jean.dupont@');
    expect(result).toMatchObject({ status: 'undeliverable', score: 0, normalized: null, checks: { syntax: false, smtp_check: 'skipped' } });
    expect(asked).toEqual([]);
  });

  it('says a domain that does not exist undeliverable, once the resolver answers for a known domain', async () => {
    const { verifier, asked } = await setUp();
    const result = await verifier.verify('jean@nulle-part.fr');
    expect(result).toMatchObject({ status: 'undeliverable', reason: 'Le domaine n’existe pas.', checks: { domain_exists: false, mx_records: false } });
    expect(asked).toContain('MX gmail.com');
  });

  it('says unknown, never undeliverable, when the resolver itself is down', async () => {
    const { verifier } = await setUp({ broken: true });
    expect(await verifier.verify('jean@exemple.fr')).toMatchObject({ status: 'unknown', checks: { domain_exists: null } });
  });

  it('says unknown when DNS does not answer in time', async () => {
    const { verifier } = await setUp({ zones: { 'exemple.fr': { timeout: true } } });
    expect(await verifier.verify('jean@exemple.fr')).toMatchObject({ status: 'unknown', reason: 'Le DNS n’a pas répondu à temps.' });
  });

  it('falls back on the address of the domain without MX, and says undeliverable without any host or with a null MX', async () => {
    const { verifier, server } = await setUp({
      smtp: { accepted: ['jean@sans-mx.fr'] },
      zones: { 'sans-mx.fr': { a: ['192.0.2.10'] }, 'vide.fr': {}, 'nul.fr': { mx: [{ exchange: '', priority: 0 }] } },
    });
    expect(await verifier.verify('jean@sans-mx.fr')).toMatchObject({ status: 'deliverable', checks: { mx_records: false, mx_hosts: ['sans-mx.fr'] } });
    expect(await verifier.verify('jean@vide.fr')).toMatchObject({ status: 'undeliverable', checks: { domain_exists: true, mx_records: false } });
    expect(await verifier.verify('jean@nul.fr')).toMatchObject({ status: 'undeliverable', reason: 'Le domaine déclare ne recevoir aucun e-mail (null MX).' });
    expect(server.connections).toBe(1);
  });

  it('says deliverable an address accepted while a random one is refused, MX by priority', async () => {
    const { verifier, server } = await setUp({ smtp: { accepted: ['jean.dupont@exemple.fr'] } });
    const result = await verifier.verify('Jean.Dupont@Exemple.fr');
    expect(result).toMatchObject({
      normalized: 'Jean.Dupont@exemple.fr',
      status: 'deliverable',
      score: 95,
      checks: {
        syntax: true,
        domain_exists: true,
        mx_records: true,
        mx_hosts: ['mx1.exemple.fr', 'mx2.exemple.fr'],
        smtp_check: 'accepted',
        smtp_code: 250,
        accept_all: false,
      },
    });
    expect(server.commands).toEqual([
      'EHLO verify.test.invalid',
      'MAIL FROM:<probe@legarec.test>',
      'RCPT TO:<Jean.Dupont@exemple.fr>',
      'RCPT TO:<zz-random0123456789@exemple.fr>',
      'QUIT',
    ]);
  });

  it('says undeliverable an address refused with 550', async () => {
    const { verifier } = await setUp();
    expect(await verifier.verify('personne@exemple.fr')).toMatchObject({
      status: 'undeliverable',
      score: 0,
      checks: { smtp_check: 'rejected', smtp_code: 550, smtp_message: '5.1.1 no such user' },
    });
  });

  it('says risky an address of a catch-all domain, and asks the random address only once while it is known', async () => {
    const { verifier, server } = await setUp({ smtp: { catchAll: true } });
    expect(await verifier.verify('jean@exemple.fr')).toMatchObject({ status: 'risky', score: 55, checks: { accept_all: true, smtp_check: 'accepted' } });
    expect(await verifier.verify('paul@exemple.fr')).toMatchObject({ status: 'risky', checks: { accept_all: true } });
    expect(server.rcpts()).toEqual(['jean@exemple.fr', 'zz-random0123456789@exemple.fr', 'paul@exemple.fr']);
  });

  it('says unknown when no mail host answers, after two of them', async () => {
    let tried = 0;
    const { verifier } = await setUp({
      zones: { 'exemple.fr': { mx: [1, 2, 3].map((n) => ({ exchange: `mx${n}.exemple.fr`, priority: n })) } },
      parts: { connect: () => (tried++, Promise.reject(new Error('ECONNREFUSED'))) },
    });
    expect(await verifier.verify('jean@exemple.fr')).toMatchObject({
      status: 'unknown',
      reason: 'Aucun serveur de messagerie joignable.',
      checks: { smtp_check: 'unknown' },
    });
    expect(tried).toBe(2);
  });

  it('flags a role and a typing error, and lowers the score', async () => {
    const { verifier } = await setUp({ smtp: { catchAll: false, accepted: ['support@gmial.com'] }, zones: { 'gmial.com': MX } });
    expect(await verifier.verify('support@gmial.com')).toMatchObject({
      status: 'deliverable',
      score: 65,
      suggestion: 'gmail.com',
      checks: { role: true, free_provider: false },
    });
  });

  it('says risky a throwaway address with valid MX, without any SMTP', async () => {
    const { verifier, server } = await setUp({ zones: { 'yopmail.com': MX } });
    expect(await verifier.verify('jean@yopmail.com')).toMatchObject({ status: 'risky', score: 25, checks: { disposable: true, smtp_check: 'skipped' } });
    expect(server.connections).toBe(0);
  });

  it('skips SMTP when asked, or when the server does not allow it', async () => {
    const { verifier, server } = await setUp();
    expect(await verifier.verify('jean@exemple.fr', { smtp: false })).toMatchObject({ status: 'unknown', checks: { smtp_check: 'skipped', mx_records: true } });
    const off = await setUp({ parts: { settings: { smtpEnabled: false } } });
    expect(await off.verifier.verify('jean@exemple.fr', { smtp: true })).toMatchObject({
      status: 'unknown',
      reason: 'Domaine valide ; le test SMTP est désactivé sur ce serveur.',
      checks: { smtp_check: 'skipped' },
    });
    expect(server.connections + off.server.connections).toBe(0);
  });

  it('does not count « blocked by Spamhaus » as a refusal of the address, and tries no other host', async () => {
    const { verifier, server } = await setUp({ smtp: { rcpt: () => '550 5.7.1 Service unavailable; client host blocked using Spamhaus' } });
    expect(await verifier.verify('jean@exemple.fr')).toMatchObject({ status: 'unknown', checks: { smtp_check: 'unknown', smtp_code: 550 } });
    expect(server.connections).toBe(1);
  });

  it('says unknown on a temporary refusal (greylisting)', async () => {
    const { verifier } = await setUp({ smtp: { rcpt: () => '450 4.2.0 greylisted, come back later' } });
    expect(await verifier.verify('jean@exemple.fr')).toMatchObject({ status: 'unknown', checks: { smtp_check: 'unknown', smtp_code: 450 } });
  });

  it('says unknown, and why, when our sender is refused', async () => {
    const { verifier } = await setUp({ smtp: { mailFrom: '553 5.1.8 sender domain does not exist' } });
    const result = await verifier.verify('jean@exemple.fr');
    expect(result).toMatchObject({ status: 'unknown', checks: { smtp_check: 'unknown', smtp_code: 553 } });
    expect(result.reason).toMatch(/ENRICHMENT_SMTP_MAIL_FROM/u);
  });

  it('goes on in clear when STARTTLS fails', async () => {
    const { verifier, server } = await setUp({ smtp: { brokenStartTls: true, accepted: ['jean@exemple.fr'] } });
    expect(await verifier.verify('jean@exemple.fr')).toMatchObject({ status: 'deliverable' });
    expect(server.connections).toBe(2);
  });

  it('asks nothing, DNS included, for an address or a domain of the opt-out list', async () => {
    const { verifier, optOut, asked, server } = await setUp();
    optOut.add('domain', 'exemple.fr', 'test');
    expect(await verifier.verify('jean@exemple.fr')).toMatchObject({ status: 'unknown', checks: { smtp_check: 'skipped', domain_exists: null } });
    expect(asked).toEqual([]);
    expect(server.connections).toBe(0);
  });

  it('stops for the day once a domain was asked enough', async () => {
    const db = openDatabase(':memory:');
    const digests = new Digests(TEST_HASH_KEY);
    const probes = new DailyProbes(db, digests, 1);
    expect([probes.take('exemple.fr'), probes.take('exemple.fr'), probes.take('autre.fr')]).toEqual([true, false, true]);
    expect(JSON.stringify(db.prepare('SELECT * FROM smtp_probes').all())).not.toContain('exemple');
  });

  it('counts every connection in the limit of the day, the failed ones included', async () => {
    const { verifier, server } = await setUp({ smtp: { brokenStartTls: true, accepted: ['jean@exemple.fr'] }, parts: { perDay: 1 } });
    expect(await verifier.verify('jean@exemple.fr')).toMatchObject({ status: 'unknown', checks: { smtp_check: 'skipped' } });
    expect(server.connections).toBe(1);
  });

  it('says unknown when the address is accepted but the random one gets no clear answer', async () => {
    const { verifier } = await setUp({ smtp: { rcpt: (address) => (address.startsWith('zz-') ? '451 4.7.1 later' : '250 ok') } });
    expect(await verifier.verify('jean@exemple.fr')).toMatchObject({ status: 'unknown', checks: { smtp_check: 'accepted', accept_all: null } });
  });

  it.each([
    ['never ends its reply', (socket: Socket) => void setInterval(() => socket.write('220-hello\r\n'), 20).unref()],
    ['sends a line without end', (socket: Socket) => void setInterval(() => socket.write('x'.repeat(60_000)), 1).unref()],
  ])('leaves a server that %s', async (_name, flood) => {
    const hostile = createServer((socket) => (socket.on('error', () => undefined), flood(socket)));
    await new Promise<void>((resolve) => hostile.listen(0, '127.0.0.1', resolve));
    const { port } = hostile.address() as { port: number };
    const started = Date.now();
    const connect = (_host: string, _port: number, timeoutMs: number) => openSocket('127.0.0.1', port, timeoutMs);
    expect(await probeHost('mx', { port, timeoutMs: 100, helo: 'h.test', mailFrom: 'a@b.test', connect, next: () => null })).toEqual({ kind: 'unreachable' });
    expect(Date.now() - started).toBeLessThan(3_000);
    hostile.close();
  });

  it('never writes DATA, nor a line break that would start another command', async () => {
    const server = new FakeSmtp({ catchAll: true });
    servers.push(server);
    await server.start();
    const options = { port: 25, timeoutMs: 2000, helo: 'h.test', mailFrom: 'a@b.test', connect: server.connector() };
    await expect(probeHost('mx', { ...options, next: (replies) => (replies.length ? null : 'x@y.test>\r\nDATA') })).rejects.toThrow(ForbiddenCommand);
    expect(server.commands.some((command) => command.startsWith('DATA'))).toBe(false);
  });
});

describe('several addresses of one domain (for the sources)', () => {
  it('checks the catch-all first, then stops at the first accepted address', async () => {
    const { verifier, server } = await setUp({ smtp: { accepted: ['j.dupont@exemple.fr'] } });
    const answer = await verifier.probeDomain('exemple.fr', ['jean.dupont@exemple.fr', 'j.dupont@exemple.fr', 'dupont@exemple.fr']);
    expect(answer).toEqual({
      catchAll: false,
      results: [
        { address: 'jean.dupont@exemple.fr', verdict: 'invalid', retryable: false },
        { address: 'j.dupont@exemple.fr', verdict: 'valid', retryable: false },
        { address: 'dupont@exemple.fr', verdict: 'unknown', retryable: false },
      ],
    });
    expect(server.rcpts()).toEqual(['zz-random0123456789@exemple.fr', 'jean.dupont@exemple.fr', 'j.dupont@exemple.fr']);
  });

  it('never says valid without the SMTP probe, and says retryable after a 4xx', async () => {
    const off = await setUp({ parts: { settings: { smtpEnabled: false } } });
    expect((await off.verifier.probeDomain('exemple.fr', ['jean@exemple.fr'])).results).toEqual([
      { address: 'jean@exemple.fr', verdict: 'unknown', retryable: false },
    ]);
    const grey = await setUp({ smtp: { rcpt: (address) => (address.startsWith('zz-') ? '550 no' : '451 4.7.1 try later') } });
    expect((await grey.verifier.probeDomain('exemple.fr', ['jean@exemple.fr', 'paul@exemple.fr'])).results).toEqual([
      { address: 'jean@exemple.fr', verdict: 'unknown', retryable: true },
      { address: 'paul@exemple.fr', verdict: 'unknown', retryable: true },
    ]);
  });
});

describe('limits', () => {
  it('never lets more tasks run than its size, even when one is asked for as another ends', async () => {
    const semaphore = new Semaphore(1);
    let running = 0;
    let most = 0;
    let release = () => {};
    const first = semaphore.run(() => {
      running += 1;
      most = Math.max(most, running);
      return new Promise<void>((resolve) => {
        release = () => {
          running -= 1;
          resolve();
        };
      });
    });
    const quick = async () => {
      running += 1;
      most = Math.max(most, running);
      await Promise.resolve();
      running -= 1;
    };
    const second = semaphore.run(quick);
    await Promise.resolve();
    // The end of the first task queues its release; the third asks right after, before the woken second resumes.
    release();
    let third: Promise<void> = Promise.resolve();
    queueMicrotask(() => {
      third = semaphore.run(quick);
    });
    await first;
    await Promise.all([second, third]);
    expect(most).toBe(1);
  });
});

describe('DNS', () => {
  it('keeps the check of the resolver a minute', async () => {
    let now = 0;
    const { dns, asked } = fakeDns({});
    const mail = new MailDns(dns, () => now);
    await mail.hostsOf('a.fr');
    await mail.hostsOf('b.fr');
    now = 61_000;
    await mail.hostsOf('c.fr');
    expect(asked.filter((question) => question === 'MX gmail.com')).toHaveLength(2);
  });
});

// Keep the shape of the settings of the tests in sight.
void TEST_SMTP;
void Verifier;
