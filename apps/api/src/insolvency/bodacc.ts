import type { InsolvencyFamily, InsolvencyKind, InsolvencyNature } from '@legarec/contracts';
import { z } from 'zod';
import { ProviderRefused } from '../emails/resend';

/** What the BODACC is asked through: `fetch`, or a fake in the tests. No test ever reaches the BODACC. */
export type BodaccFetch = (
  url: string,
  init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal },
) => Promise<{ status: number; body: ReadableStream<Uint8Array> | null }>;

/** The open API of the DILA (opendatasoft), without a key: the whole export of a day, never one notice asked for. */
const ENDPOINT = 'https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/exports/json';
const FIELDS = 'id,dateparution,registre,jugement,tribunal,typeavis,url_complete';
const TIMEOUT_MS = 10_000;
/** A day holds up to some 2 000 notices of collective procedures, 1.6 MB with these fields: far beyond, nothing is read. */
const MAX_BYTES = 16_000_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
/** The number of a notice at the BODACC (« A202600123456 »). */
const NOTICE_ID = /^[A-Z][0-9]{6,20}$/u;
/** The page of a notice: at the BODACC only, as PostgreSQL checks it. */
const NOTICE_URL = /^https:\/\/www\.bodacc\.fr\/[A-Za-z0-9/._?=:&%-]{1,280}$/u;

/** A notice of collective procedure as it is kept: neither a name nor an address. */
export interface BodaccNotice {
  bodaccId: string;
  /** Every SIREN the notice names (a judgment may name several companies). */
  sirens: string[];
  kind: InsolvencyKind;
  publishedOn: string;
  family: InsolvencyFamily;
  nature: InsolvencyNature;
  judgedOn: string | null;
  court: string | null;
  url: string;
}

/** A day read: the notices that name a SIREN, how many could not be read, how many the export held. */
export interface BodaccDay {
  notices: BodaccNotice[];
  skipped: number;
  total: number;
}

/** What the export gives of a notice; the rest of the answer is never read. */
const record = z.object({
  id: z.string().regex(NOTICE_ID),
  dateparution: z.string().max(40),
  registre: z.array(z.string().max(40)).max(100).nullish(),
  // A JSON text of its own.
  jugement: z.string().max(50_000).nullish(),
  tribunal: z.string().max(1_000).nullish(),
  typeavis: z.string().max(40).nullish(),
  url_complete: z.string().max(1_000).nullish(),
});
const judgment = z.object({
  famille: z.string().max(500).nullish(),
  nature: z.string().max(1_000).nullish(),
  date: z.string().max(40).nullish(),
});

/** Lower case, without accents nor apostrophes: « Jugement d’ouverture » reads « jugement d ouverture ». */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, ' ')
    .trim();
const dayOf = (value: string | null | undefined) => (value && DAY.test(value.slice(0, 10)) ? value.slice(0, 10) : null);

const KINDS: Record<string, InsolvencyKind> = { annonce: 'ANNOUNCEMENT', rectificatif: 'CORRECTION', annulation: 'CANCELLATION' };
/** A kind the BODACC would add is kept as a notice: a procedure missed costs more than a suspension lifted. */
export const kindOf = (typeavis: string | null | undefined): InsolvencyKind => KINDS[plain(typeavis ?? '')] ?? 'ANNOUNCEMENT';

const FAMILIES: [start: string, family: InsolvencyFamily][] = [
  ['jugement d ouverture', 'OPENING'],
  ['jugement prononcant', 'RULING'],
  ['jugement de cloture', 'CLOSURE'],
  ['extrait de jugement', 'EXTRACT'],
  ['avis de depot', 'FILING'],
  ['arret de la cour d appel', 'APPEAL'],
];
export function familyOf(famille: string | null | undefined): InsolvencyFamily {
  const words = plain(famille ?? '');
  return FAMILIES.find(([start]) => words.startsWith(start))?.[1] ?? 'OTHER';
}

/**
 * The nature from its words, the first rule that holds: a filing (« Liste des créances nées après le jugement
 * d’ouverture… ») before an opening, a resolution of the plan before a conversion, a change of the plan before the plan.
 */
