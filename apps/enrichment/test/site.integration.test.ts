import { describe, expect, it } from 'vitest';
import { Digests } from '../src/crypto/digest';
import { Enricher } from '../src/enrich/enricher';
import { recordInput } from '../src/model/fields';
import { OptOutList } from '../src/optout/optout';
import { SiteCrawler } from '../src/sources/site/crawler';
import { SiteSource } from '../src/sources/site/site';
import { Cache } from '../src/storage/cache';
import { openDatabase } from '../src/storage/database';

const db = openDatabase(':memory:');
const digests = new Digests('test-only-hash-key-0123456789abcdef');
const crawler = new SiteCrawler({ cache: new Cache(db, digests, 1), digests, userAgent: 'LegarecEnrichment/1.0 (+https://legarec.fr)', maxPages: 5 });
const quiet = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
const enricher = new Enricher([[new SiteSource(crawler)]], new OptOutList(db, digests), quiet);

/** Our own site: nobody else is visited by a test. */
describe('a real site', () => {
  it('is read from the home page to the legal notice', { timeout: 60_000 }, async () => {
    const { fields } = await enricher.enrich(recordInput.parse({ website: 'legarec.fr', company: 'Legarec' }), { overwrite: false, timeoutMs: 40_000 });
    console.info(Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, `${field.status} ${field.method}`])));
    expect(['VERIFIED', 'PROBABLE']).toContain(fields.domain?.status);
  });
});
