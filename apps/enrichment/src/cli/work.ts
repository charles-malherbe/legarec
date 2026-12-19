import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { compose } from '../compose';
import { ConfigError, readConfig } from '../config/config';
import { Airtable } from '../crm/airtable';
import { completeCrm, crmMapping } from '../crm/crm';
import { chooseColumns, COLUMN_FIELDS, leadsSomewhere, recordOf, type ColumnField } from '../csv/columns';
import { CsvError, decodeCsv, readCsv } from '../csv/read';
import { writeCsv, type LineOutcome } from '../csv/write';
import type { Enrichment } from '../enrich/enricher';
import { recheck } from '../enrich/recheck';
import type { OptOutList } from '../optout/optout';
import { createLogger } from '../logging/logger';
import { isUsable, type RecordInput } from '../model/fields';
import type { Resolve, Transport } from '../net/safe-fetch';
import { openDatabase } from '../storage/database';
import { RemoteRefused, RemoteService } from './remote';
import type { Output } from './run';

export const WORK_USAGE = `  enrichment csv <fichier> --out <fichier> [--format excel|plain] [--overwrite] [--columns champ:Colonne,…] [--api <https://hôte>]
  enrichment crm <correspondance.json> [--write] [--limit <fiches>] [--api <https://hôte>]

Avec --api, le travail est fait par le service distant, avec la clé de ENRICHMENT_API_KEY. Sans, sur cette machine.
crm lit la clé d'Airtable dans ENRICHMENT_CRM_TOKEN. Sans --write, rien n'est écrit : les changements sont seulement montrés.`;

export interface World {
  env: Record<string, string | undefined>;
  transport?: Transport;
  resolve?: Resolve;
  wait?: (ms: number) => Promise<unknown>;
}
type Env = World['env'];

const remoteOf = (address: string | undefined, { env, wait }: World) => {
  if (address === undefined) return null;
  if (!env.ENRICHMENT_API_KEY) throw new Refusal('La clé du service manque : ENRICHMENT_API_KEY.');
  try {
    return new RemoteService(address, env.ENRICHMENT_API_KEY, wait);
  } catch {
    throw new Refusal('Adresse du service refusée : une URL https.');
  }
};
/** Something the user can put right: said as it is, without a stack. */
class Refusal extends Error {
  override readonly name = 'Refusal';
}

/** The enricher of this machine: same sources, same opt-out list, same cache as the service that shares its file. */
async function locally<T>(
  env: Env,
  world: World,
  work: (enrich: (record: RecordInput, overwrite: boolean) => Promise<Enrichment>, concurrency: number, optOut: OptOutList) => Promise<T>,
): Promise<T> {
  const config = readConfig(env);
  const db = openDatabase(config.ENRICHMENT_DATABASE);
  try {
    const { enricher, optOut } = compose(config, db, createLogger('error'), { transport: world.transport, resolve: world.resolve });
    return await work(
      (record, overwrite) => enricher.enrich(record, { overwrite, timeoutMs: config.ENRICHMENT_JOBS_RECORD_TIMEOUT_MS }),
      config.ENRICHMENT_JOBS_CONCURRENCY,
      optOut,
    );
  } finally {
    db.close();
  }
}

async function csv(argv: string[], io: Output, world: World): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      format: { type: 'string', default: 'excel' },
      overwrite: { type: 'boolean', default: false },
      columns: { type: 'string', default: '' },
      api: { type: 'string' },
    },
  });
  const [input] = positionals;
  const { out, format, overwrite, columns } = values;
  if (!input || positionals.length > 1 || !out || (format !== 'excel' && format !== 'plain')) return 2;
  if (!existsSync(input)) throw new Refusal('Fichier introuvable.');
  if (existsSync(out)) throw new Refusal('Le fichier de sortie existe déjà : rien n’est écrasé.');
  const bytes = readFileSync(input);
  let last = -1;
  const onProgress = (done: number, total: number) => {
    if (done !== last) io.err(`${done} / ${total}`);
    last = done;
  };
  const remote = remoteOf(values.api, world);
  let text: string;
  if (remote) text = await remote.csv(bytes, { overwrite, columns, format, onProgress });
  else {
    const table = readCsv(decodeCsv(bytes), 1_000_000);
    const pairs = columns
      .split(',')
      .filter(Boolean)
      .map((pair) => [pair.slice(0, pair.indexOf(':')).trim(), pair.slice(pair.indexOf(':') + 1).trim()] as [ColumnField, string]);
    const mapping = pairs.every(([field]) => COLUMN_FIELDS.includes(field)) ? chooseColumns(table.header, Object.fromEntries(pairs)) : null;
    if (!mapping || !leadsSomewhere(mapping)) throw new Refusal(`Colonnes non reconnues. Indiquez-les avec --columns ; champs : ${COLUMN_FIELDS.join(', ')}.`);
    io.err(
      `Colonnes : ${Object.entries(mapping)
        .map(([field, index]) => `${table.header[index]} (${field})`)
        .join(', ')}`,
    );
    const records: RecordInput[] = [];
    const outcomes: LineOutcome[] = Array<LineOutcome>(table.rows.length).fill('UNUSABLE');
    await locally(world.env, world, async (enrich, concurrency, optOut) => {
      const queue = table.rows.entries();
      let done = 0;
      const worker = async () => {
        for (const [index, row] of queue) {
          const record = recordOf(row, mapping);
          if (record && isUsable(record)) {
            records[index] = record;
            outcomes[index] = await enrich(record, overwrite);
          }
          onProgress((done += 1), table.rows.length);
        }
      };
      await Promise.all(Array.from({ length: concurrency }, worker));
      // A large file takes hours: who refused meanwhile is left out of it.
      for (const [index, outcome] of outcomes.entries()) if (typeof outcome === 'object') outcomes[index] = recheck(outcome, records[index]!, optOut);
    });
    text = writeCsv(table, outcomes, format);
  }
  // For this user only: it holds contacts.
  writeFileSync(out, text, { mode: 0o600, flag: 'wx' });
  io.out(`Écrit : ${out}`);
  return 0;
}

