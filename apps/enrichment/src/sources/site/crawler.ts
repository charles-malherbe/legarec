import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import type { Digests } from '../../crypto/digest';
import { BlockedDestination, FetchTimeout, safeFetch, type Resolve, type SafeAnswer, type Transport } from '../../net/safe-fetch';
import { normalizeDomain } from '../../optout/normalize';
import type { Cache } from '../../storage/cache';
import { addressIn, emailsIn, isCompanyAddress, pagesToVisit, phonesIn, sirensIn, type PageKind } from './extract';
import { isForeign } from './known-hosts';
import { decode, readPage } from './page';
import { ALLOW_ALL, DENY_ALL, parseRobots, type Robots } from './robots';

const seen = z.object({ url: z.string() });
const facts = z.object({
  /** The domain that answered, after the redirects. */
  domain: z.string(),
  url: z.string(),
  title: z.string(),
  sirens: z.array(seen.extend({ siren: z.string(), named: z.boolean(), role: z.enum(['publisher', 'other']).nullable(), legal: z.boolean() })),
  phones: z.array(seen.extend({ e164: z.string(), type: z.string(), from: z.enum(['json-ld', 'tel-link', 'text']), pages: z.number() })),
  /** Addresses of a desk. Those that name a person are never kept in clear: their digest only, to recognise one already guessed. */
  emails: z.array(seen.extend({ value: z.string() })),
  people: z.array(seen.extend({ digest: z.string() })),
  address: seen.extend({ value: z.string() }).nullable(),
});
export type SiteFacts = z.infer<typeof facts>;
export interface Visit {
  facts: SiteFacts;
  checkedAt: string;
}

export type SiteFailure = 'unreachable' | 'refused' | 'robots' | 'foreign' | 'opted-out' | 'not-a-page';
/** Nothing could be read. `retryable`: the site may answer tomorrow. The reason is a code, never an address. */
export class SiteUnavailable extends Error {
  override readonly name = 'SiteUnavailable';
  constructor(
    readonly reason: SiteFailure,
    readonly retryable: boolean,
  ) {
    super(`Site unavailable: ${reason}`);
  }
}

const PAGE_BYTES = 1024 * 1024;
const ROBOTS_BYTES = 500 * 1024;
const PAGE_MS = 6_000;
const VISIT_MS = 25_000;
/** Between two pages of one site, when it asks for nothing. */
const PAUSE_MS = 300;
/** Longer than this asked between two pages: the home page only. */
const DELAY_MAX = 5;
/** Where the notices usually are, when the home page shows no link to them (a menu drawn by a script). */
const USUAL: { path: string; kind: PageKind }[] = [
  { path: '/mentions-legales', kind: 'legal' },
  { path: '/contact', kind: 'contact' },
];
/** The name robots.txt may give us. */
export const ROBOT = 'LegarecEnrichment';

export interface CrawlerParts {
  cache: Cache;
  digests: Digests;
  userAgent: string;
  maxPages: number;
  transport?: Transport;
  resolve?: Resolve;
  pause?: (ms: number) => Promise<unknown>;
}

/**
 * Reads a few pages of the site of a company, as a polite visitor: says who it is, obeys robots.txt, one page at a time, a
 * bounded number of pages, bytes and seconds. Every redirect is judged as a first request: the opt-out list, then robots.txt.
 */
export class SiteCrawler {
  private readonly running = new Map<string, Promise<Visit>>();

  constructor(private readonly parts: CrawlerParts) {}

  /** The digest under which a personal address found on a site is kept. */
  personDigest(email: string): string {
    return this.parts.digests.of('site-person', email);
  }

  /** What was read of a site already, without asking it anything. */
  seen(domain: string): SiteFacts | null {
    const value = facts.safeParse(this.parts.cache.get('site', domain)?.value);
    return value.success ? value.data : null;
  }

