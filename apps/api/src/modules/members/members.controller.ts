import { handedInvitation, memberRemoval, membersData, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff, StaffOrDelegate, StaffOrOfficeDelegate } from '../../platform/access/access';
import { RequiresProof } from '../../platform/access/proof';
import { currentActor } from '../../platform/http/context';
import { Commits, OneTimeAnswer } from '../../platform/http/transaction.interceptor';
import type { StaffActor } from '../account/account.service';
import { MembersService } from './members.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const me = () => currentActor() as StaffActor;
/** The Director, or on their behalf the holder of the administrative delegation, the manager or the Developer. */
const Administers = () => StaffOrOfficeDelegate(['ADMINISTRATIVE'], 'DIRECTOR');
/** The Director, the Developer for the team, or the manager. */
const Supports = () => StaffOrOfficeDelegate(['TECHNICAL', 'ADMINISTRATIVE'], 'DIRECTOR');

@ApiTags('members')
@Controller('staff/members')
export class MembersController {
  constructor(@Inject(MembersService) private readonly members: MembersService) {}

  @Get()
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'DEVELOPER')
  @ApiOkResponse({ standardSchema: membersData })
  list() {
    return this.members.list(me());
  }

  @Post()
  @Administers()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  invite(@Body({ schema: bodies['POST /members'] }) body: In<'POST /members'>) {
    return this.members.invite(body);
  }

  @Delete(':id')
  @Administers()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  cancelInvitation(@Param('id') id: string) {
    return this.members.cancelInvitation(id);
  }

  /** No e-mail reaches the person: a link to hand over in person, shown once (05/12/2026). */
  @Post(':id/invitation-link')
  @Administers()
  @RequiresProof()
  @Commits()
  @OneTimeAnswer()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: handedInvitation })
  handOverInvitation(@Param('id') id: string) {
    return this.members.handOverInvitation(id);
  }

  @Post(':id/disable')
  @Administers()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  disable(@Param('id') id: string, @Body({ schema: bodies['POST /members/:id/disable'] }) body: In<'POST /members/:id/disable'>) {
    return this.members.disable(me(), id, body);
  }

  /** « Supprimer » (10/12/2026): never used, deleted for good; otherwise disabled then anonymized. */
  @Post(':id/erase')
  @Administers()
  @RequiresProof()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: memberRemoval })
  remove(@Param('id') id: string, @Body({ schema: bodies['POST /members/:id/erase'] }) body: In<'POST /members/:id/erase'>) {
    return this.members.remove(me(), id, body);
  }

  @Post(':id/enable')
  @Administers()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  enable(@Param('id') id: string) {
    return this.members.enable(id);
  }

  @Put(':id')
  @Administers()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  change(@Param('id') id: string, @Body({ schema: bodies['PUT /members/:id'] }) body: In<'PUT /members/:id'>) {
    return this.members.change(me(), id, body);
  }

  @RequiresProof()
  @Put(':id/role')
  @Administers()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  changeRole(@Param('id') id: string, @Body({ schema: bodies['PUT /members/:id/role'] }) { role }: In<'PUT /members/:id/role'>) {
    return this.members.changeRole(me(), id, role);
  }

  @Put(':id/extension')
  @StaffOrDelegate('TECHNICAL', 'DIRECTOR')
  @HttpCode(204)
  @ApiNoContentResponse()
  setExtension(@Param('id') id: string, @Body({ schema: bodies['PUT /members/:id/extension'] }) { extension }: In<'PUT /members/:id/extension'>) {
    return this.members.setExtension(id, extension);
  }

  @Post(':id/reset-link')
  @Supports()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  sendResetLink(@Param('id') id: string) {
    return this.members.support(me(), id, 'RESET_LINK');
  }

  @Post(':id/require-2fa')
  @Supports()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  requireSecondFactor(@Param('id') id: string) {
    return this.members.support(me(), id, 'SECOND_FACTOR_REQUIRED');
  }

  @RequiresProof()
  @Post(':id/reset-2fa')
  @Supports()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  resetSecondFactor(@Param('id') id: string) {
    return this.members.support(me(), id, 'SECOND_FACTOR_RESET');
  }

  @Post(':id/unlock')
  @Supports()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  unlock(@Param('id') id: string) {
    return this.members.support(me(), id, 'ACCOUNT_UNLOCKED');
  }
}
