import { randomBytes } from 'node:crypto';
import type { OptOutList } from '../optout/optout';
import type { MailDns, MailHosts } from './dns';
import type { DailyProbes } from './limits';
import { KeyedSemaphore, Semaphore, TtlCache } from './limits';
import type { DisposableDomains } from './lists';
import { isFreeProvider, isRole, suggestDomain } from './lists';
import { probeHost, type Connector, type ProbeOutcome, type Reply } from './smtp';
import { parseAddress } from './syntax';

export type Status = 'deliverable' | 'undeliverable' | 'risky' | 'unknown';
export type SmtpCheck = 'accepted' | 'rejected' | 'unknown' | 'skipped';

/** The answer of `POST /v1/verify`, field for field. */
export interface Verification {
  email: string;
  normalized: string | null;
  status: Status;
  reason: string;
  score: number;
  suggestion: string | null;
  checks: {
    syntax: boolean;
    domain_exists: boolean | null;
    mx_records: boolean | null;
    mx_hosts: string[];
    smtp_check: SmtpCheck;
    smtp_code: number | null;
    smtp_message: string | null;
    accept_all: boolean | null;
    disposable: boolean;
    role: boolean;
    free_provider: boolean;
  };
  duration_ms: number;
}

export interface VerifierSettings {
  /** The SMTP probe of the server (ENRICHMENT_SMTP_CHECK); off, a request asking for it gets `skipped`. */
  smtpEnabled: boolean;
  helo: string;
  mailFrom: string;
  port: number;
  timeoutMs: number;
  /** Mail hosts tried at most, by priority. */
  maxMx: number;
  /** SMTP conversations at once, all hosts together. */
  concurrency: number;
  /** SMTP conversations at once with one host. */
  perHost: number;
  /** Life of what DNS and the servers said (MX, catch-all), in memory. */
  cacheTtlMs: number;
}

export interface VerifierParts {
  dns: MailDns;
  connect: Connector;
  disposable: DisposableDomains;
  optOut: OptOutList;
  probes: DailyProbes;
  settings: VerifierSettings;
  now?: () => number;
  /** The local part of the address that cannot exist, asked to tell a catch-all server. */
  randomLocal?: () => string;
}

/**
 * Words of a refusal that is about us (our address, our name, our rate), not about the recipient: such a 5xx says nothing of
 * the mailbox, and the other hosts of the domain would answer the same.
 */
const BLOCKED =
  /spamhaus|blacklist|black list|blocklist|block list|blocked|policy|\brbl\b|\bptr\b|reverse dns|rdns|\bhelo\b|rate limit|too many|try again later|access denied/iu;

/** A reply about us rather than about the recipient: one of the words, or an enhanced code of policy (5.7.x). */
export function isBlocking(reply: Reply): boolean {
  return BLOCKED.test(reply.text) || reply.enhanced?.startsWith('5.7.') === true;
}

const BASE: Record<Status, number> = { deliverable: 95, risky: 55, unknown: 40, undeliverable: 0 };

/** 0 to 100: the base of the status, less 30 for a throwaway address, 10 for a role, 20 for a likely typing error. */
export function scoreOf(status: Status, flags: { disposable: boolean; role: boolean; suggestion: string | null }): number {
  if (status === 'undeliverable') return 0;
  const score = BASE[status] - (flags.disposable ? 30 : 0) - (flags.role ? 10 : 0) - (flags.suggestion ? 20 : 0);
  return Math.max(0, Math.min(100, score));
}

/** Of one address, what the conversation with the servers of its domain said. */
interface Probe {
  check: SmtpCheck;
  reply: Reply | null;
  acceptAll: boolean | null;
  reason: string;
}

/** For lot 7: what a server said of one address among several of the same domain. */
export interface DomainProbe {
  address: string;
  verdict: 'valid' | 'invalid' | 'catch-all' | 'unknown';
  /** A 4xx (greylisting): asking later may answer. */
  retryable: boolean;
}

const ok = (reply: Reply) => reply.code >= 200 && reply.code < 300;
const permanent = (reply: Reply) => reply.code >= 500;
/** What a server said, as it is given back: one line, 300 characters at most. */
const said = (reply: Reply | null) => (reply ? reply.text.replace(/\s+/gu, ' ').slice(0, 300) : null);

