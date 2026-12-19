import { randomUUID } from 'node:crypto';
import { drawToken, type Digests } from '../crypto/digest';
import type { Database } from '../storage/database';

export interface ApiKey {
  id: string;
  name: string;
  admin: boolean;
  ratePerMinute: number;
  /** The only origin (scheme, host, port) its job notifications may be sent to; none: no notification. */
  webhookOrigin: string | null;
}
export interface ApiKeyItem extends ApiKey {
  createdAt: string;
  lastUsedAt: string | null;
}

interface Row {
  id: string;
  name: string;
  admin: number;
  rate_per_minute: number;
  webhook_origin: string | null;
  created_at: string;
  last_used_at: string | null;
}
const item = (row: Row): ApiKeyItem => ({
  id: row.id,
  name: row.name,
  admin: row.admin === 1,
  ratePerMinute: row.rate_per_minute,
  webhookOrigin: row.webhook_origin,
  createdAt: row.created_at,
  lastUsedAt: row.last_used_at,
});

export class KeyNameTaken extends Error {
  override readonly name = 'KeyNameTaken';
}

/** `https://n8n.example.fr:8443` from any URL of it; null for anything else than https (http only for a name of the local network is refused too). */
export function webhookOriginOf(text: string): string | null {
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * One key per internal client (CRM, n8n, team): drawn here, shown once, kept as its digest only. Revoking keeps the row, so
 * that the name and dates stay for the record; a revoked key never opens anything again.
 */
export class ApiKeys {
  constructor(
    private readonly db: Database,
    private readonly digests: Digests,
    private readonly defaultRate: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  create(input: { name: string; admin?: boolean; ratePerMinute?: number; webhookOrigin?: string | null }): { key: ApiKeyItem; token: string } {
    const name = input.name.trim();
    if (!/^[\p{L}\p{N} ._-]{1,60}$/u.test(name)) throw new RangeError('name');
    if (this.db.prepare('SELECT 1 FROM api_keys WHERE name = ? AND revoked_at IS NULL').get(name)) throw new KeyNameTaken();
    const token = drawToken();
    const row: Row = {
      id: randomUUID(),
      name,
      admin: input.admin ? 1 : 0,
      rate_per_minute: input.ratePerMinute ?? this.defaultRate,
      webhook_origin: input.webhookOrigin ?? null,
      created_at: this.now().toISOString(),
      last_used_at: null,
    };
    this.db
      .prepare('INSERT INTO api_keys (id, name, digest, admin, rate_per_minute, webhook_origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(row.id, row.name, this.digests.of('api-key', token), row.admin, row.rate_per_minute, row.webhook_origin, row.created_at);
    return { key: item(row), token };
  }

  list(): ApiKeyItem[] {
    return (this.db.prepare('SELECT * FROM api_keys WHERE revoked_at IS NULL ORDER BY created_at').all() as unknown as Row[]).map(item);
  }

  /** A live key by its id or its name. */
  byId(idOrName: string): ApiKeyItem | null {
    return this.list().find((key) => key.id === idOrName || key.name === idOrName) ?? null;
  }

  /** True when a live key had that id or that name. */
  revoke(idOrName: string): boolean {
    const result = this.db
      .prepare('UPDATE api_keys SET revoked_at = ? WHERE revoked_at IS NULL AND (id = ? OR name = ?)')
      .run(this.now().toISOString(), idOrName, idOrName);
    return Number(result.changes) > 0;
  }

  /** The live key of a token, or null. The lookup is by digest: the token itself is never compared nor kept. */
  verify(token: string): ApiKey | null {
    if (!/^lgr_[A-Za-z0-9_-]{43}$/u.test(token)) return null;
    const row = this.db.prepare('SELECT * FROM api_keys WHERE digest = ? AND revoked_at IS NULL').get(this.digests.of('api-key', token)) as Row | undefined;
    if (!row) return null;
    this.db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(this.now().toISOString(), row.id);
    const { createdAt: _created, lastUsedAt: _used, ...key } = item(row);
    return key;
  }
}
