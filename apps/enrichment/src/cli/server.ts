import { readConfig } from '../config/config';
import { Vault } from '../crypto/vault';
import { Backups } from '../storage/backup';
import { openDatabase } from '../storage/database';
import { identityFaults, systemIdentityDns, type IdentityDns, type IdentityFault } from '../verify/identity';
import type { Output } from './run';

export const SERVER_USAGE = `  enrichment backup create
  enrichment backup list
  enrichment backup restore <sauvegarde>
  enrichment smtp check`;

const FAULTS: Record<IdentityFault, string> = {
  address: 'le nom EHLO ne mène pas à ENRICHMENT_SMTP_ADDRESS, ou pas à elle seule (enregistrement A)',
  reverse: 'l’adresse ne ramène pas au nom EHLO (PTR)',
  spf: 'le SPF du domaine de MAIL FROM n’autorise pas l’adresse (ip4: attendu, un seul enregistrement)',
  'return-path': 'le domaine de MAIL FROM ne reçoit pas de courrier (MX)',
  'main-domain': 'legarec.fr est le domaine d’envoi du cabinet : jamais pour les tests',
};

/** The commands of whoever runs the server. Null: not one of them. */
export async function runServer(argv: string[], io: Output, env: Record<string, string | undefined>, dns?: IdentityDns): Promise<number | null> {
  const [group, command, name] = argv;
  if (group === 'smtp' && command === 'check' && argv.length === 2) {
    // Read as if the probe were wanted: the check comes before the switch.
    const config = readConfig({ ...env, ENRICHMENT_SMTP_CHECK: 'true' });
    const faults = await identityFaults(
      { helo: config.ENRICHMENT_SMTP_HELO_HOSTNAME, mailFrom: config.ENRICHMENT_SMTP_MAIL_FROM, address: config.ENRICHMENT_SMTP_ADDRESS },
      dns ?? systemIdentityDns(),
    );
    for (const fault of faults) io.err(`À corriger : ${FAULTS[fault]}.`);
    if (!faults.length) io.out('Identité SMTP cohérente : nom, adresse, PTR, SPF et MX concordent.');
    return faults.length ? 1 : 0;
  }
  if (group !== 'backup') return null;
  if (!(command === 'restore' ? name && argv.length === 3 : (command === 'create' || command === 'list') && argv.length === 2)) return null;
  const config = readConfig(env);
  if (!config.ENRICHMENT_BACKUP_DIR) {
    io.err('Aucun dossier de sauvegarde : ENRICHMENT_BACKUP_DIR.');
    return 1;
  }
  const db = openDatabase(config.ENRICHMENT_DATABASE);
  try {
    const backups = new Backups(db, new Vault(config.ENRICHMENT_HASH_KEY), config.ENRICHMENT_BACKUP_DIR, config.ENRICHMENT_BACKUP_RETENTION_DAYS);
    if (command === 'create') io.out(`Sauvegarde écrite, relue et restaurée à blanc : ${backups.make()}`);
    else if (command === 'list') for (const item of backups.list()) io.out(item);
    else {
      const { keys, optouts } = backups.restore(name!);
      io.out(`Remis en place : ${keys} clés, ${optouts} oppositions. Ce qui existait déjà n’a pas changé.`);
    }
    return 0;
  } catch {
    io.err('Sauvegarde illisible ou dossier fermé : mauvaise clé (ENRICHMENT_HASH_KEY), fichier abîmé, absent, ou droits du dossier.');
    return 1;
  } finally {
    db.close();
  }
}
