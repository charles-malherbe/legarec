import { normalizeDomain, normalizeEmail } from '../../optout/normalize';
import { isSiren, isSiret } from '../../model/siren';
import { plain } from '../registry/matching';
import { readPhone } from '../phone/phone';
import { frenchVatNumber } from '../vat/vat';
import { isWebmail } from './known-hosts';
import type { Page } from './page';

/**
 * Without the part that speaks of the host, which the law puts beside that of the publisher: what follows the word, up to the
 * next title or 400 characters. Its SIREN, its phone and its address are not those of the company.
 */
export function withoutHost(text: string): string {
  return text.replace(
    /h[ée]berg(?:eur|ement|[ée])[^]{0,400}?(?=\n[^\n]{0,40}(?:[ée]dit|directeur|responsable|propri[ée]t|donn[ée]es|cookies|contact|cr[ée]dit|conception)|$)|h[ée]berg(?:eur|ement|[ée])[^]{0,400}/giu,
    '\n',
  );
}

const GAP = '[\\s.\u00A0\u202F]?';
const digits = (count: number) => Array.from({ length: count }, () => '\\d').join(GAP);
const SIRET = new RegExp(`(?<!\\d)${digits(14)}(?!${GAP}\\d)`, 'gu');
const VAT = new RegExp(`\\bFR${GAP}(\\d\\d)${GAP}(${digits(9)})(?!\\d)`, 'giu');
/** Nine digits alone may be anything, a phone number included: they count only beside a word that announces a SIREN. */
const SIREN = new RegExp(`(?:siren|siret|rcs|r\\.c\\.s\\.?|immatricul[ée]e?|registre du commerce)[^\\d\\n]{0,80}(${digits(9)})(?!${GAP}\\d)`, 'giu');

export interface PublishedSiren {
  siren: string;
  /** The name of the site stands just before the number: « Exemple SAS, au capital de…, RCS Paris … » on exemple.fr. */
  named: boolean;
  /** The nearest word before the number says it is the publisher, or, on the contrary, somebody else. Null: nothing says. */
  role: 'publisher' | 'other' | null;
}
const PUBLISHER = /[ée]diteur|[ée]dit[ée]e? (?:et [^.\n]{0,40})?par|publi[ée] par|propri[ée]taire|propri[ée]t[ée] de|exploit[ée] par|vendeur/giu;
const SOMEBODY =
  /cr[ée]ateur|cr[ée][ée]e? par|cr[ée]ation du|conception|con[çc]u par|r[ée]alis[ée]e? par|r[ée]alisation|d[ée]velopp[ée] par|webdesign|agence|prestataire|sous-traitant|m[ée]diat|assur[ée] par|assureur|banque|financement|recrutement|filiale|partenaire/giu;
const lastOf = (pattern: RegExp, text: string) => [...text.matchAll(pattern)].at(-1)?.index ?? -1;
/**
 * The companies a page names by number, outside of what it says of its host. A notice often names others too: the agency that
 * made the site, the mediator, a partner.
 */
export function sirensIn(text: string, domain = ''): PublishedSiren[] {
  const label = domain.split('.').at(-2) ?? '';
  const called = label.replace(/[^a-z0-9]/gu, '');
  const own = withoutHost(text);
  const bare = (value: string) => value.replace(/\D/gu, '');
  const numbers = [
    // The first ones of each kind: no notice names hundreds of companies.
    ...[...own.matchAll(SIRET)].flatMap((match) => (isSiret(bare(match[0])) ? [{ siren: bare(match[0]).slice(0, 9), at: match.index }] : [])),
    ...[...own.matchAll(VAT)].flatMap((match) => {
      const siren = bare(match[2]!);
      return frenchVatNumber(siren) === `FR${match[1]}${siren}` ? [{ siren, at: match.index }] : [];
    }),
    ...[...own.matchAll(SIREN)].map((match) => ({ siren: bare(match[1]!), at: match.index })),
  ]
    .filter(({ siren }) => isSiren(siren))
    .slice(0, 300);
  const found = new Map<string, Omit<PublishedSiren, 'siren'>>();
  for (const { siren, at } of numbers) {
    const before = plain(own.slice(Math.max(0, at - 250), at))
      .join('')
      .toLowerCase();
    const around = own.slice(Math.max(0, at - 400), at);
    const [publisher, somebody] = [lastOf(PUBLISHER, around), lastOf(SOMEBODY, around)];
    const role = publisher === somebody ? null : publisher > somebody ? 'publisher' : 'other';
    const known = found.get(siren);
    found.set(siren, {
      named: (known?.named ?? false) || (called.length >= 3 && before.includes(called)),
      role: known?.role === 'publisher' ? 'publisher' : (role ?? known?.role ?? null),
    });
  }
  return [...found].map(([siren, said]) => ({ siren, ...said }));
}

