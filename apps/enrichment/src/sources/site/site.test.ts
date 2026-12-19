import { describe, expect, it, vi } from 'vitest';
import { Digests } from '../../crypto/digest';
import { Enricher } from '../../enrich/enricher';
import { secondChance } from '../../enrich/second-chance';
import type { Source } from '../../enrich/source';
import type { AppLogger } from '../../logging/logger';
import { recordInput } from '../../model/fields';
import type { Hop, HopAnswer } from '../../net/safe-fetch';
import { Throttle } from '../../net/throttle';
import { OptOutList } from '../../optout/optout';
import { Cache } from '../../storage/cache';
import { openDatabase } from '../../storage/database';
import { PhoneSource } from '../phone/phone';
import { SiteCrawler } from './crawler';
import { addressIn, emailsIn, phonesIn, sirensIn, withoutHost } from './extract';
import { decode, readPage } from './page';
import { BraveSearch, type SiteSearch } from './search';
import { domainsOf, SiteSource } from './site';

const SIREN = '732829320';
const OTHER = '404833048';
const numbers = (text: string) => sirensIn(text).map((item) => item.siren);
const html = (body: string, title = 'Exemple') => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const LEGAL = html(
  `<h1>Mentions légales</h1><p>Exemple SAS, RCS Paris ${SIREN}</p><h2>Hébergement</h2><p>OVH SAS, RCS Lille 424 761 419, tél. 09 72 10 10 07</p>`,
);
const HOME = html('<a href="/mentions-legales">Mentions légales</a> <a href="/contact">Contact</a>');
const CONTACT = html('<a href="tel:+33199001234">01 99 00 12 34</a> <a href="mailto:contact@exemple.fr?subject=Bonjour">Écrire</a>');
const SITE = { 'https://exemple.fr/': HOME, 'https://exemple.fr/mentions-legales': LEGAL, 'https://exemple.fr/contact': CONTACT };

type Answer = string | number | { status?: number; headers?: Record<string, string>; body?: string | Buffer } | Error;

function world(pages: Record<string, Answer>, options: { register?: Source['run']; search?: SiteSearch; maxPages?: number } = {}) {
  const hops: string[] = [];
  const agents = new Set<string | undefined>();
  const transport = async (hop: Hop): Promise<HopAnswer> => {
    hops.push(hop.url.href);
    agents.add(hop.headers['User-Agent']);
    const answer = pages[hop.url.href] ?? 404;
    if (answer instanceof Error) throw answer;
    const { status = 200, headers = {}, body = '' } = typeof answer === 'string' ? { body: answer } : typeof answer === 'number' ? { status: answer } : answer;
    const type = hop.url.pathname === '/robots.txt' ? 'text/plain' : 'text/html; charset=utf-8';
    return { status, headers: { 'content-type': type, ...headers }, body: Buffer.from(body as string), truncated: false };
  };
  const db = openDatabase(':memory:');
  const digests = new Digests('test-only-hash-key-0123456789abcdef');
  const optOut = new OptOutList(db, digests);
  const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } satisfies AppLogger;
  const hosts = new Set(Object.keys(pages).map((url) => new URL(url).hostname));
  const crawler = new SiteCrawler({
    cache: new Cache(db, digests, 30),
    digests,
    userAgent: 'LegarecEnrichment/1.0 (+https://exemple.fr)',
    maxPages: options.maxPages ?? 5,
    transport,
    resolve: async (host) => {
      if (!hosts.has(host)) throw new Error('ENOTFOUND');
      return [{ address: '93.184.216.34', family: 4 }];
    },
    pause: async () => undefined,
  });
  const registry: Source = { id: 'registry', provides: ['siren', 'legalName', 'address'], applies: () => true, run: options.register ?? (async () => {}) };
  const [first, again] = secondChance(registry);
  const enricher = new Enricher([[first], [new SiteSource(crawler, options.search)], [again, new PhoneSource()]], optOut, logger);
  return {
    hops,
    visited: () => hops.filter((url) => !url.endsWith('/robots.txt')),
    agents,
    db,
    optOut,
    logger,
    crawler,
    enrich: (record: Record<string, string>) => enricher.enrich(recordInput.parse(record), { overwrite: false, timeoutMs: 5_000 }),
  };
}