/**
 * Checks an address without ever sending mail: syntax, flags, DNS, then, when asked and allowed, a conversation with its
 * mail servers that stops after RCPT TO. The opt-out list is read before any question to DNS or to a server, and again
 * before answering. Usable without Nest: the HTTP routes and the sources of the enrichment share this one.
 */
export class Verifier {
  private readonly dnsCache: TtlCache<MailHosts>;
  private readonly catchAll: TtlCache<boolean>;
  private readonly all: Semaphore;
  private readonly hosts: KeyedSemaphore;
  private readonly now: () => number;
  private readonly randomLocal: () => string;

  constructor(private readonly parts: VerifierParts) {
    this.now = parts.now ?? Date.now;
    this.dnsCache = new TtlCache(parts.settings.cacheTtlMs, this.now);
    this.catchAll = new TtlCache(parts.settings.cacheTtlMs, this.now);
    this.all = new Semaphore(parts.settings.concurrency);
    this.hosts = new KeyedSemaphore(parts.settings.perHost);
    this.randomLocal = parts.randomLocal ?? (() => `zz-${randomBytes(12).toString('base64url').replace(/[-_]/gu, 'x').slice(0, 16).toLowerCase()}`);
  }

  get smtpEnabled(): boolean {
    return this.parts.settings.smtpEnabled;
  }

  async verify(email: string, options: { smtp?: boolean } = {}): Promise<Verification> {
    const started = this.now();
    const address = parseAddress(email);
    const answer = (
      status: Status,
      reason: string,
      checks: Partial<Verification['checks']>,
      flags = { disposable: false, role: false, suggestion: null as string | null },
    ): Verification => ({
      email,
      normalized: address?.normalized ?? null,
      status,
      reason,
      score: scoreOf(status, flags),
      suggestion: flags.suggestion,
      checks: {
        syntax: Boolean(address),
        domain_exists: null,
        mx_records: null,
        mx_hosts: [],
        smtp_check: 'skipped',
        smtp_code: null,
        smtp_message: null,
        accept_all: null,
        disposable: flags.disposable,
        role: flags.role,
        free_provider: Boolean(address && isFreeProvider(address.domain)),
        ...checks,
      },
      duration_ms: Math.max(0, Math.round(this.now() - started)),
    });
    if (!address) return answer('undeliverable', 'Syntaxe invalide.', {});
    const flags = {
      disposable: this.parts.disposable.has(address.domain),
      role: isRole(address.local),
      suggestion: suggestDomain(address.domain),
    };
    const refused = () => this.parts.optOut.refusals({ email: address.normalized }).length > 0;
    if (refused()) return answer('unknown', 'Adresse ou domaine opposé au traitement : rien n’a été vérifié.', {}, flags);

    const hosts = await this.hostsOf(address.domain);
    if (hosts.kind === 'no-domain') return answer('undeliverable', 'Le domaine n’existe pas.', { domain_exists: false, mx_records: false }, flags);
    if (hosts.kind === 'null-mx')
      return answer('undeliverable', 'Le domaine déclare ne recevoir aucun e-mail (null MX).', { domain_exists: true, mx_records: false }, flags);
    if (hosts.kind === 'no-host')
      return answer('undeliverable', 'Le domaine n’a ni serveur de messagerie ni adresse.', { domain_exists: true, mx_records: false }, flags);
    if (hosts.kind === 'unknown')
      return answer('unknown', hosts.why === 'timeout' ? 'Le DNS n’a pas répondu à temps.' : 'Le résolveur DNS ne répond pas : rien n’est sûr.', {}, flags);
    const dnsChecks = { domain_exists: true, mx_records: hosts.viaMx, mx_hosts: hosts.hosts };

    if (flags.disposable) return answer('risky', 'Adresse jetable : aucun test SMTP.', dnsChecks, flags);
    if (options.smtp === false) return answer('unknown', 'Domaine valide ; adresse non testée (test SMTP non demandé).', dnsChecks, flags);
    if (!this.smtpEnabled) return answer('unknown', 'Domaine valide ; le test SMTP est désactivé sur ce serveur.', dnsChecks, flags);
    // The list may have changed during the DNS questions.
    if (refused()) return answer('unknown', 'Adresse ou domaine opposé au traitement : rien n’a été vérifié.', {}, flags);

    const probe = await this.probeAddress(address.normalized, address.domain, hosts.hosts);
    if (refused()) return answer('unknown', 'Adresse ou domaine opposé au traitement : rien n’a été vérifié.', {}, flags);
    const smtpChecks = {
      ...dnsChecks,
      smtp_check: probe.check,
      smtp_code: probe.reply?.code ?? null,
      smtp_message: said(probe.reply),
      accept_all: probe.acceptAll,
    };
    if (probe.check === 'rejected') return answer('undeliverable', probe.reason, smtpChecks, flags);
    if (probe.check !== 'accepted') return answer('unknown', probe.reason, smtpChecks, flags);
    // Accepted, but nobody knows whether this server ever refuses: that says nothing of the address.
    if (probe.acceptAll === null)
      return answer('unknown', 'Adresse acceptée, mais le serveur n’a pas laissé vérifier qu’il en refuse d’autres : rien n’est sûr.', smtpChecks, flags);
    if (probe.acceptAll) return answer('risky', 'Serveur qui accepte toutes les adresses (catch-all) : adresse non confirmée.', smtpChecks, flags);
    return answer('deliverable', 'Adresse acceptée par le serveur de messagerie.', smtpChecks, flags);
  }