/** Values read on one page, and their length: the rest is not an address nor a number. */
const READ_MAX = 500;
const VALUE_MAX = 320;

export interface PublishedPhone {
  e164: string;
  type: string;
  /** Structured data, a `tel:` link, the words of the page: from the surest to the least sure. */
  from: 'json-ld' | 'tel-link' | 'text';
}
const PHONE =
  /(?<![\d+])(?:(?:\+|00)\d{1,3}[\s.\u00A0\u202F-]?(?:\(0\)[\s.\u00A0\u202F-]?)?\d(?:[\s.\u00A0\u202F-]?\d){7,11}|0[1-9](?:[\s.\u00A0\u202F-]?\d{2}){4})(?!\d)/gu;

export function phonesIn(page: Page, country: string): PublishedPhone[] {
  const found = new Map<string, PublishedPhone>();
  let read = 0;
  const add = (text: string, from: PublishedPhone['from']) => {
    if ((read += 1) > READ_MAX) return;
    const phone = readPhone(text.slice(0, VALUE_MAX), country);
    if (phone && !found.has(phone.e164)) found.set(phone.e164, { ...phone, from });
  };
  for (const item of organizations(page)) for (const value of strings(item.telephone)) add(value, 'json-ld');
  for (const { href } of page.links) if (/^tel:/iu.test(href)) add(unescaped(href.slice(4)), 'tel-link');
  const own = withoutHost(page.text);
  for (const match of own.matchAll(PHONE)) {
    // A fax answers nobody.
    if (/(?:fax|t[ée]l[ée]copie)[^\d\n]{0,15}$/iu.test(own.slice(Math.max(0, match.index - 30), match.index))) continue;
    add(match[0], 'text');
  }
  return [...found.values()];
}

/** Addresses that belong to a desk, best first: the order is the preference. */
const GENERIC =
  'contact contacts info infos information informations accueil bonjour hello secretariat commercial commerciale ventes vente sales agence bureau boutique magasin direction administration admin adv compta comptabilite facturation service-client serviceclient service.client clients client sav support assistance rh recrutement reservation reservations mairie cabinet office mail courrier'.split(
    ' ',
  );
export const genericRank = (local: string): number => GENERIC.indexOf(local);
const EMAIL = /[a-z0-9][a-z0-9._+-]{0,63}@(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}/giu;
/** Written for a person, not for a machine: « contact [at] exemple.fr », « contact(arobase)exemple(point)fr ». */
const DISGUISED = /\s?[[({]\s?(?:at|arobase|@)\s?[\])}]\s?/giu;

export function emailsIn(page: Page): string[] {
  const text = `${page.text} ${organizations(page)
    .flatMap((item) => strings(item.email))
    .slice(0, READ_MAX)
    .map((value) => value.slice(0, VALUE_MAX))
    .join(' ')}`
    // One space at most anywhere: the patterns below never go back over a long run of them.
    .replace(/\s+/gu, ' ')
    .replace(DISGUISED, '@')
    .replace(/\s?[[({]\s?(?:dot|point|\.)\s?[\])}]\s?/giu, '.');
  const links = page.links.filter(({ href }) => /^mailto:/iu.test(href)).map(({ href }) => unescaped(href.slice(7).split('?', 1)[0]!));
  const found = [...links.flatMap((value) => value.split(/[,;]/u)), ...(text.match(EMAIL) ?? [])]
    .slice(0, READ_MAX)
    .map((value) => normalizeEmail(value.replace(/^mailto:/iu, '')));
  // « logo@2x.png » is a picture.
  return [...new Set(found.filter((value): value is string => value !== null && !/\.(?:png|jpe?g|gif|svg|webp|avif|css|js)$/u.test(value)))];
}

/**
 * Whether a published address is the company's desk: a generic name at its own domain, or, for those who have no other, an
 * address at a webmail that carries a generic name or the name of the company. Anything else names a person.
 */