  /**
   * `names`: how the company may be called, to recognise its address at a webmail. `refuses`: the opt-out list, read before
   * each domain. Two records of one company share one visit, which outlives the one that gives up.
   */
  visit(domain: string, names: readonly string[], country: string, refuses: (domain: string) => boolean): Promise<Visit> {
    if (refuses(domain)) return Promise.reject(new SiteUnavailable('opted-out', false));
    const kept = this.parts.cache.get('site', domain);
    const value = facts.safeParse(kept?.value);
    if (kept && value.success) {
      return refuses(value.data.domain)
        ? Promise.reject(new SiteUnavailable('opted-out', false))
        : Promise.resolve({ facts: value.data, checkedAt: kept.checkedAt });
    }
    const already = this.running.get(domain);
    if (already) return already;
    const visit = new SiteVisit(this.parts, refuses, (email) => this.personDigest(email))
      .run(domain, names, country)
      .then((found) => ({ facts: found, checkedAt: this.parts.cache.set('site', domain, found) }))
      .finally(() => this.running.delete(domain));
    visit.catch(() => undefined);
    this.running.set(domain, visit);
    return visit;
  }
}

/** Phones, then addresses, kept of one site. */
const KEPT_MAX = 500;

interface Reading {
  url: URL;
  html: string;
}

class SiteVisit {
  private readonly signal = AbortSignal.timeout(VISIT_MS);
  private readonly robots = new Map<string, Robots>();
  private visited = 0;

  constructor(
    private readonly parts: CrawlerParts,
    private readonly refuses: (domain: string) => boolean,
    private readonly digestOf: (email: string) => string,
  ) {}

  async run(domain: string, names: readonly string[], country: string): Promise<SiteFacts> {
    const home = await this.home(domain);
    const landed = normalizeDomain(home.url.hostname) ?? domain;
    const found: SiteFacts = { domain: landed, url: home.url.href, title: '', sirens: [], phones: [], emails: [], people: [], address: null };
    const first = this.read(home, null, found, names, country);
    const delay = this.robots.get(home.url.origin)?.delay ?? 0;
    const listed = pagesToVisit(first, home.url);
    const kinds = new Set(listed.map(({ kind }) => kind));
    const next = [...listed, ...USUAL.filter(({ kind }) => !kinds.has(kind)).map(({ path, kind }) => ({ url: new URL(path, home.url), kind }))];
    for (const { url, kind } of delay > DELAY_MAX ? [] : next) {
      if (this.visited >= this.parts.maxPages || this.signal.aborted) break;
      // Enough is known: a legal notice, a phone and an address. No page is read for nothing.
      if (found.sirens.some((item) => item.legal) && found.phones.some((item) => item.from !== 'text') && found.emails.length) break;
      await (this.parts.pause ?? sleep)(Math.max(PAUSE_MS, delay * 1000));
      try {
        this.read(await this.page(url), kind, found, names, country);
      } catch {
        // One page missing is not the site missing: what the others say stays.
      }
    }
    return found;
  }

  /** The home page, by the roads a visitor would try. A site that answers, even to refuse, is not tried again. */
  private async home(domain: string): Promise<Reading> {
    let last: unknown;
    let passing = false;
    for (const url of [`https://${domain}/`, `https://www.${domain}/`, `http://${domain}/`]) {
      try {
        return await this.page(new URL(url));
      } catch (error) {
        last = error;
        passing ||= !(error instanceof BlockedDestination);
        // Too slow once is too slow: the next roads would only take the time of the answer.
        if (error instanceof SiteUnavailable || error instanceof FetchTimeout || this.signal.aborted) break;
      }
    }
    if (last instanceof SiteUnavailable) throw last;
    // A name that leads nowhere, or inside a private network, will not do better tomorrow.
    throw new SiteUnavailable('unreachable', passing);
  }

