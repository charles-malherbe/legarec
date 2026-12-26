import { API_KEYS_MAX, apiKeysData, issuedApiKey, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { RequiresProof } from '../../platform/access/proof';
import { Audit } from '../../platform/audit/audit';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import { ago, longDay } from '../../platform/format';
import { Commits, OneTimeAnswer } from '../../platform/http/transaction.interceptor';
import { ApiKeys } from '../auth/api-keys';
import { readServices } from '../settings/services';

const bodies = REQUEST_BODIES.staff;

/**
 * Paramètres techniques › Intégrations et API › « Clés d'API » (26/12/2026). The key is drawn here and shown once; only its
 * digest is kept, and nothing of it reaches a log, an audit line or a key of idempotence.
 */
@ApiTags('api-keys')
@Controller('staff/api-keys')
@Staff('DIRECTOR', 'DEVELOPER')
export class ApiKeysController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(ApiKeys) private readonly keys: ApiKeys,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** The live keys: a revoked or an expired one leaves the list, the audit keeps its trace. */
  @Get()
  @ApiOkResponse({ standardSchema: apiKeysData })
  async list(): Promise<z.infer<typeof apiKeysData>> {
    const { tx } = this.database;
    const now = new Date();
    const found = await tx.apiKey.findMany({
      where: { revokedAt: null, expiresAt: { gt: now } },
      select: { id: true, name: true, createdBy: true, createdAt: true, expiresAt: true, lastUsedAt: true },
      orderBy: [{ createdAt: 'asc' }],
    });
    const people = await tx.user.findMany({
      where: { id: { in: [...new Set(found.map((item) => item.createdBy))] } },
      select: { id: true, firstName: true, lastName: true },
    });
    const names = new Map(people.map((person) => [person.id, `${person.firstName} ${person.lastName}`]));
    return {
      docsUrl: `${(await readServices(tx, this.config.NODE_ENV)).api}/docs`,
      items: found.map((item) => ({
        id: item.id,
        name: item.name,
        createdBy: names.get(item.createdBy) ?? '—',
        created: longDay(item.createdAt),
        expires: longDay(item.expiresAt),
        used: item.lastUsedAt ? ago(item.lastUsedAt, now) : 'jamais',
      })),
    };
  }

  @RequiresProof()
  @Post()
  @Commits()
  @OneTimeAnswer()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: issuedApiKey })
  async create(@Body({ schema: bodies['POST /api-keys'] }) { name, days }: z.infer<(typeof bodies)['POST /api-keys']>): Promise<z.infer<typeof issuedApiKey>> {
    const { tx } = this.database;
    // An expired key that nobody revoked still holds its name.
    if (await tx.apiKey.findFirst({ where: { name, revokedAt: null }, select: { id: true } })) throw conflict('NAME_TAKEN');
    if ((await tx.apiKey.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } })) >= API_KEYS_MAX) throw conflict('TOO_MANY_KEYS');
    const id = randomUUID();
    const { key, digest } = this.keys.draw();
    const [row] = await tx.$queryRaw<{ until: Date }[]>`SELECT app.create_api_key(${id}::uuid, ${name}, ${digest}, ${Number(days)}::integer) AS until`;
    await this.audit.log({ action: 'API_KEY_CREATED', entity: { type: 'api_key', id } });
    return { key, expires: longDay(row!.until) };
  }

  @RequiresProof()
  @Post(':id/revoke')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async revoke(@Param('id') id: string): Promise<void> {
    if (!(await this.database.tx.apiKey.findFirst({ where: { id, revokedAt: null }, select: { id: true } }))) throw notFound();
    await this.database.tx.$executeRaw`SELECT app.revoke_api_key(${id}::uuid)`;
    await this.audit.log({ action: 'API_KEY_REVOKED', entity: { type: 'api_key', id } });
  }
}
