import { issuedServiceToken, REQUEST_BODIES, serviceAccountsData, serviceWhoami, type ServiceScope } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { ServiceAccount, Staff, StaffOrDelegate } from '../../platform/access/access';
import { RequiresProof } from '../../platform/access/proof';
import { Audit } from '../../platform/audit/audit';
import type { Actor } from '../../platform/database/actor';
import { Database } from '../../platform/database/database';
import { conflict, notFound, unauthorized } from '../../platform/errors/api-error';
import { ago, capitalized, longDay } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits, OneTimeAnswer } from '../../platform/http/transaction.interceptor';
import { ServiceTokens } from '../auth/service-tokens';

const bodies = REQUEST_BODIES.staff;
type Issued = z.infer<typeof issuedServiceToken>;

/**
 * Service accounts (lot X): how n8n calls the API. Paramètres techniques › Intégrations et API. The token is drawn here and
 * shown once; only its digest is kept, and nothing of it reaches a log, an audit line or a key of idempotence.
 */
@ApiTags('service-accounts')
@Controller('staff/service-accounts')
export class ServiceAccountsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(ServiceTokens) private readonly tokens: ServiceTokens,
  ) {}

  /** The live accounts: a revoked one leaves the list, the audit keeps its trace. */
  @Get()
  @Staff('DIRECTOR', 'DEVELOPER')
  @ApiOkResponse({ standardSchema: serviceAccountsData })
  async list(): Promise<z.infer<typeof serviceAccountsData>> {
    const { tx } = this.database;
    const found = await tx.serviceAccount.findMany({
      where: { revokedAt: null },
      select: { id: true, name: true, scopes: true, createdBy: true, createdAt: true, renewedAt: true, lastUsedAt: true },
      orderBy: [{ createdAt: 'asc' }],
    });
    const people = await tx.user.findMany({
      where: { id: { in: [...new Set(found.map((item) => item.createdBy))] } },
      select: { id: true, firstName: true, lastName: true },
    });
    const names = new Map(people.map((person) => [person.id, `${person.firstName} ${person.lastName}`]));
    const now = new Date();
    return {
      items: found.map((item) => ({
        id: item.id,
        name: item.name,
        scopes: item.scopes as ServiceScope[],
        createdBy: names.get(item.createdBy) ?? '—',
        created: longDay(item.createdAt),
        renewed: capitalized(ago(item.renewedAt, now)),
        used: item.lastUsedAt ? ago(item.lastUsedAt, now) : 'jamais',
      })),
    };
  }

  @RequiresProof()
  @Post()
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @OneTimeAnswer()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: issuedServiceToken })
  async create(@Body({ schema: bodies['POST /service-accounts'] }) { name, scopes }: z.infer<(typeof bodies)['POST /service-accounts']>): Promise<Issued> {
    const { tx } = this.database;
    if (await tx.serviceAccount.findFirst({ where: { name, revokedAt: null }, select: { id: true } })) throw conflict('NAME_TAKEN');
    const id = randomUUID();
    const { token, digest } = this.tokens.draw();
    await tx.$executeRaw`SELECT app.create_service_account(${id}::uuid, ${name}, ${scopes}::service_scope[], ${digest})`;
    await this.audit.log({ action: 'SERVICE_ACCOUNT_CREATED', entity: { type: 'service_account', id }, params: { count: scopes.length } });
    return { token };
  }

  /** A new token; the previous one stops at once. */
  @RequiresProof()
  @Post(':id/renew')
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @OneTimeAnswer()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: issuedServiceToken })
  async renew(@Param('id') id: string): Promise<Issued> {
    await this.live(id);
    const { token, digest } = this.tokens.draw();
    await this.database.tx.$executeRaw`SELECT app.renew_service_account(${id}::uuid, ${digest})`;
    await this.audit.log({ action: 'SERVICE_ACCOUNT_RENEWED', entity: { type: 'service_account', id } });
    return { token };
  }

  /** At once, by the Director or the Developer with the technical delegation: a token that leaked must stop now. */
  @RequiresProof()
  @Post(':id/revoke')
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async revoke(@Param('id') id: string): Promise<void> {
    await this.live(id);
    await this.database.tx.$executeRaw`SELECT app.revoke_service_account(${id}::uuid)`;
    await this.audit.log({ action: 'SERVICE_ACCOUNT_REVOKED', entity: { type: 'service_account', id } });
  }

  private async live(id: string): Promise<void> {
    const found = await this.database.tx.serviceAccount.findFirst({ where: { id, revokedAt: null }, select: { id: true } });
    if (!found) throw notFound();
  }
}

/** What n8n itself calls. Only the routes that a decision provides: the check of the connection for now (question 395). */
@ApiTags('service')
@Controller('service')
export class ServiceController {
  constructor(@Inject(Database) private readonly database: Database) {}

  @Get('whoami')
  @ServiceAccount('STATUS')
  @ApiOkResponse({ standardSchema: serviceWhoami })
  async whoami(): Promise<z.infer<typeof serviceWhoami>> {
    const actor = currentActor() as Extract<Actor, { kind: 'service' }>;
    const found = await this.database.tx.serviceAccount.findFirst({ where: { id: actor.accountId }, select: { id: true, name: true, scopes: true } });
    // Revoked between the check of its token and now: nobody.
    if (!found) throw unauthorized();
    return { id: found.id, name: found.name, scopes: found.scopes as ServiceScope[] };
  }
}
