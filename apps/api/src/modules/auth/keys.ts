import { Inject, Injectable } from '@nestjs/common';
import { CONFIG, type Config } from '../../platform/config/config';
import { deriveKey, digest, Keyring } from '../../platform/crypto/keyring';

type Keys = Pick<Config, 'SESSION_SIGNING_KEY' | 'SESSION_SIGNING_KEY_PREVIOUS' | 'VAULT_MASTER_KEY' | 'VAULT_MASTER_KEY_PREVIOUS'>;
/** 32 characters, so that each byte of a digest draws one evenly. */
const TOKEN = 'abcdefghijkmnpqrstuvwxyz23456789';
const bytes = (value: string | undefined) => (value ? [Buffer.from(value, 'base64')] : []);

/** Digests and secrets of the accounts: a copy of the database alone opens nothing. */
@Injectable()
export class AuthKeys {
  /** The current key, then the previous one while it is being renewed. */
  private readonly sessions: Buffer[];
  private readonly links: Buffer[];
  private readonly devices: Buffer;
  private readonly letters: Buffer;
  private readonly lookups: Buffer;
  /** Tokens of the service accounts: from the master key, so that renewing the signing key does not cut n8n off. */
  private readonly services: Buffer[];
  /** API keys (26/12/2026): from the master key too, for the same reason. */
  private readonly opened: Buffer[];
  /** Key of the counters of the debtors, whatever their identifier (the sign-in of a debtor hashes their id with it). */
  readonly debtorCounters: Buffer;
  /** Secrets of the authentication applications. */
  readonly vault: Keyring;

  constructor(@Inject(CONFIG) config: Keys) {
    const signing = [...bytes(config.SESSION_SIGNING_KEY), ...bytes(config.SESSION_SIGNING_KEY_PREVIOUS)];
    const [master, ...older] = [...bytes(config.VAULT_MASTER_KEY), ...bytes(config.VAULT_MASTER_KEY_PREVIOUS)] as [Buffer, ...Buffer[]];
    this.sessions = signing.map((key) => deriveKey(key, 'session'));
    this.links = signing.map((key) => deriveKey(key, 'link'));
    this.devices = deriveKey(signing[0]!, 'device');
    // Not from the signing key: renewing it must not forget a lock.
    this.lookups = deriveKey(master, 'lookup');
    this.letters = deriveKey(master, 'letter-link');
    this.debtorCounters = deriveKey(master, 'debtor-counter');
    this.services = [master, ...older].map((key) => deriveKey(key, 'service-account'));
    this.opened = [master, ...older].map((key) => deriveKey(key, 'api-key'));
    this.vault = new Keyring(
      deriveKey(master, 'second-factor'),
      older.map((key) => deriveKey(key, 'second-factor')),
    );
  }

  sessionHash = (token: string): Buffer => digest(this.sessions[0]!, token);
  sessionHashes = (token: string): string[] => this.sessions.map((key) => digest(key, token).toString('hex'));
  linkHash = (token: string): Buffer => digest(this.links[0]!, token);
  linkHashes = (token: string): string[] => this.links.map((key) => digest(key, token).toString('hex'));
  deviceHash = (token: string): Buffer => digest(this.devices, token);
  serviceHash = (token: string): Buffer => digest(this.services[0]!, token);
  serviceHashes = (token: string): string[] => this.services.map((key) => digest(key, token).toString('hex'));
  apiKeyHash = (token: string): Buffer => digest(this.opened[0]!, token);
  apiKeyHashes = (token: string): string[] => this.opened.map((key) => digest(key, token).toString('hex'));
  /** A link of a letter or a text message to the space of the debtor: from the master key, so that renewing the signing key keeps it. */
  debtorLink = (token: string): Buffer => digest(this.lookups, `debtor-link:${token}`);
  /**
   * The token of the letters of a case (30/12/2026), the same in each of them: 12 characters without l nor o, 0 nor 1, that
   * may be typed from paper. Nothing of the case is read in it, and it is kept nowhere.
   */
  letterToken = (caseId: string): string => [...digest(this.letters, caseId).subarray(0, 12)].map((byte) => TOKEN[byte % TOKEN.length]).join('');
  /** Keyed fingerprint of an access code: what the sign-in of a debtor compares, without the code being opened. */
  accessCode = (code: string): Buffer => digest(this.lookups, `access-code:${code.trim().toUpperCase()}`);
  /** Counter of the failures of an address or of an account, known or not. */
  attempt = (what: 'sign-in' | 'second-factor' | 'password' | 'debtor' | 'unlock', of: string): Buffer =>
    digest(this.lookups, `${what}:${of.trim().toLowerCase()}`);
}