  /** The hosts of a domain, kept for the life of the cache when DNS gave a sure answer. */
  private async hostsOf(domain: string): Promise<MailHosts> {
    const known = this.dnsCache.get(domain);
    if (known) return known;
    const hosts = await this.parts.dns.hostsOf(domain);
    if (hosts.kind !== 'unknown') this.dnsCache.set(domain, hosts);
    return hosts;
  }

  /**
   * One conversation with one host, within the limits shared by every caller: the place at that host first, so that a slow
   * one keeps none of the places of the others. Each connection counts in the limit of the day, those that fail included.
   */
  private async converse(domain: string, host: string, next: Parameters<typeof probeHost>[1]['next']): Promise<ProbeOutcome | { kind: 'limited' }> {
    const { settings, probes, connect } = this.parts;
    let limited = false;
    const outcome = await this.hosts.run(host, () =>
      this.all.run(() =>
        probeHost(host, {
          port: settings.port,
          timeoutMs: settings.timeoutMs,
          helo: settings.helo,
          mailFrom: settings.mailFrom,
          connect: (...target) => {
            limited = !probes.take(domain);
            return limited ? Promise.reject(new Error('limit of the day')) : connect(...target);
          },
          next,
        }),
      ),
    );
    return limited ? { kind: 'limited' } : outcome;
  }

  /**
   * The address asked to its hosts in turn (at most ENRICHMENT_SMTP_MAX_MX): an accepted address is followed by a random one
   * of the same domain, unless the domain is already known to accept all. A host out of reach gives way to the next; a
   * refusal about us stops everything.
   */
  private async probeAddress(address: string, domain: string, hosts: string[]): Promise<Probe> {
    for (const host of hosts.slice(0, this.parts.settings.maxMx)) {
      const knownCatchAll = this.catchAll.get(domain);
      const random = `${this.randomLocal()}@${domain}`;
      const outcome = await this.converse(domain, host, (replies) => {
        if (!replies.length) return address;
        const first = replies[0]?.reply;
        return replies.length === 1 && first && ok(first) && knownCatchAll === undefined ? random : null;
      });
      if (outcome.kind === 'limited')
        return { check: 'skipped', reply: null, acceptAll: null, reason: 'Domaine valide ; limite quotidienne de tests SMTP atteinte pour ce domaine.' };
      if (outcome.kind === 'unreachable') continue;
      if (outcome.kind === 'sender-refused')
        return {
          check: 'unknown',
          reply: outcome.reply,
          acceptAll: null,
          reason: 'L’expéditeur du test a été refusé (MAIL FROM) : vérifier ENRICHMENT_SMTP_MAIL_FROM et la réputation de l’adresse IP du serveur.',
        };
      if (outcome.kind === 'refused') {
        if (isBlocking(outcome.reply))
          return {
            check: 'unknown',
            reply: outcome.reply,
            acceptAll: null,
            reason: 'Le serveur refuse notre connexion (adresse IP ou nom bloqués) : rien n’est sûr.',
          };
        continue;
      }
      const first = outcome.replies[0]?.reply;
      if (!first) continue;
      if (ok(first)) {
        const second = outcome.replies[1]?.reply;
        const acceptAll = knownCatchAll ?? (second ? (ok(second) ? true : permanent(second) && !isBlocking(second) ? false : null) : null);
        if (acceptAll !== null) this.catchAll.set(domain, acceptAll);
        return { check: 'accepted', reply: first, acceptAll, reason: '' };
      }
      if (permanent(first)) {
        if (isBlocking(first))
          return {
            check: 'unknown',
            reply: first,
            acceptAll: null,
            reason: 'Le serveur refuse notre test (adresse IP, nom ou débit bloqués), pas l’adresse : rien n’est sûr.',
          };
        return { check: 'rejected', reply: first, acceptAll: null, reason: 'Adresse refusée par le serveur de messagerie.' };
      }
      return { check: 'unknown', reply: first, acceptAll: null, reason: 'Réponse temporaire du serveur (greylisting probable) : réessayer plus tard.' };
    }
    return { check: 'unknown', reply: null, acceptAll: null, reason: 'Aucun serveur de messagerie joignable.' };
  }

