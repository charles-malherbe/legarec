import { companyName, formatCents, fullName, type CaseStatus } from '@legarec/contracts';
import type { Tone } from '../ui/theme';

/** The same tones as the web portal (STATUS_TONE of DashboardPage). */
export const STATUS_TONE: Record<CaseStatus, Tone> = {
  OVERDUE: 'danger',
  PROMISE: 'warning',
  REMINDER: 'info',
  DISPUTE: 'violet',
  SETTLED: 'success',
  PLAN: 'warning',
  FORMAL_NOTICE: 'danger',
  LITIGATION: 'danger',
  NEW: 'neutral',
  LOST: 'neutral',
  INSOLVENCY: 'danger',
  UNREACHABLE: 'warning',
  ON_HOLD: 'violet',
};
export const debtorName = ({ name, identifier }: { name: string; identifier: string }) => (identifier === 'Particulier' ? fullName(name) : companyName(name));
/** To the nearest euro in the lists and the figures; the cents are read in the file. */
export const euros = (cents: number) => formatCents(cents, { decimals: 'never' });
export const late = (days: number | null) => (days === null || days <= 0 ? null : `${days}\u00a0j de retard`);
/** « 64 j » and « 48 200 € » never break between the number and its unit. */
export const together = (text: string) => text.replace(/(\d) (?=j\b|€)/gu, '$1\u00a0');
export const count = (value: number) => value.toLocaleString('fr-FR');

const PAGES = new Set([
  '/',
  '/debiteurs',
  '/debiteurs/nouveau',
  '/debiteurs/import',
  '/creanciers',
  '/creanciers/nouveau',
  '/documents',
  '/documents/rediger',
  '/documents/courriers',
  '/notifications',
  '/relances',
  '/echeanciers',
  '/appels',
  '/e-mails',
  '/sms',
  '/contentieux',
  '/aide',
  '/compte',
  '/parametres/champs-de-fusion',
  '/enrichissement',
  '/facturation',
  '/equipe',
  '/rapports',
  '/tresorerie',
]);
/** Their address says which part to show: kept, the anchor under the name `ancre`. */
const WITH_PARTS = /^\/(?:compte|aide(?:\/[\w-]+)?|parametres\/modeles)$/u;
/** Paramètres, a section of it, and the same for Paramètres techniques. */
const SETTINGS = /^\/parametres(?:\/techniques)?(?:\/[\w-]+)?$/u;
const TEMPLATE = /^\/parametres\/modeles\/(?:e-mails\/)?[\w-]+$/u;
/** Where a link of the server leads in the application; null for a page that only the web portal has. */
export function routeOf(href: string): string | null {
  const [path = ''] = href.split(/[?#]/u);
  if (WITH_PARTS.test(path)) return partsOf(href);
  // The bank and the commission of the treasury, under the former address the notifications still give.
  if (path === '/comptabilite') return `/tresorerie?onglet=${href.includes('onglet=banque') ? 'banque' : 'commission'}`;
  if (/^\/(?:debiteurs|creanciers)\/(?!nouveau$|import$|modifier$)[\w-]+$/u.test(path)) return path;
  return PAGES.has(path) || SETTINGS.test(path) || TEMPLATE.test(path) ? path : null;
}
function partsOf(href: string) {
  const [page = '', anchor] = href.split('#');
  return anchor ? `${page}${page.includes('?') ? '&' : '?'}ancre=${anchor}` : page;
}