describe('the official site', () => {
  it('gives the phone, the desk and the confirmation of the domain, with the page where each was read', async () => {
    const { enrich, agents, visited } = world(SITE);
    const { fields } = await enrich({ siren: SIREN, website: 'https://www.exemple.fr/accueil' });
    expect(fields.domain).toMatchObject({
      value: 'https://www.exemple.fr/accueil',
      status: 'VERIFIED',
      method: 'siren-on-the-site',
      sourceUrl: 'https://exemple.fr/mentions-legales',
    });
    expect(fields.phone).toMatchObject({ value: '+33199001234', status: 'VERIFIED', method: 'tel-link', sourceUrl: 'https://exemple.fr/contact' });
    expect(fields.phoneE164).toMatchObject({ value: '+33199001234' });
    expect(fields.phoneType).toMatchObject({ value: 'FIXED', status: 'VERIFIED' });
    expect(fields.genericEmail).toMatchObject({ value: 'contact@exemple.fr', status: 'VERIFIED' });
    expect([...agents]).toEqual(['LegarecEnrichment/1.0 (+https://exemple.fr)']);
    expect(visited()).toHaveLength(3);
  });

  it('never takes the numbers of the host for those of the company', async () => {
    const { fields } = await world({ ...SITE, 'https://exemple.fr/contact': 404 }).enrich({ siren: SIREN, website: 'exemple.fr' });
    expect(fields.phone).toMatchObject({ value: null, status: 'NOT_FOUND' });
    expect(numbers(readPage(LEGAL).text)).toEqual([SIREN]);
  });

  it('is that of a host, when the host is the company asked', async () => {
    const { fields } = await world({ 'https://ovh.exemple/': html('OVH SAS, RCS Lille 424 761 419') }).enrich({ siren: '424761419', website: 'ovh.exemple' });
    expect(fields.domain).toMatchObject({ status: 'VERIFIED' });
  });

  it('is found by the domain of a professional e-mail, never by that of a webmail', async () => {
    const { fields } = await world(SITE).enrich({ siren: SIREN, email: 'marie.dubreuil@exemple.fr' });
    expect(fields.domain).toMatchObject({ value: 'exemple.fr', status: 'VERIFIED' });
    const personal = world({ 'https://gmail.com/': HOME });
    expect((await personal.enrich({ siren: SIREN, email: 'marie.dubreuil@gmail.com' })).fields.domain).toMatchObject({ status: 'NOT_FOUND' });
    expect(personal.hops).toEqual([]);
  });

  it('guessed from the name, counts only when its notice shows the SIREN', async () => {
    const found = await world(SITE).enrich({ siren: SIREN, company: 'Exemple SAS' });
    expect(found.fields.domain).toMatchObject({ value: 'exemple.fr', status: 'VERIFIED' });
    const other = world({ 'https://exemple.fr/': HOME, 'https://exemple.fr/mentions-legales': html(`SIREN ${OTHER}`), 'https://exemple.fr/contact': CONTACT });
    const { fields } = await other.enrich({ siren: SIREN, company: 'Exemple SAS' });
    for (const field of ['domain', 'phone', 'genericEmail'] as const) expect(fields[field]).toMatchObject({ value: null, status: 'NOT_FOUND' });
    const silent = await world({ 'https://exemple.fr/': html('Bienvenue 01 99 00 12 34') }).enrich({ siren: SIREN, company: 'Exemple SAS' });
    expect(silent.fields.phone).toMatchObject({ value: null });
  });

  it('given, but showing another company: nothing of it is taken', async () => {
    const { enrich } = world({ ...SITE, 'https://exemple.fr/mentions-legales': html(`RCS ${OTHER}`) });
    const { fields } = await enrich({ siren: SIREN, website: 'exemple.fr' });
    expect(fields.domain).toMatchObject({ value: 'exemple.fr', status: 'UNKNOWN' });
    expect(fields.phone).toMatchObject({ value: null, status: 'UNKNOWN' });
  });

  it('given without any SIREN, stays probable, and so does what it says', async () => {
    const { fields } = await world({ 'https://exemple.fr/': CONTACT }).enrich({ company: 'Exemple', website: 'exemple.fr' });
    expect(fields.domain).toMatchObject({ status: 'PROBABLE', method: 'name-on-the-site' });
    expect(fields.phone).toMatchObject({ value: '+33199001234', status: 'PROBABLE' });
  });

  it('names the company nobody knew, and the register is then asked by that SIREN', async () => {
    const asked: unknown[] = [];
    const register: Source['run'] = async (context) => {
      asked.push(context.known('siren'));
      if (context.known('siren'))
        context.report('legalName', { value: 'EXEMPLE SAS', method: 'number-lookup', confidence: context.trust('siren')!, verifies: true });
    };
    const { fields } = await world(SITE, { register }).enrich({ website: 'exemple.fr' });
    expect(fields.siren).toMatchObject({ value: SIREN, status: 'VERIFIED', confidence: 0.92, method: 'legal-notice' });
    expect(fields.legalName).toMatchObject({ value: 'EXEMPLE SAS', confidence: 0.92 });
    expect(asked).toEqual([null, SIREN]);
  });

  it('shows two companies: both are listed, none is chosen', async () => {
    const { enrich } = world({ 'https://exemple.fr/': html(`SIREN ${SIREN}<br>SIREN ${OTHER}`) });
    const { siren } = (await enrich({ website: 'exemple.fr' })).fields;
    expect(siren).toMatchObject({ value: null, status: 'AMBIGUOUS' });
    expect(siren?.candidates?.map((item) => item.value).toSorted()).toEqual([OTHER, SIREN]);
  });

  it('shows its agency too: the company that bears the name of the site is chosen', async () => {
    const { enrich } = world({
      'https://exemple.fr/': html(
        `Éditeur : Exemple SAS, RCS Paris ${SIREN}.<br>${'Texte sans rapport. '.repeat(15)}<br>Création : Agence Autre, SIREN ${OTHER}`,
      ),
    });
    expect((await enrich({ website: 'exemple.fr' })).fields.siren).toMatchObject({ value: SIREN, status: 'PROBABLE' });
  });

  it.each([
    [`Éditeur du site : Exemple SAS, RCS Paris ${SIREN}. Pour la boutique : Autre, RCS Paris ${OTHER}`],
    [`Exemple, RCS Paris ${SIREN}. Ce site a été créé par la société Agence, RCS Paris ${OTHER}`],
    [`Site édité par Filature, RCS Paris ${SIREN}, filiale de la société Exemple, RCS Paris ${OTHER}`],
  ])('reads who publishes it: %s', async (notice) => {
    expect((await world({ 'https://exemple.fr/': html(notice) }).enrich({ website: 'exemple.fr' })).fields.siren).toMatchObject({ value: SIREN });
  });

  it('contradicts the phone given without replacing it', async () => {
    const { fields } = await world(SITE).enrich({ siren: SIREN, website: 'exemple.fr', phone: '01 99 00 99 99' });
    expect(fields.phone).toMatchObject({
      value: '01 99 00 99 99',
      status: 'CONFLICT',
      found: { value: '+33199001234', sourceUrl: 'https://exemple.fr/contact' },
    });
  });
});