async function crm(argv: string[], io: Output, world: World): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { write: { type: 'boolean', default: false }, limit: { type: 'string', default: '100' }, api: { type: 'string' } },
  });
  const limit = Number(values.limit);
  if (positionals.length !== 1 || !Number.isInteger(limit) || limit < 1) return 2;
  if (!existsSync(positionals[0]!)) throw new Refusal('Correspondance introuvable.');
  let content: unknown;
  try {
    content = JSON.parse(readFileSync(positionals[0]!, 'utf8'));
  } catch {
    throw new Refusal('La correspondance n’est pas un JSON.');
  }
  const mapping = crmMapping.safeParse(content);
  if (!mapping.success) {
    const places = [...new Set(mapping.error.issues.map((issue) => issue.path.join('.') || 'ensemble'))];
    throw new Refusal(`Correspondance refusée : ${places.join(', ')}. Modèle dans exemples/crm-airtable.json.`);
  }
  const token = world.env.ENRICHMENT_CRM_TOKEN;
  if (!token) throw new Refusal('La clé d’Airtable manque : ENRICHMENT_CRM_TOKEN.');
  const { transport, resolve } = world;
  const base = new Airtable({
    ...mapping.data.airtable,
    token,
    userAgent: 'LegarecEnrichment/1.0',
    transport,
    resolve,
    ...(world.wait ? { pause: world.wait } : {}),
  });
  const run = (enrich: (record: RecordInput) => Promise<Enrichment>) =>
    completeCrm(base, mapping.data, enrich, {
      write: values.write,
      limit,
      onChange: ({ id, lines }) => {
        io.out(id);
        for (const line of lines) io.out(`  ${line}`);
      },
    });
  const remote = remoteOf(values.api, world);
  const summary = remote ? await run((record) => remote.enrich(record)) : await locally(world.env, world, (enrich) => run((record) => enrich(record, false)));
  io.out(
    [
      `${summary.seen} fiches lues`,
      `${summary.complete} déjà complètes`,
      `${summary.changed} ${values.write ? 'complétées' : 'à compléter'}`,
      `${summary.unchanged} sans rien de nouveau`,
      `${summary.refused} exclues par opposition`,
      `${summary.unusable} inexploitables`,
      `${summary.failed} en échec`,
    ].join(', '),
  );
  if (!values.write) io.out('Essai : rien n’a été écrit. Ajoutez --write pour écrire.');
  return summary.failed ? 1 : 0;
}

const PROBLEMS: Record<string, string> = {
  empty: 'il est vide',
  quotes: 'un guillemet n’est pas fermé',
  'too-many-rows': 'trop de lignes',
  'too-many-columns': 'trop de colonnes',
};

/** `csv` and `crm`: the work itself, here or through the service. Null: not one of them. */
export async function runWork(argv: string[], io: Output, world: World): Promise<number | null> {
  const [command, ...rest] = argv;
  if (command !== 'csv' && command !== 'crm') return null;
  try {
    const code = await (command === 'csv' ? csv : crm)(rest, io, world);
    if (code === 2) io.err(`Utilisation :\n${WORK_USAGE}`);
    return code;
  } catch (error) {
    if (error instanceof ConfigError) throw error;
    if (error instanceof Refusal) io.err(error.message);
    else if (error instanceof CsvError) io.err(`Fichier illisible : ${PROBLEMS[error.problem]}${error.line ? `, ligne ${error.line}` : ''}.`);
    else if (error instanceof RemoteRefused) io.err(`Le service a refusé : ${error.status} ${error.code}.`);
    else if ((error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')) io.err(`Utilisation :\n${WORK_USAGE}`);
    else io.err(`Échec : ${error instanceof Error ? error.name : 'erreur inconnue'}.`);
    return (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS') ? 2 : 1;
  }
}
