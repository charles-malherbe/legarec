import { Resolver } from 'node:dns/promises';
import { BlockList, isIPv4 } from 'node:net';

/** What is asked to DNS about ourselves. */
export interface IdentityDns {
  resolve4(name: string): Promise<string[]>;
  reverse(address: string): Promise<string[]>;
  resolveTxt(name: string): Promise<string[][]>;
  resolveMx(name: string): Promise<{ exchange: string; priority: number }[]>;
}
export const systemIdentityDns = (): IdentityDns => new Resolver({ timeout: 5_000, tries: 2 });

export type IdentityFault = 'address' | 'reverse' | 'spf' | 'return-path' | 'main-domain';

/** The domain the firm writes from: a probe never uses it, so that its reputation is never at stake. */
const MAIN_DOMAIN = 'legarec.fr';

/**
 * Whether we introduce ourselves to the mail servers as an honest one does: the name of the greeting leads to the address we
 * call from, that address leads back to the name, the domain of MAIL FROM allows it (SPF) and receives its answers (MX).
 * Anything else gets the address of the server listed as a spammer: the probe then stays off. An empty list: all is well.
 */
export async function identityFaults(who: { helo: string; mailFrom: string; address: string }, dns: IdentityDns): Promise<IdentityFault[]> {
  const domain = who.mailFrom.slice(who.mailFrom.lastIndexOf('@') + 1).toLowerCase();
  const helo = who.helo.toLowerCase();
  const none = () => [];
  const same = (name: string) => name.toLowerCase().replace(/\.$/u, '') === helo;
  const [addresses, names, texts, hosts] = await Promise.all([
    dns.resolve4(helo).catch(none),
    isIPv4(who.address) ? dns.reverse(who.address).catch(none) : [],
    dns.resolveTxt(domain).catch(none),
    dns.resolveMx(domain).catch(none),
  ]);
  const spf = texts.map((parts) => parts.join('')).filter((text) => /^v=spf1(?:\s|$)/iu.test(text));
  return [
    ...(addresses.length === 1 && addresses[0] === who.address ? [] : ['address' as const]),
    ...(names.length === 1 && names.every(same) ? [] : ['reverse' as const]),
    // Two SPF records are none (RFC 7208).
    ...(spf.length === 1 && allows(spf[0]!, who.address, domain === helo) ? [] : ['spf' as const]),
    ...(hosts.some((host) => host.exchange) ? [] : ['return-path' as const]),
    ...(domain === MAIN_DOMAIN || helo === MAIN_DOMAIN ? ['main-domain' as const] : []),
  ];
}

/** The plain cases only: `ip4:` with our address or its network, `a` when the domain is our own name. No include is followed. */
function allows(spf: string, address: string, own: boolean): boolean {
  return spf
    .toLowerCase()
    .split(/\s+/u)
    .slice(1)
    .some((term) => {
      if (/^\+?a$/u.test(term)) return own;
      const [, network = '', bits] = /^\+?ip4:([\d.]+)(?:\/(\d+))?$/u.exec(term) ?? [];
      if (!isIPv4(network) || Number(bits ?? 32) > 32) return false;
      const list = new BlockList();
      list.addSubnet(network, Number(bits ?? 32));
      return list.check(address);
    });
}
