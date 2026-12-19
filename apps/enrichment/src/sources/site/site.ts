import type { Source, SourceContext } from '../../enrich/source';
import { nameSimilarity, plain, SILENT } from '../registry/matching';
import { SiteUnavailable, type SiteCrawler, type SiteFacts, type Visit } from './crawler';
import { genericRank } from './extract';
import { HOST_SIRENS, isForeign, isWebmail } from './known-hosts';
import type { SiteSearch } from './search';

const PROVIDES = ['domain', 'siren', 'phone', 'genericEmail', 'address'] as const;

/** How the domain was reached, and how sure it is when the site says nothing of the company. */
interface Lead {
  domain: string;
  method: 'given-site' | 'email-domain' | 'company-name' | 'web-search';
  /** What the lead is worth alone; 0: nothing without the SIREN. */
  alone: number;
}

/**
 * The official site of the company: the given one, else the domain of a professional e-mail, else one that carries the name of
 * the company, which then counts only if its legal notice shows the SIREN (README, « Site officiel »).
 */
export class SiteSource implements Source {
  readonly id = 'website';
  readonly provides = PROVIDES;

  constructor(
    private readonly crawler: SiteCrawler,
    private readonly search: SiteSearch | null = null,
  ) {}

  private leads({ record, known }: Pick<SourceContext, 'record' | 'known'>): Lead[] {
    const given = known('domain') as string | null;
    if (given) return isForeign(given) || isWebmail(given) ? [] : [{ domain: given, method: 'given-site', alone: 0.75 }];
    const email = known('email') as string | null;
    const host = email?.slice(email.lastIndexOf('@') + 1);
    if (host && !isWebmail(host)) return [{ domain: host, method: 'email-domain', alone: 0.7 }];
    if (known('siren') === null) return [];
    return domainsOf([record.company, known('legalName') as string | null]).map((domain) => ({ domain, method: 'company-name', alone: 0 }));
  }

  applies(context: Pick<SourceContext, 'record' | 'known'>): boolean {
    return this.leads(context).length > 0 || (this.search !== null && context.known('siren') !== null && context.known('domain') === null);
  }

  async run(context: SourceContext): Promise<void> {
    const leads = this.leads(context);
    for (const lead of leads) if (await this.follow(context, lead)) return;
    if (!this.search || leads.some((lead) => lead.alone > 0) || context.known('siren') === null) return;
    const name = (context.known('legalName') ?? context.record.company) as string | null;
    if (!name) return;
    const town = context.record.city ?? '';
    const tried = new Set(leads.map((lead) => lead.domain));
    for (const domain of await this.search.domains(`${name} ${town}`.trim(), context.signal)) {
      if (!tried.has(domain) && (await this.follow(context, { domain, method: 'web-search', alone: 0 }))) return;
    }
  }

  /** True when that site is the one of the company, or the only one it can be: the next leads are not followed. */
  private async follow(context: SourceContext, lead: Lead): Promise<boolean> {
    if (context.signal.aborted) return true;
    const names = namesOf(context);
    let visit: Visit;
    try {
      visit = await this.crawler.visit(lead.domain, names, context.record.country, (domain) => context.refuses({ domain }));
    } catch (error) {
      if (!(error instanceof SiteUnavailable)) throw error;
      if (lead.alone === 0) return false;
      // A company may well have an e-mail domain and no site.
      if (lead.method === 'email-domain') context.report('domain', { value: lead.domain, method: lead.method, confidence: 0.6 });
      for (const field of PROVIDES) if (field !== 'siren' && (field !== 'domain' || lead.method === 'given-site')) context.unknown(field, error.retryable);
      return true;
    }
    const { facts, checkedAt } = visit;
    const siren = context.known('siren') as string | null;
    const shown = facts.sirens.find((item) => item.siren === siren && (lead.alone > 0 || !HOST_SIRENS.has(item.siren)));
    // A hosting company is named by its clients: it counts only when it is the one asked.
    const sirens = facts.sirens.filter((item) => !HOST_SIRENS.has(item.siren));
    const base = { sourceUrl: shown?.url ?? facts.url, checkedAt };
    if (shown) {
      const confidence = Math.min(0.97, context.trust('siren') ?? 0);
      context.report('domain', { ...base, value: lead.domain, method: 'siren-on-the-site', confidence, verifies: confidence >= 0.9 });
      this.tell(context, facts, checkedAt, confidence);
      return true;
    }
    if (lead.alone === 0) return false;
    // The site of another company: an agency, a group, a former owner. Nothing of it is taken for the one asked.
    if (siren && sirens.length) {
      for (const field of ['domain', 'phone', 'genericEmail', 'address'] as const) context.unknown(field, false);
      return true;
    }
    const named = names.some((name) => sameName(facts.title, name));
    const own = siren ? null : this.company(context, sirens, checkedAt);
    // The site of a company that says in its legal notice which one it is: nothing more could be asked of it.
    const confidence = own ?? (named ? 0.85 : lead.alone);
    context.report('domain', {
      ...base,
      value: lead.domain,
      method: own ? 'legal-notice' : named ? 'name-on-the-site' : lead.method,
      confidence,
      verifies: confidence >= 0.9,
    });
    this.tell(context, facts, checkedAt, confidence);
    return true;
  }