describe('a polite visitor', () => {
  it('obeys robots.txt, for the site and for each page', async () => {
    const closed = world({ ...SITE, 'https://exemple.fr/robots.txt': 'User-agent: *\nDisallow: /' });
    expect((await closed.enrich({ siren: SIREN, website: 'exemple.fr' })).fields.phone).toMatchObject({ status: 'UNKNOWN', retryable: false });
    expect(closed.visited()).toEqual([]);
    const partly = world({ ...SITE, 'https://exemple.fr/robots.txt': 'User-agent: *\nDisallow: /contact' });
    const { fields } = await partly.enrich({ siren: SIREN, website: 'exemple.fr' });
    expect(fields.domain).toMatchObject({ status: 'VERIFIED' });
    expect(partly.visited()).not.toContain('https://exemple.fr/contact');
  });

  it('leaves a site whose robots.txt is in error, and may come back', async () => {
    const { enrich, visited } = world({ ...SITE, 'https://exemple.fr/robots.txt': 503 });
    expect((await enrich({ siren: SIREN, website: 'exemple.fr' })).fields.phone).toMatchObject({ status: 'UNKNOWN', retryable: true });
    expect(visited()).toEqual([]);
  });

  it('never reads more pages than allowed, nor the same site twice', async () => {
    const links = Array.from({ length: 30 }, (_item, index) => `<a href="/contact-${index}">Contact</a>`).join('');
    const pages = Object.fromEntries(Array.from({ length: 30 }, (_item, index) => [`https://exemple.fr/contact-${index}`, html('rien')]));
    const { enrich, visited } = world({ 'https://exemple.fr/': html(links), ...pages }, { maxPages: 4 });
    await Promise.all([enrich({ siren: SIREN, website: 'exemple.fr' }), enrich({ siren: SIREN, website: 'exemple.fr' })]);
    await enrich({ siren: SIREN, website: 'exemple.fr' });
    expect(visited()).toHaveLength(4);
  });

  it('never visits a social network, not even by a redirect', async () => {
    const { enrich, hops } = world({
      'https://linkedin.com/': HOME,
      'https://www.facebook.com/exemple': HOME,
      'https://exemple.fr/': { status: 302, headers: { location: 'https://www.facebook.com/exemple' } },
    });
    await enrich({ siren: SIREN, website: 'https://www.linkedin.com/company/exemple' });
    expect(hops).toEqual([]);
    await enrich({ siren: SIREN, website: 'exemple.fr' });
    expect(hops.filter((url) => url.includes('facebook'))).toEqual([]);
  });

  it('asks nothing of a domain on the opt-out list, reached directly, guessed, or by a redirect', async () => {
    const moved = { 'https://exemple.fr/': { status: 301, headers: { location: 'https://refuse.fr/' } }, 'https://refuse.fr/': HOME };
    const { enrich, hops, optOut } = world(moved);
    optOut.add('domain', 'refuse.fr', 'k');
    expect((await enrich({ siren: SIREN, website: 'exemple.fr' })).fields.phone).toMatchObject({ status: 'UNKNOWN' });
    await enrich({ siren: SIREN, company: 'Refuse' });
    expect((await enrich({ siren: SIREN, website: 'refuse.fr' })).refusedBy).toBe('OPT_OUT_LIST');
    expect(hops.filter((url) => url.includes('refuse.fr'))).toEqual([]);
  });

  it('is never led inside the network by a redirect', async () => {
    const { enrich, hops } = world({ 'https://exemple.fr/': { status: 302, headers: { location: 'http://169.254.169.254/latest/' } } });
    expect((await enrich({ siren: SIREN, website: 'exemple.fr' })).fields.phone).toMatchObject({ status: 'UNKNOWN' });
    expect(hops.some((url) => url.includes('169.254'))).toBe(false);
  });

  it.each([
    [403, false],
    [500, true],
    [new Error('ECONNRESET'), true],
    [{ headers: { 'content-type': 'application/pdf' }, body: '%PDF' }, false],
  ] as [Answer, boolean][])('a site that answers %j: unknown, to be asked again: %s', async (answer, retryable) => {
    const { enrich } = world({ 'https://exemple.fr/': answer, 'http://exemple.fr/': answer });
    const { fields } = await enrich({ siren: SIREN, website: 'exemple.fr' });
    expect(fields.domain).toMatchObject({ value: 'exemple.fr', status: 'UNKNOWN', retryable });
    expect(fields.phone).toMatchObject({ value: null, status: 'UNKNOWN', retryable });
  });
});

