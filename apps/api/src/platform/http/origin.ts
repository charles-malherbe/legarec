import type { Config } from '../config/config';

/** First segment of the path of each portal: a route cannot leave its own. */
export const PREFIX = {
  staff: '/staff',
  partner: '/partner',
  debtor: '/debtor',
  public: '/public',
  hook: '/hooks',
  service: '/service',
  /** A tool of the firm, with an API key (26/12/2026): read only, never a browser. */
  open: '/open',
  /** What `/open` answers, described for anyone. */
  docs: '/docs',
  health: '/health',
} as const;
export type Portal = keyof typeof PREFIX;

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Portal of a path. Exactly one of the prefixes, in lower case: `/STAFF` is nobody's. */
export function portalOf(path: string): Portal | null {
  const first = `/${path.split('/')[1] ?? ''}`;
  return (Object.keys(PREFIX) as Portal[]).find((portal) => PREFIX[portal] === first) ?? null;
}

export function originOfPortal(portal: Portal, config: Config): string | null {
  if (portal === 'staff') return config.STAFF_PORTAL_URL;
  if (portal === 'partner') return config.PARTNER_PORTAL_URL;
  if (portal === 'debtor') return config.DEBTOR_PORTAL_URL;
  // The public site of the firm (26/12/2026): its form writes to `/public/contact`.
  return portal === 'public' ? config.SITE_URL : null;
}

/** Exactly the origin of the portal, and present for any change: no other page can read an answer or send an order. */
export function acceptsOrigin(portal: Portal, method: string, origin: string | undefined, config: Config): boolean {
  // No page of a browser may hold an API key: a request that names an origin is refused.
  if (portal === 'open') return origin === undefined;
  const expected = originOfPortal(portal, config);
  if (expected === null) return true;
  return origin === undefined ? SAFE.has(method) : origin === expected;
}
