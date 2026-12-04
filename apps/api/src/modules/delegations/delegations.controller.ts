import { DELEGATE_ROLES, delegationsData, REQUEST_BODIES, type Delegation, type Role } from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { RequiresProof } from '../../platform/access/proof';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { notFound } from '../../platform/errors/api-error';
import { Outbox } from '../../platform/queue/outbox';

const bodies = REQUEST_BODIES.staff;
const KINDS: Record<string, Delegation> = { technical: 'TECHNICAL', administrative: 'ADMINISTRATIVE' };
const HOLDERS: Record<string, Role> = { developer: 'DEVELOPER', manager: 'COLLECTION_MANAGER' };

/** The Director alone gives or withdraws a delegation, with immediate effect; a delegate never takes one back. */
@ApiTags('delegations')
@Controller('staff/delegations')
@Staff('DIRECTOR')
export class DelegationsController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(Outbox) private readonly outbox: Outbox,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: delegationsData })
  async data(): Promise<z.infer<typeof delegationsData>> {
    const { tx } = this.database;
    const open = await tx.delegation.findMany({ where: { withdrawnAt: null }, select: { kind: true, delegateRole: true } });
    const people = await tx.user.findMany({
      where: { role: { in: ['DEVELOPER', 'COLLECTION_MANAGER'] }, status: 'ACTIVE' },
      select: { role: true, firstName: true, lastName: true },
    });
    const holds = (role: Role, kind: Delegation) => open.some((delegation) => delegation.kind === kind && delegation.delegateRole === role);
    const holder = (role: string) => {
      const person = people.find((item) => item.role === role);
      return person ? `${person.firstName} ${person.lastName}` : 'aucun titulaire';
    };
    return {
      developer: { name: holder('DEVELOPER'), technical: holds('DEVELOPER', 'TECHNICAL'), administrative: holds('DEVELOPER', 'ADMINISTRATIVE') },
      manager: { name: holder('COLLECTION_MANAGER'), administrative: holds('COLLECTION_MANAGER', 'ADMINISTRATIVE') },
    };
  }

  @RequiresProof()
  @Put(':holder/:kind')
  @HttpCode(204)
  @ApiNoContentResponse()
  async set(
    @Param('holder') person: string,
    @Param('kind') name: string,
    @Body({ schema: bodies['PUT /delegations/:holder/:kind'] }) { active }: z.infer<(typeof bodies)['PUT /delegations/:holder/:kind']>,
  ) {
    const kind = Object.hasOwn(KINDS, name) ? KINDS[name] : undefined;
    const holder = Object.hasOwn(HOLDERS, person) ? HOLDERS[person] : undefined;
    if (!kind || !holder || !DELEGATE_ROLES[kind].includes(holder)) throw notFound();
    const [row] = await this.database.tx.$queryRaw<
      { id: string | null }[]
    >`SELECT app.set_delegation(${kind}::delegation_kind, ${holder}::user_role, ${active}) AS id`;
    // Already so: nothing to note nor to tell.
    if (!row?.id) return;
    await this.audit.log({
      action: active ? 'DELEGATION_GIVEN' : 'DELEGATION_WITHDRAWN',
      entity: { type: 'delegation', id: row.id },
      params: { delegation: kind, role: holder },
    });
    await this.outbox.add({ queue: 'email', name: 'delegation-changed', payload: { delegationId: row.id, active } });
  }
}
