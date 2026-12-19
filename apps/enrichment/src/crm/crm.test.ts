import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { Enrichment } from '../enrich/enricher';
import type { FieldResult } from '../model/result';
import type { Hop } from '../net/safe-fetch';
import { Airtable } from './airtable';
import { completeCrm, crmMapping, type CrmMapping } from './crm';

const mapping: CrmMapping = {
  airtable: { base: 'appABCDEFGHIJKLMN', table: 'Entreprises' },
  read: { company: 'Société', phone: 'Téléphone' },
  write: { phone: 'Téléphone', siren: 'SIREN', genericEmail: 'E-mail' },
  provenance: 'Enrichissement',
  minimum: 'VERIFIED',
};
const said = (value: string, status: FieldResult['status'] = 'VERIFIED'): FieldResult => ({
  value,
  status,
  confidence: 0.92,
  source: 'website',
  sourceUrl: 'https://exemple.fr/contact',
  method: 'tel-link',
  checkedAt: '2026-12-19T10:00:00.000Z',
  retryable: false,
});
const found: Enrichment = {
  complete: true,
  fields: { phone: said('+33199001234'), siren: said('732829320'), genericEmail: said('contact@exemple.fr', 'PROBABLE') },
};

/** A base in memory, that answers as Airtable does. */
function base(records: Record<string, Record<string, unknown>>, options: { refuse?: number[] } = {}) {
  const hops: Hop[] = [];
  const refuse = [...(options.refuse ?? [])];
  const pauses: number[] = [];
  const airtable = new Airtable({
    token: 'test-token',
    base: mapping.airtable.base,
    table: mapping.airtable.table,
    userAgent: 'Test/1.0',
    resolve: async () => [{ address: '93.184.216.34', family: 4 }],
    pause: async (ms) => void pauses.push(ms),
    transport: async (hop) => {
      hops.push(hop);
      const reply = (status: number, body: unknown) => ({ status, headers: {}, body: Buffer.from(JSON.stringify(body)), truncated: false });
      const refused = refuse.shift();
      if (refused) return reply(refused, {});
      const sent = hop.body ? (JSON.parse(String(hop.body)) as { offset?: string; records: { id: string; fields: Record<string, unknown> }[] }) : null;
      if (hop.url.pathname.endsWith('/listRecords')) {
        const ids = Object.keys(records);
        const at = Number(sent?.offset ?? 0);
        // Two records a page.
        const next = at + 2 < ids.length ? { offset: String(at + 2) } : {};
        return reply(200, { records: ids.slice(at, at + 2).map((id) => ({ id, fields: records[id] })), ...next });
      }
      if (hop.method === 'PATCH') {
        for (const { id, fields } of sent!.records) Object.assign(records[id]!, fields);
        return reply(200, { records: [] });
      }
      const id = hop.url.pathname.split('/').at(-1)!;
      return records[id] ? reply(200, { id, fields: records[id] }) : reply(404, {});
    },
  });
  return { airtable, records, hops, pauses, writes: () => hops.filter((hop) => hop.method === 'PATCH') };
}
const now = () => new Date('2026-12-19T10:00:00.000Z');

