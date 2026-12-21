import { z } from 'zod';
import { safeFetch, type Resolve, type Transport } from '../../net/safe-fetch';
import type { Throttle } from '../../net/throttle';
import { normalizeDomain } from '../../optout/normalize';
import { isForeign } from './known-hosts';

/** Finds sites that may be the one of a company. What it answers is never believed: the legal notice decides. */
export interface SiteSearch {
  domains(question: string, signal: AbortSignal): Promise<string[]>;
}

export const BRAVE = 'https://api.search.brave.com/res/v1/web/search';
const answer = z.object({ web: z.object({ results: z.array(z.object({ url: z.string() })) }).optional() });

/**
 * Brave Search (documentation read on 19/12/2026), off unless a key is given. Asked by POST: the name of the company does not
 * travel in a URL. Only a company is ever searched, never a person.
 */
export class BraveSearch implements SiteSearch {
  constructor(private readonly parts: { key: string; throttle: Throttle; userAgent: string; transport?: Transport; resolve?: Resolve }) {}

  async domains(question: string, signal: AbortSignal): Promise<string[]> {
    const { key, throttle, userAgent, transport, resolve } = this.parts;
    await throttle.turn(signal);
    const response = await safeFetch(BRAVE, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': userAgent, 'X-Subscription-Token': key },
      body: JSON.stringify({ q: question, country: 'FR', search_lang: 'fr', count: 10 }),
      signal,
      maxRedirects: 0,
      transport,
      resolve,
    });
    if (response.status !== 200) throw new Error('search refused');
    const { web } = answer.parse(JSON.parse(response.body.toString('utf8')));
    const domains = (web?.results ?? []).map((item) => normalizeDomain(item.url)).filter((domain): domain is string => domain !== null && !isForeign(domain));
    return [...new Set(domains)].slice(0, 3);
  }
}
