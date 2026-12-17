import type { AnnouncedChange, AnnouncementFamily, InsolvencyFamily, InsolvencyKind, InsolvencyNature } from '@legarec/contracts';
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
  /** The mandataire judiciaire or the liquidator the judgment names (« désignant mandataire judiciaire … »), when it does. */
  administrator: string | null;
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
  complementJugement: z.string().max(20_000).nullish(),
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

/** A text of the BODACC kept on a line: one line, no control character, `max` characters at most. */
export function clipped(text: string | null | undefined, max: number): string | null {
  const flat = (text ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim();
  if (!flat) return null;
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

/** Who the judgment designates to receive the claims: the mandataire judiciaire first, the liquidator otherwise. */
const DESIGNATED = [
  /d[ée]sign(?:ant|e)\s+(?:en qualit[ée] de\s+)?mandataire judiciaire\s*:?\s*/iu,
  /d[ée]sign(?:ant|e)\s+(?:en qualit[ée] de\s+)?liquidateur(?: judiciaire)?\s*:?\s*/iu,
  /(?:mandataire judiciaire|liquidateur(?: judiciaire)?)\s*:\s*/iu,
];
/**
 * The name the judgment gives to the mandataire judiciaire or the liquidator (« désignant liquidateur SELARL X en la
 * personne de Maître Y 4 rue… »): the words up to the address, the next clause or the end of the sentence; null when the
 * judgment names nobody. A professional named by the court, never the debtor.
 */
export function administratorOf(complement: string | null | undefined): string | null {
  const text = (complement ?? '').replace(/\s+/gu, ' ');
  for (const pattern of DESIGNATED) {
    const found = pattern.exec(text);
    if (!found) continue;
    const rest = text.slice(found.index + found[0].length);
    const name = rest.split(/\s\d|[,;]|\.(?:\s|$)|\s(?:administrateur|les d[ée]clarations)\s/iu)[0] ?? '';
    const kept = clipped(name.replace(/[\s:.-]+$/u, ''), 200);
    if (kept && kept.length >= 3) return kept;
  }
  return null;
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
      administrator: administratorOf(said.complementJugement),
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

// ---------------------------------------------------------------- The announcements of one debtor (17/12/2026)

/** The records of the DILA, asked with one SIREN: the most recent first, 100 at most (the most the API gives at once). */
const RECORDS = 'https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records';
const RECORD_FIELDS = [
  'id',
  'parution',
  'numeroannonce',
  'dateparution',
  'typeavis',
  'familleavis',
  'tribunal',
  'registre',
  'jugement',
  'acte',
  'modificationsgenerales',
  'radiationaurcs',
  'depot',
  'listeprecedentproprietaire',
  'listeprecedentexploitant',
  'parutionavisprecedent',
  'url_complete',
].join(',');
export const RECORDS_AT_ONCE = 100;
/** One call a second at most from a worker: the DILA is a public service, asked politely. */
const RECORD_GAP_MS = 1_000;
const RECORD_MAX_BYTES = 4_000_000;

/** An announcement of the debtor as it is kept: the facts the score reads, a few words, the page at the BODACC. */
export interface AnnouncementRead {
  bodaccId: string;
  kind: InsolvencyKind;
  family: AnnouncementFamily;
  publishedOn: string;
  court: string | null;
  /** The judgment of a collective procedure. */
  nature: InsolvencyNature | null;
  /** The family of the judgment, for a collective procedure kept as a notice of the watch. */
  judgmentFamily: InsolvencyFamily | null;
  judgedOn: string | null;
  summary: string | null;
  administrator: string | null;
  changes: AnnouncedChange[];
  seller: boolean;
  accountsClosedOn: string | null;
  registeredOn: string | null;
  url: string;
}

const announcementRecord = z.object({
  id: z.string().regex(NOTICE_ID),
  parution: z.string().max(40).nullish(),
  numeroannonce: z.union([z.number(), z.string().max(40)]).nullish(),
  dateparution: z.string().max(40),
  typeavis: z.string().max(40).nullish(),
  familleavis: z.string().max(80).nullish(),
  tribunal: z.string().max(1_000).nullish(),
  registre: z.array(z.string().max(40)).max(100).nullish(),
  jugement: z.string().max(50_000).nullish(),
  acte: z.string().max(50_000).nullish(),
  modificationsgenerales: z.string().max(50_000).nullish(),
  radiationaurcs: z.string().max(50_000).nullish(),
  depot: z.string().max(50_000).nullish(),
  listeprecedentproprietaire: z.string().max(50_000).nullish(),
  listeprecedentexploitant: z.string().max(50_000).nullish(),
  parutionavisprecedent: z.string().max(5_000).nullish(),
  url_complete: z.string().max(1_000).nullish(),
});

const FAMILY_OF: Record<string, AnnouncementFamily> = {
  collective: 'COLLECTIVE',
  conciliation: 'CONCILIATION',
  retablissement_professionnel: 'PROFESSIONAL_RECOVERY',
  creation: 'CREATION',
  immatriculation: 'REGISTRATION',
  modification: 'CHANGE',
  vente: 'SALE',
  radiation: 'REMOVAL',
  dpc: 'ACCOUNTS',
};

/** A JSON text of the DILA read as an object; anything else is nothing. */
function objectOf(text: string | null | undefined): Record<string, unknown> {
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
const textIn = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const nested = (value: unknown, key: string): unknown => (value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined);

/** What a change is about, from its description (« Modification de l'administration », « Transfert du siège »…). */
export function changesOf(description: string | null): AnnouncedChange[] {
  const words = plain(description ?? '');
  const found = new Set<AnnouncedChange>();
  if (/\bdissolution\b/u.test(words)) found.add('DISSOLUTION');
  if (/\b(administration|dirigeant|gerant|gerance|president|directeur general|representant legal)\b/u.test(words)) found.add('MANAGEMENT');
  if (/\b(siege|transfert)\b/u.test(words)) found.add('SEAT');
  if (/\bcapital\b/u.test(words)) found.add('CAPITAL');
  return [...found];
}

/**
 * The announcements of a debtor from the records of the DILA, the most recent first: each checked; one whose cancellation
 * is among them goes with it (the cancellation stays, said as such); one that cannot be read is counted.
 */
export function announcementsOf(rows: readonly unknown[], siren: string): { announcements: AnnouncementRead[]; skipped: number } {
  const read: (AnnouncementRead & { ref: string | null; cancels: string | null })[] = [];
  let skipped = 0;
  for (const row of rows) {
    const parsed = announcementRecord.safeParse(row);
    const publishedOn = parsed.success ? dayOf(parsed.data.dateparution) : null;
    if (!parsed.success || !publishedOn) {
      skipped += 1;
      continue;
    }
    const record = parsed.data;
    // Asked with this SIREN, an answer that does not name it is not about the debtor.
    if (!sirensOf(record.registre).includes(siren)) continue;
    const family = FAMILY_OF[plain(record.familleavis ?? '').replace(/ /gu, '_')] ?? 'OTHER';
    const said = objectOf(record.jugement);
    const act = objectOf(record.acte);
    const changes = objectOf(record.modificationsgenerales);
    const depot = objectOf(record.depot);
    const removal = objectOf(record.radiationaurcs);
    const collective = family === 'COLLECTIVE';
    const judgmentNature = textIn(said.nature);
    const description = textIn(changes.descriptif) ?? textIn(act.descriptif);
    const sellers = `${record.listeprecedentproprietaire ?? ''} ${record.listeprecedentexploitant ?? ''}`.replace(/\s+/gu, '');
    const registeredOn =
      family === 'CREATION' || family === 'REGISTRATION' ? (dayOf(textIn(act.dateImmatriculation)) ?? dayOf(textIn(act.dateCommencementActivite))) : null;
    const summary =
      (collective ? judgmentNature : null) ??
      (family === 'ACCOUNTS' ? textIn(depot.typeDepot) : null) ??
      (family === 'REMOVAL' ? (textIn(removal.radiationPM) ?? textIn(removal.commentaire) ?? 'Radiation du registre') : null) ??
      textIn(nested(act.creation, 'categorieCreation')) ??
      textIn(nested(act.immatriculation, 'categorieImmatriculation')) ??
      textIn(nested(act.vente, 'categorieVente')) ??
      description;
    const before = objectOf(record.parutionavisprecedent);
    const given = record.url_complete?.trim() ?? '';
    const court = record.tribunal?.replace(/\s+/gu, ' ').trim() ?? '';
    read.push({
      bodaccId: record.id,
      kind: kindOf(record.typeavis),
      family,
      publishedOn,
      court: court && court.length <= 200 ? court : null,
      nature: collective ? natureOf(judgmentNature) : null,
      judgmentFamily: collective ? familyOf(textIn(said.famille)) : null,
      judgedOn: collective ? dayOf(textIn(said.date)) : null,
      summary: clipped(summary, 300),
      administrator: collective ? administratorOf(textIn(said.complementJugement)) : null,
      changes: family === 'CHANGE' ? changesOf(description) : [],
      seller: family === 'SALE' && sellers.includes(siren),
      accountsClosedOn: family === 'ACCOUNTS' ? dayOf(textIn(depot.dateCloture)) : null,
      registeredOn,
      url: NOTICE_URL.test(given) ? given : `https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:${record.id}`,
      ref: record.parution && record.numeroannonce !== null && record.numeroannonce !== undefined ? `${record.parution}/${String(record.numeroannonce)}` : null,
      cancels:
        kindOf(record.typeavis) === 'CANCELLATION' && textIn(before.numeroParution) && before.numeroAnnonce !== undefined
          ? `${textIn(before.numeroParution)}/${String(before.numeroAnnonce as string | number)}`
          : null,
    });
  }
  const cancelled = new Set(read.flatMap((one) => (one.cancels ? [one.cancels] : [])));
  const announcements = read
    .filter((one) => !one.ref || !cancelled.has(one.ref))
    .map(({ ref: _ref, cancels: _cancels, ...one }) => one)
    .sort((a, b) => b.publishedOn.localeCompare(a.publishedOn) || b.bodaccId.localeCompare(a.bodaccId));
  return { announcements, skipped };
}

/** The announcements of one debtor: the real DILA in production, made up elsewhere. */
export interface DebtorAnnouncements {
  debtor(siren: string): Promise<{ announcements: AnnouncementRead[]; skipped: number }>;
}

/**
 * The open API of the DILA asked with the SIREN of a company debtor alone (request of the user, 17/12/2026): its
 * announcements, the most recent first. The calls of a worker wait for each other, one a second at most; 10 seconds each;
 * a refusal for too many calls (429) is `ProviderRefused('PROVIDER_BUSY')`. Neither the address asked nor the answer is
 * logged or thrown: a code only.
 */
export class BodaccRecords implements DebtorAnnouncements {
  private next = 0;

  constructor(
    private readonly http: BodaccFetch,
    private readonly timeoutMs = TIMEOUT_MS,
    private readonly gapMs = RECORD_GAP_MS,
  ) {}

  private async turn(): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.gapMs;
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
  }

  async debtor(siren: string): Promise<{ announcements: AnnouncementRead[]; skipped: number }> {
    if (!/^\d{9}$/u.test(siren)) throw new Error('INVALID_SIREN');
    await this.turn();
    const query = new URLSearchParams({
      select: RECORD_FIELDS,
      where: `registre='${siren}'`,
      order_by: 'dateparution desc',
      limit: String(RECORDS_AT_ONCE),
    });
    const signal = AbortSignal.timeout(this.timeoutMs);
    let answer: Awaited<ReturnType<BodaccFetch>>;
    try {
      answer = await this.http(`${RECORDS}?${query.toString()}`, { method: 'GET', headers: { accept: 'application/json' }, signal });
    } catch {
      throw new Error('PROVIDER_UNREACHABLE');
    }
    if (answer.status === 429) throw new ProviderRefused('PROVIDER_BUSY');
    if (answer.status !== 200) throw new Error('PROVIDER_FAILED');
    const text = await readCapped(answer.body, RECORD_MAX_BYTES);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error('PROVIDER_FAILED');
    }
    const results = nested(body, 'results');
    if (!Array.isArray(results)) throw new Error('PROVIDER_FAILED');
    return announcementsOf(results, siren);
  }
}

/**
 * The BODACC outside production and in every test: no call. A few fictitious SIREN (they fail the key of Luhn, so no
 * company holds them) answer the records of `bodacc.debtors.sample.json`: one in receivership, one removed from the
 * register, one in good health; any other SIREN has no announcement.
 */
export class SimulatedBodacc implements DebtorAnnouncements {
  constructor(private readonly samples: Record<string, readonly unknown[]> = {}) {}

  debtor(siren: string): Promise<{ announcements: AnnouncementRead[]; skipped: number }> {
    return Promise.resolve(announcementsOf(this.samples[siren] ?? [], siren));
  }
}
