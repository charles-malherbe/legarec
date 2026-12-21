import { issuedPersonalToken, personalTokensData, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { AnyStaff } from '../../platform/access/access';
import { RequiresProof } from '../../platform/access/proof';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { notFound } from '../../platform/errors/api-error';
import { ago, longDay } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { Commits, OneTimeAnswer } from '../../platform/http/transaction.interceptor';
import type { StaffActor } from '../account/account.service';
import { PersonalTokens } from '../auth/personal-tokens';
import { SettingValues } from '../settings/values';

const bodies = REQUEST_BODIES.staff;

/**
 * Mon compte › Claude (MCP), 21/12/2026: the personal tokens with which Claude reads, by MCP, what this member reads in the
 * Espace. Drawn here and shown once; only their digest is kept, and nothing of them reaches a log, an audit line or a key
 * of idempotence. Each member sees and revokes their own.
 */
@ApiTags('personal-tokens')
@Controller('staff/personal-tokens')
@AnyStaff()
export class PersonalTokensController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(PersonalTokens) private readonly tokens: PersonalTokens,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: personalTokensData })
  async list(): Promise<z.infer<typeof personalTokensData>> {
    const { tx } = this.database;
    const now = new Date();
    const found = await tx.personalToken.findMany({
      where: { userId: (currentActor() as StaffActor).userId, revokedAt: null, expiresAt: { gt: now } },
      select: { id: true, name: true, createdAt: true, expiresAt: true, lastUsedAt: true },
      orderBy: [{ createdAt: 'asc' }],
    });
    const values = await SettingValues.read(tx);
    return {
      enabled: values.checked('technical', 'integrations', 'claude'),
      items: found.map((item) => ({
        id: item.id,
        name: item.name,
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
  @ApiOkResponse({ standardSchema: issuedPersonalToken })
  async create(@Body({ schema: bodies['POST /personal-tokens'] }) { name }: z.infer<(typeof bodies)['POST /personal-tokens']>) {
    const id = randomUUID();
    const { token, digest } = this.tokens.draw();
    const [row] = await this.database.tx.$queryRaw<{ until: Date }[]>`SELECT app.create_personal_token(${id}::uuid, ${name}, ${digest}) AS until`;
    await this.audit.log({ action: 'PERSONAL_TOKEN_CREATED', entity: { type: 'personal_token', id } });
    return { token, expires: longDay(row!.until) };
  }

  /** At once: a token on a computer lost must stop now. */
  @Delete(':id')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async revoke(@Param('id') id: string): Promise<void> {
    const found = await this.database.tx.personalToken.findFirst({
      where: { id, userId: (currentActor() as StaffActor).userId, revokedAt: null },
      select: { id: true },
    });
    if (!found) throw notFound();
    await this.database.tx.$executeRaw`SELECT app.revoke_personal_token(${id}::uuid)`;
    await this.audit.log({ action: 'PERSONAL_TOKEN_REVOKED', entity: { type: 'personal_token', id } });
  }
}
