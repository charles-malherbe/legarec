import { describe, expect, it } from 'vitest';
import { Digests } from '../src/crypto/digest';
import { Enricher } from '../src/enrich/enricher';
import { createLogger } from '../src/logging/logger';
import { recordInput } from '../src/model/fields';
import { Throttle } from '../src/net/throttle';
import { OptOutList } from '../src/optout/optout';
import { RegistryClient } from '../src/sources/registry/client';
import { RegistrySource } from '../src/sources/registry/registry';
import { Cache } from '../src/storage/cache';
import { openDatabase } from '../src/storage/database';

const db = openDatabase(':memory:');
const digests = new Digests('test-only-hash-key-0123456789abcdef');
const client = new RegistryClient({ cache: new Cache(db, digests, 1), throttle: new Throttle(2), userAgent: 'enrichment-integration-test/1.0' });
const enricher = new Enricher([[new RegistrySource(client, 'prospecting')]], new OptOutList(db, digests), createLogger('error'));
const enrich = (record: Record<string, string>) => enricher.enrich(recordInput.parse(record), { overwrite: false, timeoutMs: 20_000 });

/** La Poste: a public company, no personal data needed, and the exception of the SIRET key. */
describe('API Recherche d’entreprises, for real', () => {
  it('knows La Poste by its SIREN', async () => {
    const { fields } = await enrich({ siren: '356 000 000', company: 'La Poste' });
    expect(fields.siren).toMatchObject({ status: 'VERIFIED', source: 'registry' });
    expect(fields.company).toMatchObject({ status: 'VERIFIED' });
    expect(fields.legalName?.value).toBe('LA POSTE');
    expect(fields.headOfficeSiret?.value).toMatch(/^356000000\d{5}$/u);
    expect(fields.createdOn?.value).toBe('1991-01-01');
    expect(fields.administrativeStatus?.value).toBe('ACTIVE');
    // Whichever nomenclature is in force today, its code has its label.
    expect(fields.nafCode?.value).toMatch(/^53\.10[A-Z]$/u);
    expect(fields.nafLabel?.value).toBeTruthy();
    expect(fields.naf2025Code?.value).toMatch(/^53\.10[GHJKLY]$/u);
    expect(fields.naf2025Label?.value).toBeTruthy();
  });

  it('finds it by its name and postal code', async () => {
    const { fields } = await enrich({ company: 'La Poste SA', postalCode: '75015' });
    expect(fields.siren).toMatchObject({ value: '356000000' });
  });

  it('finds nothing for a name that does not exist', async () => {
    expect((await enrich({ company: 'zzqxjk wvkqz' })).fields.siren).toMatchObject({ status: 'NOT_FOUND' });
  });
});