describe('completing a CRM', () => {
  it('only shows what it would do, unless told to write', async () => {
    const { airtable, records, writes } = base({ rec1: { Société: 'Exemple' } });
    const onChange = vi.fn();
    const summary = await completeCrm(airtable, mapping, async () => found, { write: false, limit: 10, onChange, now });
    expect(summary).toMatchObject({ seen: 1, changed: 1 });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'rec1', cells: { Téléphone: '+33199001234', SIREN: '732829320' } }));
    expect(writes()).toEqual([]);
    expect(records).toEqual({ rec1: { Société: 'Exemple' } });
  });

  it('fills the empty cells alone, with where each value comes from, and keeps the earlier story', async () => {
    const { airtable, records } = base({ rec1: { Société: 'Exemple', Téléphone: '01 99 00 99 99', Enrichissement: 'Ancien' } });
    await completeCrm(airtable, mapping, async () => found, { write: true, limit: 10, now });
    expect(records.rec1).toMatchObject({ Téléphone: '01 99 00 99 99', SIREN: '732829320' });
    // Probable only: not sure enough for this mapping.
    expect(records.rec1).not.toHaveProperty('E-mail');
    expect(records.rec1?.Enrichissement).toBe('Enrichi le 19/12/2026\n- SIREN : 732829320 (vérifié, 0,92, https://exemple.fr/contact, tel-link)\n\nAncien');
  });

  it('never writes over what somebody typed while it was looking', async () => {
    const { airtable, records, writes } = base({ rec1: { Société: 'Exemple' }, rec2: { Société: 'Parti' } });
    await completeCrm(
      airtable,
      mapping,
      async ({ company }) => {
        if (company === 'Parti') delete records.rec2;
        else Object.assign(records.rec1!, { Téléphone: '01 99 00 55 55', SIREN: 'à vérifier' });
        return found;
      },
      { write: true, limit: 10, now },
    );
    expect(records.rec1).toEqual({ Société: 'Exemple', Téléphone: '01 99 00 55 55', SIREN: 'à vérifier' });
    expect(writes()).toEqual([]);
  });

  it('takes a cell that is not a text for a filled one', async () => {
    const { airtable, records } = base({ rec1: { Société: 'Exemple', Téléphone: [{ id: 'x' }], SIREN: 0 } });
    await completeCrm(airtable, mapping, async () => found, { write: true, limit: 10, now });
    expect(records.rec1).toEqual({ Société: 'Exemple', Téléphone: [{ id: 'x' }], SIREN: 0 });
  });

  it('goes through every page, leaves the complete, the unusable and the refused, and counts the failures', async () => {
    const full = { Société: 'Pleine', Téléphone: '1', SIREN: '2', 'E-mail': '3' };
    const { airtable, records } = base({ a: full, b: { Téléphone: '' }, c: { Société: 'Refus' }, d: { Société: 'Panne' }, e: { Société: 'Exemple' } });
    const enrich = vi.fn(async ({ company }: { company?: string | undefined }): Promise<Enrichment> => {
      if (company === 'Panne') throw new Error('down');
      return company === 'Refus' ? { complete: true, refusedBy: 'OPT_OUT_LIST', fields: {} } : found;
    });
    const summary = await completeCrm(airtable, mapping, enrich, { write: true, limit: 10, now });
    expect(summary).toEqual({ seen: 5, complete: 1, unusable: 1, refused: 1, changed: 1, unchanged: 0, failed: 1 });
    expect(records.c).toEqual({ Société: 'Refus' });
    expect((await completeCrm(airtable, mapping, enrich, { write: false, limit: 1, now })).seen).toBeLessThan(5);
  });
});

describe('Airtable', () => {
  it('waits when told to slow down, keeps the token in its header, and gives up on a refusal', async () => {
    const slow = base({ rec1: { Société: 'Exemple' } }, { refuse: [429] });
    for await (const page of slow.airtable.pages()) expect(page).toHaveLength(1);
    expect(slow.pauses).toEqual([30_000]);
    expect(slow.hops[0]?.headers.Authorization).toBe('Bearer test-token');
    expect(slow.hops[0]?.url.href).toBe('https://api.airtable.com/v0/appABCDEFGHIJKLMN/Entreprises/listRecords');
    const refused = base({}, { refuse: [403] });
    await expect(refused.airtable.pages().next()).rejects.toMatchObject({ name: 'CrmRefused', status: 403 });
  });
});

describe('the mapping', () => {
  it('is the one of the example, and refuses a provenance column that would erase a value', () => {
    const example = JSON.parse(readFileSync(new URL('../../exemples/crm-airtable.json', import.meta.url), 'utf8')) as unknown;
    expect(crmMapping.safeParse(example).success).toBe(true);
    expect(crmMapping.safeParse({ ...mapping, provenance: 'SIREN' }).success).toBe(false);
    expect(crmMapping.safeParse({ ...mapping, write: { salary: 'Salaire' } }).success).toBe(false);
  });
});
