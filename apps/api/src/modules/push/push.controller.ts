import { REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, Delete, HttpCode, Inject, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { AnyStaff } from '../../platform/access/access';
import { Database } from '../../platform/database/database';
import { forbidden } from '../../platform/errors/api-error';
import { currentActor } from '../../platform/http/context';
import type { StaffActor } from '../account/account.service';
import { Vault } from '../vault/vault';
import { PHONE } from './push.jobs';

const bodies = REQUEST_BODIES.staff;
const mySession = () => {
  const { session } = currentActor() as StaffActor;
  if (!session) throw forbidden();
  return session.id;
};

/** « Sur ce téléphone » (24/12/2026): the phone that opened this session is told of what is new, until that session is closed. */
@ApiTags('account')
@Controller('staff/account/push')
@AnyStaff()
export class PushController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Vault) private readonly vault: Vault,
  ) {}

  @Put()
  @HttpCode(204)
  @ApiNoContentResponse()
  async add(@Body({ schema: bodies['PUT /account/push'] }) { token }: z.infer<(typeof bodies)['PUT /account/push']>): Promise<void> {
    const id = mySession();
    // Drawn by Firebase, too long to be guessed: its digest needs no key.
    const hash = new Uint8Array(createHash('sha256').update(token).digest());
    const cipher = new Uint8Array(this.vault.sealFor({ ...PHONE, id }, token));
    await this.database.tx.$executeRaw`SELECT app.save_push_device(${id}::uuid, ${hash}, ${cipher})`;
  }

  @Delete()
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(): Promise<void> {
    await this.database.tx.$executeRaw`SELECT app.remove_push_device(${mySession()}::uuid)`;
  }
}