  private async page(target: URL): Promise<Reading> {
    let url = target;
    for (let hops = 0; hops < 5; hops += 1) {
      const domain = normalizeDomain(url.hostname);
      if (!domain) throw new SiteUnavailable('unreachable', false);
      if (isForeign(domain)) throw new SiteUnavailable('foreign', false);
      if (this.refuses(domain)) throw new SiteUnavailable('opted-out', false);
      if (!(await this.robotsOf(url)).allows(url.pathname + url.search)) throw new SiteUnavailable('robots', false);
      const answer = await this.get(url, PAGE_BYTES);
      const { location } = answer.headers;
      if (answer.status >= 300 && answer.status < 400 && location && URL.canParse(location, url)) {
        url = new URL(location, url);
        continue;
      }
      this.visited += 1;
      if (answer.status !== 200) throw new SiteUnavailable('refused', answer.status >= 500 || answer.status === 429);
      const type = answer.headers['content-type'];
      if (type && !/html/iu.test(type)) throw new SiteUnavailable('not-a-page', false);
      return { url, html: decode(answer.body, type) };
    }
    throw new SiteUnavailable('unreachable', false);
  }

  /** RFC 9309: absent, everything is allowed; unreachable or in error, nothing is. */
  private async robotsOf(url: URL): Promise<Robots> {
    const known = this.robots.get(url.origin);
    if (known) return known;
    const answer = await this.get(new URL('/robots.txt', url), ROBOTS_BYTES, 5);
    const robots =
      answer.status === 200 ? parseRobots(answer.body.toString('utf8'), ROBOT) : answer.status >= 500 || answer.status === 429 ? DENY_ALL : ALLOW_ALL;
    this.robots.set(url.origin, robots);
    if (answer.status >= 500 || answer.status === 429) throw new SiteUnavailable('robots', true);
    return robots;
  }

  private async get(url: URL, maxBytes: number, redirects = 0): Promise<SafeAnswer> {
    const { transport, resolve, userAgent } = this.parts;
    const headers = { Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1', 'Accept-Language': 'fr', 'User-Agent': userAgent };
    const answer = await safeFetch(url, { headers, timeoutMs: PAGE_MS, signal: this.signal, maxBytes, truncate: true, maxRedirects: 0, transport, resolve });
    const { location } = answer.headers;
    // Only robots.txt is followed here, and only on its own domain: any other move is judged by `page`.
    if (redirects && answer.status >= 300 && answer.status < 400 && location && URL.canParse(location, url)) {
      const next = new URL(location, url);
      if (normalizeDomain(next.hostname) === normalizeDomain(url.hostname)) return this.get(next, maxBytes, redirects - 1);
      return { ...answer, status: 404 };
    }
    return answer;
  }

  private read({ url, html }: Reading, kind: PageKind | null, found: SiteFacts, names: readonly string[], country: string) {
    const page = readPage(html);
    const at = url.href;
    const legal = kind === 'legal' || kind === 'about';
    found.title ||= page.title.slice(0, 200);
    for (const { siren, named, role } of sirensIn(page.text, found.domain)) {
      const known = found.sirens.find((item) => item.siren === siren);
      if (!known) found.sirens.push({ siren, named, role, legal, url: at });
      else {
        if (legal && !known.legal) Object.assign(known, { legal, url: at });
        known.named ||= named;
        if (role === 'publisher' || !known.role) known.role = role;
      }
    }
    for (const phone of phonesIn(page, country)) {
      const known = found.phones.find((item) => item.e164 === phone.e164);
      if (!known && found.phones.length >= KEPT_MAX) continue;
      if (!known) found.phones.push({ ...phone, pages: 1, url: at });
      else {
        known.pages += 1;
        if (known.from === 'text' && phone.from !== 'text') Object.assign(known, { from: phone.from, url: at });
      }
    }
    for (const email of emailsIn(page)) {
      if (found.emails.length + found.people.length >= KEPT_MAX) break;
      if (isCompanyAddress(email, found.domain, names)) {
        if (!found.emails.some((item) => item.value === email)) found.emails.push({ value: email, url: at });
      } else {
        const digest = this.digestOf(email);
        if (!found.people.some((item) => item.digest === digest)) found.people.push({ digest, url: at });
      }
    }
    if (!found.address) {
      const value = addressIn(page, kind === 'legal' || kind === 'contact');
      if (value) found.address = { value, url: at };
    }
    return page;
  }
}