  /** Nobody knew which company it was: its legal notice says so, and how surely. Null: none is named, or several. */
  private company(context: SourceContext, shown: SiteFacts['sirens'], checkedAt: string): number | null {
    const legal = shown.filter((item) => item.legal);
    const all = legal.length ? legal : shown;
    const sirens = publisherAmong(all);
    // A name was given, that the register could not place: it has yet to recognise this company (second stage).
    const confidence = legal.length ? (context.record.company ? 0.85 : 0.92) : 0.75;
    for (const { siren, url } of sirens) {
      context.report('siren', {
        value: siren,
        method: 'legal-notice',
        confidence,
        verifies: confidence >= 0.9,
        candidate: sirens.length > 1,
        sourceUrl: url,
        checkedAt,
      });
    }
    return sirens.length === 1 ? confidence : null;
  }

  /** What the site publishes, no surer than the site itself. */
  private tell(context: SourceContext, facts: SiteFacts, checkedAt: string, trust: number): void {
    const sure = { 'json-ld': 0.95, 'tel-link': 0.93, text: 0.8 };
    const phones = facts.phones
      .map((phone) => ({ ...phone, confidence: Math.min(trust, sure[phone.from]) }))
      .toSorted((a, b) => b.confidence - a.confidence || b.pages - a.pages);
    const [first, second] = phones;
    // Repeated on more pages, or written by a surer hand: it is the number of the company. Otherwise none is chosen.
    const stands = first && (!second || first.pages > second.pages || sure[first.from] > sure[second.from]);
    for (const phone of phones.slice(0, 5)) {
      const { confidence, from } = phone;
      context.report('phone', {
        value: phone.e164,
        method: from,
        confidence,
        verifies: confidence >= 0.9,
        candidate: stands ? phone !== first : false,
        sourceUrl: phone.url,
        checkedAt,
      });
    }
    const rank = (email: string) => genericRank(email.slice(0, email.lastIndexOf('@'))) >>> 0;
    const [email] = facts.emails.filter(({ value }) => !context.refuses({ email: value })).toSorted((a, b) => rank(a.value) - rank(b.value));
    if (email) {
      const confidence = Math.min(trust, 0.95);
      context.report('genericEmail', { value: email.value, method: 'published', confidence, verifies: confidence >= 0.9, sourceUrl: email.url, checkedAt });
    }
    // The register has the official address: the one of the site serves only where the register says nothing.
    if (facts.address && context.known('address') === null)
      context.report('address', {
        value: facts.address.value,
        method: 'published',
        confidence: Math.min(trust, 0.75),
        sourceUrl: facts.address.url,
        checkedAt,
      });
  }
}

function namesOf({ record, known }: Pick<SourceContext, 'record' | 'known'>): string[] {
  return [record.company, known('legalName') as string | null].filter((name): name is string => Boolean(name)).map((name) => wordsOf(name).join(''));
}
const wordsOf = (name: string) =>
  plain(name.replace(/\(.*$/u, ''))
    .filter((word) => !SILENT.has(word))
    .map((word) => word.toLowerCase());

/** « Exemple | Plombier à Lyon »: one of the parts of the title is the name. */
function sameName(title: string, name: string): boolean {
  return name.length >= 3 && title.split(/\s[|–—:·-]\s|[|–—·]/u).some((part) => nameSimilarity(part, name) >= 0.85);
}

/** The domains a company of that name would have chosen. Few: each one is a visit to somebody. */
export function domainsOf(names: readonly (string | null | undefined)[]): string[] {
  const found = new Set<string>();
  for (const name of names) {
    const words = wordsOf(name ?? '');
    const glued = words.join('');
    if (glued.length < 4 || glued.length > 40 || words.length > 5) continue;
    found.add(`${glued}.fr`);
    if (words.length > 1) found.add(`${words.join('-')}.fr`);
    found.add(`${glued}.com`);
  }
  return [...found].slice(0, 4);
}

/**
 * The company whose site it is, among those a notice names: the publisher that bears the name of the site, else the publisher
 * (the first one named), else the only one that bears the name, else the only one that is not said to be somebody else. All of
 * them when nothing tells them apart.
 */
function publisherAmong(shown: SiteFacts['sirens']): SiteFacts['sirens'] {
  const publishers = shown.filter((item) => item.role === 'publisher');
  const first = publishers.find((item) => item.named) ?? publishers[0];
  if (first) return [first];
  const own = shown.filter((item) => item.role !== 'other');
  const named = own.filter((item) => item.named);
  return named.length === 1 ? named : own.length === 1 ? own : shown;
}
