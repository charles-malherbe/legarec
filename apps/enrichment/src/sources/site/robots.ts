/** What a robots.txt allows us (RFC 9309), for the product token of our User-Agent. */
export interface Robots {
  allows(path: string): boolean;
  /** Seconds asked between two pages; 0 when nothing is asked. */
  delay: number;
}

export const ALLOW_ALL: Robots = { allows: () => true, delay: 0 };
export const DENY_ALL: Robots = { allows: () => false, delay: 0 };

interface Group {
  agents: string[];
  rules: { allow: boolean; path: string }[];
  delay: number;
}

/**
 * The groups that name us, all together; without one, those of `*`. The longest rule that matches wins, and « allow » on a tie.
 * A line that is not understood is ignored, as the standard asks.
 */
export function parseRobots(text: string, token: string): Robots {
  const groups: Group[] = [];
  let current: Group | null = null;
  let naming = false;
  for (const line of text.replace(/^\uFEFF/u, '').split(/\r\n|\r|\n/u)) {
    const match = /^\s*([a-z-]+)\s*:\s*(.*)$/iu.exec(line.replace(/#.*$/u, ''));
    if (!match) continue;
    const name = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    if (name === 'user-agent') {
      if (!current || !naming) groups.push((current = { agents: [], rules: [], delay: 0 }));
      current.agents.push(value.toLowerCase());
      naming = true;
      continue;
    }
    if (name !== 'allow' && name !== 'disallow' && name !== 'crawl-delay') continue;
    naming = false;
    if (!current) continue;
    if (name === 'crawl-delay') current.delay = Math.max(0, Number(value) || 0);
    // « Disallow: » with nothing after it forbids nothing.
    else if (value) current.rules.push({ allow: name === 'allow', path: value });
  }
  const named = groups.filter((group) => group.agents.includes(token.toLowerCase()));
  const ours = named.length ? named : groups.filter((group) => group.agents.includes('*'));
  const rules = ours.flatMap((group) => group.rules);
  return {
    delay: Math.max(0, ...ours.map((group) => group.delay)),
    allows: (path) => {
      let best: { allow: boolean; length: number } | null = null;
      for (const rule of rules) {
        if (!matches(rule.path, path)) continue;
        const { length } = rule.path;
        if (!best || length > best.length || (length === best.length && rule.allow)) best = { allow: rule.allow, length };
      }
      return best?.allow ?? true;
    },
  };
}

/** `*` stands for anything, `$` ends the path. Walked by hand: a pattern made into a regular expression could hang the service. */
function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(parts[0]!)) return false;
  let at = parts[0]!.length;
  for (const [index, part] of parts.slice(1).entries()) {
    const last = index === parts.length - 2;
    if (last && anchored) return path.length - part.length >= at && path.endsWith(part);
    const found = path.indexOf(part, at);
    if (found === -1) return false;
    at = found + part.length;
  }
  return !anchored || at === path.length;
}