describe('what is kept of a site', () => {
  it('never the address of a person in clear, nor anything of it in the log', async () => {
    const { enrich, db, crawler, logger } = world({ ...SITE, 'https://exemple.fr/contact': html('marie.dubreuil@exemple.fr, contact@exemple.fr') });
    const { fields } = await enrich({ siren: SIREN, website: 'exemple.fr' });
    expect(fields.genericEmail).toMatchObject({ value: 'contact@exemple.fr' });
    expect(JSON.stringify(fields)).not.toContain('dubreuil');
    const kept = JSON.stringify(db.prepare('SELECT * FROM cache').all());
    expect(kept).not.toContain('dubreuil');
    expect(kept).toContain(crawler.personDigest('marie.dubreuil@exemple.fr'));
    expect(JSON.stringify([logger.warn.mock.calls, logger.info.mock.calls])).not.toContain('exemple');
  });
});

describe('the search engine', () => {
  it('is asked only when nothing else leads to a site, and believed only through the legal notice', async () => {
    const search = { domains: vi.fn(async () => ['autre.fr', 'boutique-exemple.fr']) };
    const pages = { 'https://autre.fr/': html(`SIREN ${OTHER}`), 'https://boutique-exemple.fr/': html(`SIREN ${SIREN} <a href="tel:0199001234">Appeler</a>`) };
    const { fields } = await world(pages, { search }).enrich({ siren: SIREN, company: 'Exemple', city: 'Paris' });
    expect(search.domains).toHaveBeenCalledWith('Exemple Paris', expect.anything());
    expect(fields.domain).toMatchObject({ value: 'boutique-exemple.fr', status: 'VERIFIED' });
    expect(fields.phone).toMatchObject({ value: '+33199001234' });
    await world(SITE, { search }).enrich({ siren: SIREN, company: 'Exemple' });
    await world(SITE, { search }).enrich({ firstName: 'Marie', lastName: 'Dubreuil', website: 'exemple.fr' });
    expect(search.domains).toHaveBeenCalledTimes(1);
  });

  it('sends the name in the body, the key in a header, and drops the directories', async () => {
    const hops: Hop[] = [];
    const body = { web: { results: [{ url: 'https://www.societe.com/exemple' }, { url: 'https://www.exemple.fr/a' }, { url: 'https://exemple.fr/b' }] } };
    const brave = new BraveSearch({
      key: 'test-key',
      throttle: new Throttle(1_000),
      userAgent: 'Test/1.0',
      resolve: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: async (hop) => (hops.push(hop), { status: 200, headers: {}, body: Buffer.from(JSON.stringify(body)), truncated: false }),
    });
    expect(await brave.domains('Exemple Paris', new AbortController().signal)).toEqual(['exemple.fr']);
    expect(hops[0]?.url.search).toBe('');
    expect(hops[0]?.headers['X-Subscription-Token']).toBe('test-key');
    expect(JSON.parse(String(hops[0]?.body))).toMatchObject({ q: 'Exemple Paris', country: 'FR' });
  });
});

