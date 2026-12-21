import { BlockList, isIP } from 'node:net';

/**
 * Every range that is not the public Internet, IPv4 and IPv6: private, loopback, link-local, shared (CGNAT), documentation,
 * benchmarking, multicast, reserved, and the IPv6 forms that carry an IPv4 address inside (mapped, NAT64, 6to4, Teredo),
 * which could lead to a private IPv4 by another road. A crawl, a redirect or a webhook never reaches any of them.
 */
// Two lists: Node checks an IPv4 address against the IPv6 rules too, as ::ffff:a.b.c.d, which ::ffff:0:0/96 would refuse.
const RESERVED_V4 = new BlockList();
const RESERVED_V6 = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  RESERVED_V4.addSubnet(network, bits, 'ipv4');
for (const [network, bits] of [
  ['::', 96], // unspecified, loopback and IPv4-compatible
  ['::ffff:0:0', 96], // IPv4-mapped: refused whole, the embedded address is checked on its own when it comes as IPv4
  ['64:ff9b::', 96], // NAT64
  ['64:ff9b:1::', 48],
  ['100::', 64], // discard
  ['2001::', 23], // IETF protocol assignments, Teredo included
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['3fff::', 20], // documentation (2024)
  ['5f00::', 16], // segment routing
  ['fc00::', 7], // unique local
  ['fe80::', 10], // link-local
  ['fec0::', 10], // site-local, deprecated
  ['ff00::', 8], // multicast
] as const)
  RESERVED_V6.addSubnet(network, bits, 'ipv6');

/** True only for an address of the public Internet. Anything that is not an address at all is not public either. */
export function isPublicAddress(address: string): boolean {
  const plain = address.replace(/^\[|\]$/gu, '').replace(/%.*$/u, '');
  const family = isIP(plain);
  if (family === 0) return false;
  if (family === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/iu.exec(plain);
    if (mapped?.[1]) return false;
    return !RESERVED_V6.check(plain, 'ipv6');
  }
  return !RESERVED_V4.check(plain, 'ipv4');
}
