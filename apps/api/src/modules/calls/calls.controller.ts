import { callsData, incomingCall, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, StreamableFile } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { AnyStaff, Staff } from '../../platform/access/access';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import type { StaffActor } from '../account/account.service';
import { CallsService } from './calls.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const me = () => currentActor() as StaffActor;

/** The page Appels: whoever reads cases calls on those they act on; the Developer reads none. */
@ApiTags('calls')
@Controller('staff/calls')
export class CallsController {
  constructor(@Inject(CallsService) private readonly calls: CallsService) {}

  @Get()
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @ApiOkResponse({ standardSchema: callsData })
  queue() {
    return this.calls.queue(me());
  }

  /** Asked every 5 seconds by every page of the team: nothing, or the call ringing on one's extension. */
  @Get('incoming')
  @AnyStaff()
  @ApiOkResponse({ standardSchema: incomingCall })
  incoming() {
    return this.calls.incoming(me());
  }

  @Put('incoming')
  @AnyStaff()
  @HttpCode(204)
  @ApiNoContentResponse()
  async takeIncoming(@Body({ schema: bodies['PUT /calls/incoming'] }) body: In<'PUT /calls/incoming'>) {
    await this.calls.takeIncoming(me(), body.answered);
  }

  /**
   * The recording of a call (Équipe › Appels passés, « Écouter »; question 245): `id` is the call. The Director and the
   * manager, on a case they read; each listening goes in the audit.
   */
  @Get('recordings/:id')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @ApiOkResponse({ description: 'L’enregistrement de l’appel (WAV), sous un nom neutre.' })
  async recording(@Param('id') id: string) {
    const sound = await this.calls.recording(id);
    return new StreamableFile(sound, { type: 'audio/wav', disposition: 'inline; filename="enregistrement.wav"', length: sound.byteLength });
  }

  @Post(':id/hangup')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async hangup(@Param('id') id: string) {
    await this.calls.hangup(me(), id);
  }

  @Post(':id/qualification')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async qualify(@Param('id') id: string, @Body({ schema: bodies['POST /calls/:id/qualification'] }) body: In<'POST /calls/:id/qualification'>) {
    await this.calls.qualify(me(), id, body);
  }

  @Delete(':id/qualification')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async unqualify(@Param('id') id: string) {
    await this.calls.unqualify(me(), id);
  }

  /** After a call whose recording was announced: the assistant transcribes it and proposes its sheet (docs/ia.md, « Appels »). */
  @Post(':id/ai-summary')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async aiSummary(@Param('id') id: string) {
    await this.calls.aiSummary(me(), id);
  }

  @Post(':id/ai-decision')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async aiDecision(@Param('id') id: string, @Body({ schema: bodies['POST /calls/:id/ai-decision'] }) body: In<'POST /calls/:id/ai-decision'>) {
    await this.calls.aiDecision(me(), id, body.decision);
  }
}