const NATURES: [test: (words: string) => boolean, nature: InsolvencyNature][] = [
  [(w) => /\b(repartition|collocation)\b/u.test(w) && /\b(depot|liste)\b/u.test(w), 'DISTRIBUTION_FILED'],
  [(w) => /\b(etat|liste) des creances\b/u.test(w), 'CLAIMS_FILED'],
  [(w) => w.includes('resolution du plan') && w.includes('liquidation'), 'RESOLUTION_LIQUIDATION'],
  [(w) => w.includes('resolution du plan') && w.includes('redressement'), 'RESOLUTION_RECOVERY'],
  [(w) => w.includes('conversion en liquidation'), 'CONVERSION_LIQUIDATION'],
  [(w) => w.includes('conversion en redressement'), 'CONVERSION_RECOVERY'],
  [(w) => w.includes('extension'), 'EXTENSION'],
  [(w) => w.includes('ouverture') && w.includes('sauvegarde'), 'OPENING_SAFEGUARD'],
  [(w) => w.includes('ouverture') && w.includes('redressement'), 'OPENING_RECOVERY'],
  [(w) => w.includes('ouverture') && w.includes('liquidation'), 'OPENING_LIQUIDATION'],
  [(w) => w.includes('plan de cession'), 'PLAN_TRANSFER'],
  [(w) => w.includes('modifiant le plan'), 'PLAN_CHANGE'],
  [(w) => w.includes('plan de sauvegarde'), 'PLAN_SAFEGUARD'],
  [(w) => w.includes('plan de redressement'), 'PLAN_RECOVERY'],
  [(w) => w.includes('mettant fin'), 'END_OF_PROCEDURE'],
  [(w) => w.includes('insuffisance d actif'), 'CLOSURE_NO_ASSETS'],
  [(w) => w.includes('extinction du passif'), 'CLOSURE_PAID'],
  [(w) => w.includes('faillite personnelle'), 'PERSONAL_BANKRUPTCY'],
  [(w) => w.includes('interdiction de gerer'), 'MANAGEMENT_BAN'],
  [(w) => w.includes('infirmant'), 'APPEAL_REVERSAL'],
];
export function natureOf(nature: string | null | undefined): InsolvencyNature {
  const words = plain(nature ?? '');
  return NATURES.find(([test]) => test(words))?.[1] ?? 'OTHER';
}

/** The SIREN a notice names: the entries of nine digits once the spaces are gone (« 512 384 920 », « 512384920 »). */
export function sirensOf(registre: readonly string[] | null | undefined): string[] {
  const found = (registre ?? []).map((entry) => entry.replace(/\s+/gu, '')).filter((entry) => /^\d{9}$/u.test(entry));
  return [...new Set(found)];
}

/**
 * The notices of a day from the export: each checked, the judgment read from its own JSON text. A notice of another day,
 * or one that cannot be read, is left out and counted; one that names no SIREN can match nobody and is left out too.
 */
export function noticesOf(rows: readonly unknown[], day: string): BodaccDay {
  const notices: BodaccNotice[] = [];
  let skipped = 0;
  for (const row of rows) {
    const read = record.safeParse(row);
    const publishedOn = read.success ? dayOf(read.data.dateparution) : null;
    let said: z.infer<typeof judgment> | null = null;
    if (read.success && read.data.jugement) {
      try {
        const parsed = judgment.safeParse(JSON.parse(read.data.jugement));
        said = parsed.success ? parsed.data : null;
      } catch {
        said = null;
      }
    }
    if (!read.success || publishedOn !== day || !said) {
      skipped += 1;
      continue;
    }
    const sirens = sirensOf(read.data.registre);
    if (!sirens.length) continue;
    const court = read.data.tribunal?.replace(/\s+/gu, ' ').trim() ?? '';
    const given = read.data.url_complete?.trim() ?? '';
    notices.push({
      bodaccId: read.data.id,
      sirens,
      kind: kindOf(read.data.typeavis),
      publishedOn,
      family: familyOf(said.famille),
      nature: natureOf(said.nature),
      judgedOn: dayOf(said.date),
      court: court && court.length <= 200 ? court : null,
      url: NOTICE_URL.test(given) ? given : `https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:${read.data.id}`,
    });
  }
  return { notices, skipped, total: rows.length };
}

/** The answer, read up to `max` bytes: beyond, the reading stops and nothing of it is kept. */
async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<string> {
  if (!body) return '';
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    let next: Awaited<ReturnType<typeof reader.read>>;
    try {
      next = await reader.read();
    } catch {
      // Cut, or too slow: the cause may quote the request.
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (next.done) break;
    size += next.value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new Error('PROVIDER_TOO_LARGE');
    }
    chunks.push(next.value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * The notices of collective procedures (« familleavis » collective) published at the BODACC on a day: the whole day is
 * downloaded and compared here, so that no SIREN of a debtor ever leaves. Neither the address asked, nor what the BODACC
 * answers, is logged or thrown: a code only.
 */
export class BodaccClient {
  constructor(
    private readonly http: BodaccFetch,
    private readonly timeoutMs = TIMEOUT_MS,
    private readonly maxBytes = MAX_BYTES,
  ) {}

  async day(day: string): Promise<BodaccDay> {
    if (!DAY.test(day)) throw new Error('INVALID_DAY');
    const query = new URLSearchParams({ select: FIELDS, where: `familleavis="collective" AND dateparution=date'${day}'` });
    // One limit for the whole answer, its body included.
    const signal = AbortSignal.timeout(this.timeoutMs);
    let answer: Awaited<ReturnType<BodaccFetch>>;
    try {
      answer = await this.http(`${ENDPOINT}?${query.toString()}`, { method: 'GET', headers: { accept: 'application/json' }, signal });
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (answer.status === 429) throw new ProviderRefused('PROVIDER_BUSY');
    if (answer.status !== 200) throw new Error('PROVIDER_FAILED');
    const text = await readCapped(answer.body, this.maxBytes);
    let rows: unknown;
    try {
      rows = JSON.parse(text);
    } catch {
      throw new Error('PROVIDER_FAILED');
    }
    if (!Array.isArray(rows)) throw new Error('PROVIDER_FAILED');
    return noticesOf(rows, day);
  }
}