describe('reading a page', () => {
  it('sees what a visitor sees', () => {
    const page = readPage(
      '<title>A &amp; B</title><p>Un <b>mot</b></p><script>var x="caché"</script><div>Deux<br>lignes</div><a href="/x"><span>Lien</span> ici</a>',
    );
    expect(page).toMatchObject({ title: 'A & B', text: 'Un mot\nDeux\nlignes\nLien ici', links: [{ href: '/x', text: 'Lien ici' }] });
  });
  it('survives a page nested ten thousand times', () => {
    expect(readPage(`${'<div>'.repeat(10_000)}fin`).text).toBe('fin');
  });
  it('reads Windows-1252, declared or not, and a UTF-8 cut in the middle of a letter', () => {
    expect(decode(Buffer.from('é', 'latin1'), 'text/html; charset=windows-1252')).toBe('é');
    expect(decode(Buffer.from('<p>légal', 'latin1'), undefined)).toBe('<p>légal');
    expect(decode(Buffer.from('légé').subarray(0, -1), undefined)).toContain('lég');
  });
  it('recognises the SIREN, SIRET and VAT numbers of a notice, and nothing else', () => {
    expect(numbers('SIRET : 732 829 320 00074')).toEqual([SIREN]);
    expect(numbers('TVA FR 44 732 829 320')).toEqual([SIREN]);
    expect(numbers('RCS Paris B 732 829 320')).toEqual([SIREN]);
    expect(numbers(`Référence ${SIREN}, SIREN 732829321, TVA FR00${SIREN}`)).toEqual([]);
    expect(withoutHost('Éditeur : Exemple\nHébergeur : Autre, 1 rue X\nDirecteur de la publication : Marie')).toContain('Directeur de la publication');
  });
  it('reads a disguised e-mail, and not a picture', () => {
    expect(emailsIn(readPage('contact [at] exemple.fr, info(arobase)exemple(point)fr, logo@2x.png'))).toEqual(['contact@exemple.fr', 'info@exemple.fr']);
  });
  it('reads the structured data of a company, not those of a person', () => {
    const data = (type: string) =>
      readPage(
        `<script type="application/ld+json">{"@graph":[{"@type":"${type}","address":{"streetAddress":"1 rue des Tests","postalCode":"75001","addressLocality":"Paris"}}]}</script>`,
      );
    expect(addressIn(data('Organization'), false)).toBe('1 rue des Tests 75001 Paris');
    expect(addressIn(data('Person'), false)).toBeNull();
    expect(addressIn(readPage('<p>Exemple, 12 bis rue des Tests, 75001 Paris</p>'), true)).toBe('12 bis rue des Tests, 75001 Paris');
  });
  it('takes no address when a notice gives several', () => {
    expect(addressIn(readPage('<p>1 rue des Tests, 75001 Paris</p><p>Médiateur : 2 rue Autre, 69001 Lyon</p>'), true)).toBeNull();
  });
  it('guesses few domains', () => {
    expect(domainsOf(['Mon Exemple SARL', 'MON EXEMPLE'])).toEqual(['monexemple.fr', 'mon-exemple.fr', 'monexemple.com']);
    expect(domainsOf(['AB', null, 'La société des très longs noms de compagnies françaises réunies'])).toEqual([]);
  });
});

describe('a page written to tire its reader', () => {
  it.each([
    ['spaces in an address of the structured data', `<script type="application/ld+json">{"@type":"Organization","email":"${' '.repeat(400_000)}"}</script>`],
    ['an endless mailto', `<a href="mailto:${'?'.repeat(400_000)}\nx">a</a>`],
    ['thousands of addresses', Array.from({ length: 40_000 }, (_item, index) => `a${index}@exemple.fr`).join(' ')],
    ['thousands of links', Array.from({ length: 20_000 }, (_item, index) => `<a href="tel:+3319900${index}">a</a>`).join('')],
    ['thousands of numbers', 'SIREN 552100554 '.repeat(50_000)],
    ['commas after a number', `1${','.repeat(400_000)}`],
  ])('is read in a moment: %s', (_name, html) => {
    const started = performance.now();
    const page = readPage(html);
    emailsIn(page);
    phonesIn(page, 'FR');
    sirensIn(page.text, 'exemple.fr');
    addressIn(page, true);
    // Seconds, or minutes, before the limits; the margin is for a busy machine.
    expect(performance.now() - started).toBeLessThan(3_000);
  });
});
