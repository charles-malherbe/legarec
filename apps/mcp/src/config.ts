import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DEFAULT_API_URL = 'https://api.legarec.fr';
/** `lgp_` then 256 bits in base64url (packages/contracts/src/assistant.ts). */
export const TOKEN_FORMAT = /^lgp_[\w-]{43}$/u;
/** Plain http is for the API of a developer's own computer only. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export type Config = { apiUrl: URL; token: string };

/** A message for the person, in French: it never quotes the token nor the path of its file. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

export type ConfigSources = {
  env: Record<string, string | undefined>;
  readFile?: (path: string) => string;
  home?: () => string;
};

export const parseApiUrl = (raw: string | undefined): URL => {
  const value = raw?.trim() || DEFAULT_API_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError('Adresse de l’API invalide : vérifiez LEGAREC_API_URL (par exemple https://api.legarec.fr).');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new ConfigError('Adresse de l’API invalide : ni identifiant, ni paramètre, ni ancre dans LEGAREC_API_URL.');
  }
  if (url.protocol === 'http:' && !LOCAL_HOSTS.has(url.hostname)) {
    throw new ConfigError('Adresse de l’API refusée : https est obligatoire, http n’est admis que pour localhost ou 127.0.0.1.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ConfigError('Adresse de l’API refusée : elle doit commencer par https://.');
  }
  return url;
};

const expandHome = (path: string, home: () => string) => (path === '~' ? home() : path.startsWith('~/') ? join(home(), path.slice(2)) : path);

export const readToken = ({ env, readFile = (path) => readFileSync(path, 'utf8'), home = homedir }: ConfigSources): string => {
  let token = env.LEGAREC_TOKEN?.trim();
  if (!token) {
    const file = env.LEGAREC_TOKEN_FILE?.trim();
    if (!file)
      throw new ConfigError(
        'Jeton absent : renseignez LEGAREC_TOKEN ou LEGAREC_TOKEN_FILE. Créez un jeton dans Mon compte › Sécurité et connexion › Claude (MCP).',
      );
    try {
      token = readFile(expandHome(file, home)).trim();
    } catch {
      throw new ConfigError('Fichier du jeton illisible : vérifiez le chemin donné dans LEGAREC_TOKEN_FILE et ses droits.');
    }
  }
  if (!TOKEN_FORMAT.test(token)) {
    throw new ConfigError(
      'Jeton mal formé : copiez le jeton entier, tel que Mon compte › Sécurité et connexion › Claude (MCP) l’a affiché (il commence par « lgp_ »).',
    );
  }
  return token;
};

export const readConfig = (sources: ConfigSources): Config => ({ apiUrl: parseApiUrl(sources.env.LEGAREC_API_URL), token: readToken(sources) });
