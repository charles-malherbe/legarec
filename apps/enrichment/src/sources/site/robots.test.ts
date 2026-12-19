import { describe, expect, it } from 'vitest';
import { parseRobots } from './robots';

const robots = (text: string) => parseRobots(text, 'LegarecEnrichment');

describe('robots.txt (RFC 9309)', () => {
  it.each([
    ['', '/contact', true],
    ['User-agent: *\nDisallow:', '/contact', true],
    ['User-agent: *\nDisallow: /', '/contact', false],
    ['User-agent: *\nDisallow: /prive', '/prive/page', false],
    ['User-agent: *\nDisallow: /prive', '/public', true],
    // The longest rule wins, and « allow » on a tie.
    ['User-agent: *\nDisallow: /a\nAllow: /a/b', '/a/b/c', true],
    ['User-agent: *\nDisallow: /a\nAllow: /a', '/a', true],
    // Our own group replaces the general one.
    ['User-agent: *\nDisallow: /\n\nUser-agent: legarecenrichment\nDisallow: /prive', '/contact', true],
    ['User-agent: *\nAllow: /\n\nUser-Agent: autre\nUser-agent: LegarecEnrichment\nDisallow: /', '/contact', false],
    ['User-agent: AutreRobot\nDisallow: /', '/contact', true],
    ['User-agent: *\nDisallow: /*.php$', '/page.php', false],
    ['User-agent: *\nDisallow: /*.php$', '/page.php?a=1', true],
    ['User-agent: *\nDisallow: /*/edit', '/fiche/12/edit', false],
    ['\uFEFFUser-agent: * # tous\r\nDisallow: /contact # non\r\nligne sans sens', '/contact', false],
  ])('%j, %s → %s', (text, path, allowed) => expect(robots(text).allows(path)).toBe(allowed));

  it('reads the delay asked, and stays quick on a hostile pattern', () => {
    expect(robots('User-agent: *\nCrawl-delay: 2.5').delay).toBe(2.5);
    const start = performance.now();
    expect(robots(`User-agent: *\nDisallow: /${'*a'.repeat(2_000)}$`).allows(`/${'a'.repeat(5_000)}b`)).toBe(true);
    expect(performance.now() - start).toBeLessThan(200);
  });
});
