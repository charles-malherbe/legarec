import type { Source, SourceContext } from '../../enrich/source';
import type { Verifier } from '../../verify/verifier';
import type { SiteCrawler } from '../site/crawler';
import { isForeign, isWebmail } from '../site/known-hosts';
import { guesses, type Guess } from './formats';
import type { KnownFormats } from './known-formats';

/** The domain was given, and nothing confirmed that it is the company's: an address there is probable at best. */
const UNCONFIRMED = 0.75;

const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1);

/**
 * The professional address of a person, for a name and a domain; or the check of the one given. Guessed addresses are never
 * returned as they are: the site of the company publishes it, or its mail server accepts it and refuses a random one.
 * Nothing is ever sent (src/verify). Run after the site, which gives the domain.
 */
export class EmailSource implements Source {
  readonly id = 'mail-server';
  readonly provides = ['email'] as const;

  constructor(
    private readonly verifier: Verifier,
    private readonly crawler: Pick<SiteCrawler, 'seen' | 'personDigest'>,
    private readonly formats: KnownFormats,
  ) {}

  /** Where the people of the company receive their mail: the domain of its desk says it better than that of its site. */
  private domain(known: SourceContext['known']): string | null {
    const desk = known('genericEmail') as string | null;
    const host = desk ? domainOf(desk) : null;
    if (host && !isWebmail(host)) return host;
    const site = known('domain') as string | null;
    const domain = site ? (this.crawler.seen(site)?.domain ?? site) : null;
    return domain && !isWebmail(domain) && !isForeign(domain) ? domain : null;
  }

  applies({ record, known }: Pick<SourceContext, 'record' | 'known'>): boolean {
    return known('email') !== null || (Boolean(record.firstName ?? record.lastName) && this.domain(known) !== null);
  }

  async run(context: SourceContext): Promise<void> {
    const given = context.known('email') as string | null;
    if (given) await this.check(context, given);
    else await this.find(context, this.domain(context.known)!);
  }

  /** The address where the site of the company shows it, or null. */
  private published(site: string | null, email: string): string | null {
    const facts = site ? this.crawler.seen(site) : null;
    if (!facts) return null;
    const digest = this.crawler.personDigest(email);
    return facts.people.find((item) => item.digest === digest)?.url ?? facts.emails.find((item) => item.value === email)?.url ?? null;
  }

  private async check(context: SourceContext, email: string): Promise<void> {
    const sourceUrl = this.published(context.known('domain') as string | null, email) ?? this.published(domainOf(email), email);
    if (sourceUrl) context.report('email', { value: email, method: 'published', confidence: 0.92, verifies: true, sourceUrl });
    const { checks, status } = await this.verifier.verify(email);
    // The syntax was judged with the record. A domain that takes no mail refutes the address, whatever a page says.
    if (status === 'undeliverable') return context.refute('email', { method: checks.smtp_check === 'rejected' ? 'smtp-refused' : 'no-mail-server' });
    if (status === 'deliverable') return context.report('email', { value: email, method: 'smtp-accepted', confidence: 0.95, verifies: true });
    if (checks.accept_all) return context.report('email', { value: email, method: 'catch-all', confidence: 0.5 });
    // A « not now » may be a « yes » later. With the probe off, nothing more will ever be known: the value stays unverified.
    if (checks.smtp_check === 'accepted') context.unknown('email', true);
    else if (checks.smtp_check === 'unknown') context.unknown('email', (checks.smtp_code ?? 400) < 500);
    else if (checks.domain_exists === null) context.unknown('email', true);
  }

  private async find(context: SourceContext, domain: string): Promise<void> {
    const { firstName, lastName } = context.record;
    const site = context.known('domain') as string | null;
    const confirmed = context.confirmed('domain');
    // The site was read, and nothing in it confirmed the domain: it names another company, whose people are not ours.
    if (site && confirmed === null && this.crawler.seen(site)?.sirens.length) return context.unknown('email', false);
    const trust = confirmed ?? context.confirmed('genericEmail') ?? UNCONFIRMED;
    const known = this.formats.get(domain);
    const every = this.allowed(context, domain, guesses(firstName, lastName));
    for (const guess of every) {
      const sourceUrl = this.published(site, guess.email) ?? this.published(domain, guess.email);
      if (!sourceUrl) continue;
      const confidence = Math.min(trust, 0.95);
      context.report('email', { value: guess.email, method: 'published', confidence, verifies: confidence >= 0.9, sourceUrl });
      this.formats.confirm(domain, guess.format);
      return;
    }
    const tried = known ? this.allowed(context, domain, guesses(firstName, lastName, known)) : every;
    if (!tried.length) return;
    const { results, catchAll } = await this.verifier.probeDomain(
      domain,
      tried.map((guess) => guess.email),
    );
    const accepted = results.find((result) => result.verdict === 'valid');
    if (accepted) {
      const confidence = Math.min(trust, 0.95);
      context.report('email', { value: accepted.address, method: 'smtp-accepted', confidence, verifies: confidence >= 0.9 });
      const format = tried.find((guess) => guess.email === accepted.address)?.format;
      if (format) this.formats.confirm(domain, format);
      return;
    }
    if (results.every((result) => result.verdict === 'invalid')) return;
    // Nobody can tell whether the address exists, but the colleagues write theirs that way: likely, and said so.
    if (known && catchAll) return context.report('email', { value: tried[0]!.email, method: 'domain-format', confidence: Math.min(trust, 0.7) });
    // The server accepts anything: the usual addresses are shown as what they are, guesses, and none is chosen.
    if (catchAll)
      for (const { email, format } of tried.slice(0, 3))
        context.report('email', { value: email, method: 'catch-all', label: format, confidence: 0.3, candidate: true });
    else
      context.unknown(
        'email',
        results.some((result) => result.retryable),
      );
  }

  private allowed(context: SourceContext, domain: string, list: readonly Guess[]) {
    return list.map(({ local, format }) => ({ email: `${local}@${domain}`, format })).filter(({ email }) => !context.refuses({ email }));
  }
}