  /**
   * For the sources (lot 7): several addresses of one domain asked in one conversation per host, the catch-all checked first
   * with a random address, stopping at the first accepted one. Without the SMTP probe, or past the limit of the day, every
   * address is `unknown`: never `valid` from DNS alone. A refusal about us stops the whole domain at once.
   */
  async probeDomain(domain: string, addresses: readonly string[]): Promise<{ catchAll: boolean | null; results: DomainProbe[] }> {
    const unknown = (list: readonly string[], retryable = false) => list.map((address) => ({ address, verdict: 'unknown' as const, retryable }));
    const allowed = addresses.filter((address) => !this.parts.optOut.refusesEmail(address));
    if (!allowed.length || this.parts.optOut.refusals({ domain }).length) return { catchAll: null, results: [] };
    const hosts = await this.hostsOf(domain);
    if (hosts.kind !== 'hosts') {
      const dead = hosts.kind === 'no-domain' || hosts.kind === 'null-mx' || hosts.kind === 'no-host';
      return {
        catchAll: null,
        results: allowed.map((address) => ({ address, verdict: dead ? ('invalid' as const) : ('unknown' as const), retryable: false })),
      };
    }
    if (!this.smtpEnabled) return { catchAll: null, results: unknown(allowed) };
    const random = `${this.randomLocal()}@${domain}`;
    for (const host of hosts.hosts.slice(0, this.parts.settings.maxMx)) {
      const known = this.catchAll.get(domain);
      const queue = known === undefined ? [random, ...allowed] : [...allowed];
      const outcome = await this.converse(domain, host, (replies) => {
        const last = replies.at(-1);
        if (last && (isBlocking(last.reply) || (last.reply.code >= 400 && last.reply.code < 500))) return null;
        // A catch-all domain: no address tells anything more.
        if (last?.address === random && ok(last.reply)) return null;
        if (last && last.address !== random && ok(last.reply)) return null;
        return queue[replies.length] ?? null;
      });
      if (outcome.kind === 'unreachable' || (outcome.kind === 'refused' && !isBlocking(outcome.reply))) continue;
      if (outcome.kind !== 'replies') return { catchAll: null, results: unknown(allowed) };
      const byAddress = new Map(outcome.replies.map((entry) => [entry.address, entry.reply]));
      const randomReply = byAddress.get(random);
      // « Not now », to the random address or to any other: those not asked yet are to be asked later.
      const last = outcome.replies.at(-1)?.reply;
      const later = last !== undefined && last.code >= 400 && last.code < 500 && !isBlocking(last);
      const catchAll = known ?? (randomReply ? (ok(randomReply) ? true : permanent(randomReply) && !isBlocking(randomReply) ? false : null) : null);
      if (catchAll !== null) this.catchAll.set(domain, catchAll);
      const results = allowed.map((address): DomainProbe => {
        const reply = byAddress.get(address);
        if (catchAll) return { address, verdict: 'catch-all', retryable: false };
        if (!reply) return { address, verdict: 'unknown', retryable: later };
        if (ok(reply)) return { address, verdict: 'valid', retryable: false };
        if (permanent(reply) && !isBlocking(reply)) return { address, verdict: 'invalid', retryable: false };
        return { address, verdict: 'unknown', retryable: !isBlocking(reply) };
      });
      return { catchAll, results: results.filter((result) => !this.parts.optOut.refusesEmail(result.address)) };
    }
    return { catchAll: null, results: unknown(allowed) };
  }
}
