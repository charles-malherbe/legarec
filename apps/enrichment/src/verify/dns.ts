import { Resolver } from 'node:dns/promises';

/** What DNS says of a domain, for mail. */
export type MailHosts =
  /** The hosts to try, by priority; `viaMx` false when they come from the A/AAAA fallback of RFC 5321 (the domain itself). */
  | { kind: 'hosts'; hosts: string[]; viaMx: boolean }
  /** NXDOMAIN, and a resolver that does answer for a known domain: the domain does not exist. */
  | { kind: 'no-domain' }
  /** « Null MX » of RFC 7505: the domain says it takes no mail. */
  | { kind: 'null-mx' }
  /** The domain exists, but has neither MX nor address. */
  | { kind: 'no-host' }
  /** Timeout, a resolver that fails or is down: nothing can be said. */
  | { kind: 'unknown'; why: 'timeout' | 'resolver' };

/** The four questions asked to DNS, so that the tests answer them. */
export interface DnsClient {
  resolveMx(domain: string): Promise<{ exchange: string; priority: number }[]>;
  resolve4(domain: string): Promise<string[]>;
  resolve6(domain: string): Promise<string[]>;
}

/** The resolver of the system, with one try and a timeout per question (ENRICHMENT_DNS_TIMEOUT). */
export function systemDns(timeoutSeconds: number): DnsClient {
  const resolver = new Resolver({ timeout: timeoutSeconds * 1000, tries: 1 });
  return {
    resolveMx: (domain) => resolver.resolveMx(domain),
    resolve4: (domain) => resolver.resolve4(domain),
    resolve6: (domain) => resolver.resolve6(domain),
  };
}

const codeOf = (error: unknown) => (error as { code?: unknown } | null)?.code;
/** NXDOMAIN, as Node says it. */
const isNoDomain = (error: unknown) => codeOf(error) === 'ENOTFOUND';
/** The name exists, without a record of that type. */
const isNoData = (error: unknown) => codeOf(error) === 'ENODATA';
const isTimeout = (error: unknown) => codeOf(error) === 'ETIMEOUT';

/** The domain asked to check the resolver itself before believing a NXDOMAIN. */
export const KNOWN_DOMAIN = 'gmail.com';
const RESOLVER_CHECK_MS = 60_000;

/**
 * The mail hosts of a domain (RFC 5321 § 5.1): its MX by priority, else its own A/AAAA; a « null MX » refuses mail. A
 * NXDOMAIN is believed only if the resolver still answers for a known domain (checked at most once a minute): a broken
 * resolver says « unknown », never « does not exist ».
 */
export class MailDns {
  private resolverCheck: { ok: boolean; at: number } | null = null;

  constructor(
    private readonly dns: DnsClient,
    private readonly now: () => number = Date.now,
  ) {}

  async hostsOf(domain: string): Promise<MailHosts> {
    let records: { exchange: string; priority: number }[];
    try {
      records = await this.dns.resolveMx(domain);
    } catch (error) {
      if (isNoDomain(error)) return (await this.resolverWorks()) ? { kind: 'no-domain' } : { kind: 'unknown', why: 'resolver' };
      if (!isNoData(error)) return { kind: 'unknown', why: isTimeout(error) ? 'timeout' : 'resolver' };
      records = [];
    }
    // RFC 7505: a single MX, of priority 0, whose host is the root (« . », given empty by Node).
    if (records.length === 1 && ['', '.'].includes(records[0]?.exchange ?? '')) return { kind: 'null-mx' };
    const hosts = [...records]
      .filter((record) => record.exchange && record.exchange !== '.')
      .sort((a, b) => a.priority - b.priority)
      .map((record) => record.exchange.toLowerCase().replace(/\.$/u, ''));
    if (hosts.length) return { kind: 'hosts', hosts: [...new Set(hosts)], viaMx: true };
    // No MX: the domain itself, if it has an address.
    const [v4, v6] = await Promise.all([this.addresses(() => this.dns.resolve4(domain)), this.addresses(() => this.dns.resolve6(domain))]);
    if (v4 === 'unknown' && v6 === 'unknown') return { kind: 'unknown', why: 'timeout' };
    if ((Array.isArray(v4) && v4.length) || (Array.isArray(v6) && v6.length)) return { kind: 'hosts', hosts: [domain], viaMx: false };
    return v4 === 'unknown' || v6 === 'unknown' ? { kind: 'unknown', why: 'resolver' } : { kind: 'no-host' };
  }

  private async addresses(ask: () => Promise<string[]>): Promise<string[] | 'unknown'> {
    try {
      return await ask();
    } catch (error) {
      return isNoData(error) || isNoDomain(error) ? [] : 'unknown';
    }
  }

  /** Whether the MX of a domain everybody knows resolve; the answer kept a minute. */
  private async resolverWorks(): Promise<boolean> {
    const now = this.now();
    if (this.resolverCheck && now - this.resolverCheck.at < RESOLVER_CHECK_MS) return this.resolverCheck.ok;
    let ok: boolean;
    try {
      ok = (await this.dns.resolveMx(KNOWN_DOMAIN)).length > 0;
    } catch {
      ok = false;
    }
    this.resolverCheck = { ok, at: now };
    return ok;
  }
}