export function isCompanyAddress(email: string, domain: string, names: readonly string[]): boolean {
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const host = email.slice(at + 1);
  const bare = (value: string) => value.replace(/[^a-z0-9]/gu, '');
  if (host === domain || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`)) return genericRank(local) >= 0;
  return isWebmail(host) && (genericRank(local) >= 0 || names.some((name) => name.length >= 5 && bare(local).includes(bare(name))));
}

const STREET =
  /\b\d{1,4}(?:[\s,]{0,3}(?:bis|ter|quater|[a-d]\b))?[\s,]{1,3}(?:rue|avenue|av\.|boulevard|bd\.?|place|chemin|route|impasse|all[ée]e|quai|cours|square|passage|zone|parc|lieu[- ]dit|mont[ée]e|sentier|voie)\b[^\n\d]{2,80}[\s,\n-]{1,4}\d{5}\s{1,3}[\p{Lu}][\p{L}'’ -]{1,40}/giu;

export function addressIn(page: Page, legal: boolean): string | null {
  for (const item of organizations(page)) {
    for (const address of list(item.address)) {
      if (typeof address !== 'object' || address === null) continue;
      const { streetAddress, postalCode, addressLocality } = address as Record<string, unknown>;
      const parts = [streetAddress, [postalCode, addressLocality].filter((part) => typeof part === 'string' && part.trim()).join(' ')];
      if (parts.every((part) => typeof part === 'string' && part.trim())) return (parts as string[]).map((part) => part.replace(/\s+/gu, ' ').trim()).join(' ');
    }
  }
  if (!legal) return null;
  // Several addresses in a notice, and nothing says which one is the company's: none.
  const found = [...withoutHost(page.text).matchAll(STREET)].map((match) => match[0].replace(/\s+/gu, ' ').trim());
  return new Set(found.map((item) => /\d{5}/u.exec(item)?.[0])).size === 1 ? (found[0] ?? null) : null;
}

const ORGANIZATION =
  /Organization|Corporation|LocalBusiness|Store|Restaurant|Hotel|Service$|Business$|Dentist|Physician|Attorney|Notary|Contractor|Plumber|Electrician|Locksmith|Agent$|Agency$|Shop$|Salon$|Bakery|Dealer$|Clinic$/u;
/** Only what describes a company: a person, a product or an event may carry a phone number too. */
function organizations(page: Page): Record<string, unknown>[] {
  return page.data.filter((item) => strings(item['@type']).some((type) => ORGANIZATION.test(type)));
}
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined ? [] : [value]);
const strings = (value: unknown): string[] => list(value).filter((item): item is string => typeof item === 'string');

function unescaped(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export type PageKind = 'legal' | 'contact' | 'about';
const KINDS: [PageKind, RegExp][] = [
  ['legal', /mentions?[-_ %0-9a-f]*l[ée]gale|legal[-_ ]?(?:notice|mention)|informations?[-_ ]l[ée]gale|\blegal\b|impressum/iu],
  ['contact', /contact|nous[-_ ]?(?:joindre|[ée]crire)/iu],
  // The seller must say who they are there too.
  ['about', /\bcg[uv]s?\b|conditions[-_ ]?g[ée]n[ée]rales|qui[-_ ]sommes|[àa][-_ ]propos|about/iu],
];

/** The pages worth a visit, best first: the legal notice names the company, the contact page gives the phone. */
export function pagesToVisit(page: Page, base: URL): { url: URL; kind: PageKind }[] {
  const found = page.links.flatMap(({ href, text }) => {
    const kind = KINDS.find(([, pattern]) => pattern.test(text) || pattern.test(unescaped(href)))?.[0];
    if (!kind || !URL.canParse(href, base)) return [];
    const url = new URL(href, base);
    url.hash = '';
    if (
      !/^https?:$/u.test(url.protocol) ||
      normalizeDomain(url.hostname) !== normalizeDomain(base.hostname) ||
      /\.(?:pdf|docx?|jpe?g|png|zip)$/iu.test(url.pathname)
    )
      return [];
    return [{ url, kind }];
  });
  const seen = new Set([base.href]);
  const unique = found.filter(({ url }) => !seen.has(url.href) && seen.add(url.href));
  const rank = (kind: PageKind) => KINDS.findIndex(([name]) => name === kind);
  // One of each kind first: three links to « contact » must not hide the legal notice.
  return unique
    .map((item, index) => ({ ...item, again: unique.slice(0, index).filter((other) => other.kind === item.kind).length }))
    .toSorted((a, b) => a.again - b.again || rank(a.kind) - rank(b.kind))
    .map(({ url, kind }) => ({ url, kind }));
}
