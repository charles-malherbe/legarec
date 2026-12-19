import { parseArgs } from 'node:util';
import { ApiKeys, KeyNameTaken, webhookOriginOf } from '../auth/api-keys';
import type { Config } from '../config/config';
import { webhookSecret } from '../jobs/notifier';
import { Digests } from '../crypto/digest';
import { OptOutList } from '../optout/optout';
import { SERVER_USAGE } from './server';
import { WORK_USAGE } from './work';
import { openDatabase } from '../storage/database';

export const USAGE = `Utilisation :
  enrichment keys create --name <nom> [--admin] [--rate <requêtes par minute>] [--webhook <https://hôte>]
  enrichment keys list
  enrichment keys revoke <identifiant ou nom>
  enrichment keys webhook-secret <identifiant ou nom>
  enrichment optout counts
${SERVER_USAGE}
${WORK_USAGE}`;

export interface Output {
  out: (line: string) => void;
  err: (line: string) => void;
}

/** The command line of the service, on its own SQLite file. Returns the exit code. Messages in French: the team reads them. */
export function runCli(argv: string[], config: Config, io: Output): number {
  const [group, command, ...rest] = argv;
  const db = openDatabase(config.ENRICHMENT_DATABASE);
  try {
    const digests = new Digests(config.ENRICHMENT_HASH_KEY);
    const keys = new ApiKeys(db, digests, config.ENRICHMENT_DEFAULT_RATE_PER_MINUTE);
    if (group === 'keys' && command === 'create') {
      const { values } = parseArgs({
        args: rest,
        options: { name: { type: 'string' }, admin: { type: 'boolean' }, rate: { type: 'string' }, webhook: { type: 'string' } },
        strict: true,
      });
      const rate = values.rate === undefined ? undefined : Number(values.rate);
      if (!values.name || (rate !== undefined && (!Number.isInteger(rate) || rate < 1 || rate > 10_000))) {
        io.err(USAGE);
        return 2;
      }
      const webhookOrigin = values.webhook === undefined ? null : webhookOriginOf(values.webhook);
      if (values.webhook !== undefined && !webhookOrigin) {
        io.err('Adresse de notification refusée : une URL https sans identifiants.');
        return 2;
      }
      try {
        const { key, token } = keys.create({ name: values.name, admin: values.admin ?? false, ratePerMinute: rate, webhookOrigin });
        io.out(`Clé créée : ${key.name} (${key.id})${key.admin ? ', administratrice' : ''}, ${key.ratePerMinute} requêtes par minute.`);
        if (webhookOrigin) io.out(`Secret de signature des notifications vers ${webhookOrigin} : ${webhookSecret(digests, key.id)}`);
        io.out('Copiez la clé maintenant, elle ne sera plus jamais affichée :');
        io.out(token);
        return 0;
      } catch (error) {
        io.err(error instanceof KeyNameTaken ? 'Une clé active porte déjà ce nom.' : 'Nom refusé : 1 à 60 lettres, chiffres, espaces, points, tirets.');
        return 1;
      }
    }
    if (group === 'keys' && command === 'list') {
      const items = keys.list();
      if (!items.length) io.out('Aucune clé active.');
      for (const key of items)
        io.out(
          [
            key.id,
            key.name,
            key.admin ? 'admin' : '-',
            `${key.ratePerMinute}/min`,
            key.webhookOrigin ?? '-',
            `créée ${key.createdAt}`,
            `utilisée ${key.lastUsedAt ?? 'jamais'}`,
          ].join('\t'),
        );
      return 0;
    }
    if (group === 'keys' && command === 'revoke' && rest.length === 1 && rest[0]) {
      if (!keys.revoke(rest[0])) {
        io.err('Aucune clé active ne porte cet identifiant ou ce nom.');
        return 1;
      }
      io.out('Clé révoquée : elle est refusée dès maintenant.');
      return 0;
    }
    if (group === 'keys' && command === 'webhook-secret' && rest.length === 1 && rest[0]) {
      const key = keys.byId(rest[0]);
      if (!key?.webhookOrigin) {
        io.err('Aucune clé active de ce nom n’a d’adresse de notification.');
        return 1;
      }
      io.out(webhookSecret(digests, key.id));
      return 0;
    }
    if (group === 'optout' && command === 'counts') {
      const counts = new OptOutList(db, digests).counts();
      io.out(`E-mails : ${counts.email}\tDomaines : ${counts.domain}\tSIREN : ${counts.siren}`);
      return 0;
    }
    io.err(USAGE);
    return 2;
  } finally {
    db.close();
  }
}
