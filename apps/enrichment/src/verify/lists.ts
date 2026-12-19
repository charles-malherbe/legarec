import { readFileSync } from 'node:fs';
import { normalizeDomain } from '../optout/normalize';
import { similarity } from './similarity';

/** A few well known throwaway services; the file of the service adds the rest (ENRICHMENT_DISPOSABLE_DOMAINS_FILE). */
const BUILT_IN_DISPOSABLE = [
  '10minutemail.com',
  '20minutemail.com',
  'discard.email',
  'dispostable.com',
  'emailondeck.com',
  'fakeinbox.com',
  'getairmail.com',
  'getnada.com',
  'guerrillamail.com',
  'guerrillamail.net',
  'jetable.org',
  'mailcatch.com',
  'maildrop.cc',
  'mailinator.com',
  'mailnesia.com',
  'mintemail.com',
  'mohmal.com',
  'mytemp.email',
  'sharklasers.com',
  'spambox.us',
  'temp-mail.org',
  'tempail.com',
  'tempmail.com',
  'tempr.email',
  'throwawaymail.com',
  'trashmail.com',
  'yopmail.com',
  'yopmail.fr',
];

/** The free mailboxes of the public, French ones first: an address there is a person's, rarely a company's. */
export const FREE_PROVIDERS = [
  'gmail.com',
  'googlemail.com',
  'hotmail.com',
  'hotmail.fr',
  'outlook.com',
  'outlook.fr',
  'live.com',
  'live.fr',
  'msn.com',
  'yahoo.com',
  'yahoo.fr',
  'icloud.com',
  'me.com',
  'aol.com',
  'aol.fr',
  'orange.fr',
  'wanadoo.fr',
  'free.fr',
  'sfr.fr',
  'neuf.fr',
  'bbox.fr',
  'laposte.net',
  'gmx.fr',
  'gmx.com',
  'proton.me',
  'protonmail.com',
  'tutanota.com',
  'zoho.com',
];

/** A mailbox of a function, not of a person: its owner changes, and it is often read by several. */
const ROLES = new Set([
  'abuse',
  'accounting',
  'admin',
  'administratif',
  'administration',
  'bonjour',
  'billing',
  'careers',
  'comptabilite',
  'compta',
  'commercial',
  'contact',
  'direction',
  'donotreply',
  'do-not-reply',
  'emploi',
  'facturation',
  'factures',
  'finance',
  'hello',
  'help',
  'hostmaster',
  'info',
  'infos',
  'information',
  'jobs',
  'juridique',
  'mail',
  'marketing',
  'no-reply',
  'noreply',
  'office',
  'postmaster',
  'presse',
  'press',
  'recrutement',
  'rh',
  'sales',
  'secretariat',
  'service.client',
  'serviceclient',
  'support',
  'team',
  'webmaster',
]);

/** The similarity from which a domain is taken for a typing error of a free mailbox (« gmial.com »). */
export const SUGGESTION_THRESHOLD = 0.82;

/** `sales+fr` is the role `sales`: what comes after a « + » is a tag of the same mailbox. */
export function isRole(local: string): boolean {
  return ROLES.has(local.toLowerCase().split('+')[0] ?? '');
}

export function isFreeProvider(domain: string): boolean {
  return FREE_PROVIDERS.includes(domain);
}

/** The free mailbox this domain was most likely meant to be, or null: never for a domain that is one of them. */
export function suggestDomain(domain: string): string | null {
  if (isFreeProvider(domain)) return null;
  let best: { domain: string; score: number } | null = null;
  for (const candidate of FREE_PROVIDERS) {
    const score = similarity(domain, candidate);
    if (score >= SUGGESTION_THRESHOLD && (!best || score > best.score)) best = { domain: candidate, score };
  }
  return best?.domain ?? null;
}

/** The domains of throwaway mailboxes: the built-in list, then the file, one domain a line (« # » starts a comment). */
export class DisposableDomains {
  private readonly domains = new Set(BUILT_IN_DISPOSABLE);

  /** Reads the file once, at start; a missing file leaves the built-in list alone (said by `loaded`). */
  static load(path: string | null): DisposableDomains {
    const list = new DisposableDomains();
    if (!path) return list;
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      return list;
    }
    for (const line of text.split(/\r?\n/u)) {
      const domain = normalizeDomain(line.replace(/#.*$/u, ''));
      if (domain) list.domains.add(domain);
    }
    return list;
  }

  get size(): number {
    return this.domains.size;
  }

  /** `mail.yopmail.com` is as throwaway as `yopmail.com`. */
  has(domain: string): boolean {
    const labels = domain.split('.');
    for (let index = 0; index < labels.length - 1; index += 1) if (this.domains.has(labels.slice(index).join('.'))) return true;
    return false;
  }
}
