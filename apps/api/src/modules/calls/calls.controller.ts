import { callCampaigns, callsData, callsQuery, callTranscript, incomingCall, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsAsManager, ActsOnCases } from '../../platform/access/access';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import type { StaffActor } from '../account/account.service';
import { CallsService } from './calls.service';
import { CallCampaigns } from './campaigns';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const me = () => currentActor() as StaffActor;

/**
 * The page Appels: whoever reads cases calls on those they act on; the Developer under the administrative delegation, for the
 * Director, on those he reads for them (question 410), and nobody else.
 */
@ApiTags('calls')
@Controller('staff/calls')
export class CallsController {
  constructor(
    @Inject(CallsService) private readonly calls: CallsService,
    @Inject(CallCampaigns) private readonly campaigns: CallCampaigns,
  ) {}

  /** The queue of the day, and the cases of the campaign chosen (`?campaign=`, question 242). */
  @Get()
  @ActsOnCases()
  @ApiOkResponse({ standardSchema: callsData })
  queue(@Query({ schema: callsQuery }) { campaign }: z.infer<typeof callsQuery>) {
    return this.calls.queue(me(), campaign);
  }

  /** The campaigns offered by « Changer de campagne » (question 242). */
  @Get('campaigns')
  @ActsOnCases()
  @ApiOkResponse({ standardSchema: callCampaigns })
  campaignList() {
    return this.campaigns.list();
  }

  /** A new campaign: whoever calls (question 427), the delegated Developer for the Director (question 410). */
  @Post('campaigns')
  @ActsOnCases()
  @Commits()
  @ApiCreatedResponse({ description: 'Identifiant de la campagne.' })
  @ApiForbiddenResponse({ description: 'FORBIDDEN' })
  @ApiConflictResponse({ description: 'NAME_TAKEN : une campagne proposée porte déjà ce nom.' })
  @ApiUnprocessableEntityResponse({ description: 'INVALID : créancier inconnu.' })
  addCampaign(@Body({ schema: bodies['POST /calls/campaigns'] }) body: In<'POST /calls/campaigns'>): Promise<{ id: string }> {
    return this.campaigns.add(body);
  }

  /** Archived, or taken back by the « Annuler » of its toast. */
  @Put('campaigns/:id')
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ description: 'NOT_FOUND' })
  @ApiConflictResponse({ description: 'NAME_TAKEN : une campagne proposée porte déjà ce nom.' })
  async archiveCampaign(@Param('id') id: string, @Body({ schema: bodies['PUT /calls/campaigns/:id'] }) body: In<'PUT /calls/campaigns/:id'>) {
    await this.campaigns.archive(id, body.archived);
  }

  /**
   * Asked every 5 seconds by every page of the team who reads cases: nothing, or the call ringing on one's extension, from a
   * number of a case one reads; the delegated Developer for the Director (question 410).
   */
  @Get('incoming')
  @ActsOnCases()
  @ApiOkResponse({ standardSchema: incomingCall })
  incoming() {
    return this.calls.incoming(me());
  }

  @Put('incoming')
  @ActsOnCases()
  @HttpCode(204)
  @ApiNoContentResponse()
  async takeIncoming(@Body({ schema: bodies['PUT /calls/incoming'] }) body: In<'PUT /calls/incoming'>) {
    await this.calls.takeIncoming(me(), body.answered, body.caseId);
  }

  /**
   * The number that rings on the extension of the caller, told by the desktop application, which 3CX starts (26/12/2026): the
   * case one reads that has it, or nothing. The number stays in the body, never in an address.
   */
  @Post('incoming')
  @ActsOnCases()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: incomingCall })
  told(@Body({ schema: bodies['POST /calls/incoming'] }) body: In<'POST /calls/incoming'>) {
    return this.calls.told(me(), body.phone);
  }

  /**
   * The recording of a call (Équipe › Appels passés, « Écouter »; question 245): `id` is the call. The Director and the
   * manager, and the delegated Developer for the Director (question 410), on a case they read; each listening goes in the audit.
   */
  @Get('recordings/:id')
  @ActsAsManager()
  @ApiOkResponse({ description: 'L’enregistrement de l’appel (WAV), sous un nom neutre.' })
  async recording(@Param('id') id: string) {
    const sound = await this.calls.recording(id);
    return new StreamableFile(sound, { type: 'audio/wav', disposition: 'inline; filename="enregistrement.wav"', length: sound.byteLength });
  }

  /**
   * The transcription of a call (question 396): the Director and the manager, and the delegated Developer for the Director
   * (question 410), on a case they read; each reading audited.
   */
  @Get('transcripts/:id')
  @ActsAsManager()
  @ApiOkResponse({ standardSchema: callTranscript })
  transcript(@Param('id') id: string) {
    return this.calls.transcript(id);
  }

  @Post(':id/hangup')
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async hangup(@Param('id') id: string) {
    await this.calls.hangup(me(), id);
  }

  @Post(':id/qualification')
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async qualify(@Param('id') id: string, @Body({ schema: bodies['POST /calls/:id/qualification'] }) body: In<'POST /calls/:id/qualification'>) {
    await this.calls.qualify(me(), id, body);
  }

  @Delete(':id/qualification')
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async unqualify(@Param('id') id: string) {
    await this.calls.unqualify(me(), id);
  }

  /** After a call whose recording was announced: the assistant transcribes it and proposes its sheet (docs/ia.md, « Appels »). */
  @Post(':id/ai-summary')
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async aiSummary(@Param('id') id: string) {
    await this.calls.aiSummary(me(), id);
  }

  @Post(':id/ai-decision')
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async aiDecision(@Param('id') id: string, @Body({ schema: bodies['POST /calls/:id/ai-decision'] }) body: In<'POST /calls/:id/ai-decision'>) {
    await this.calls.aiDecision(me(), id, body.decision);
  }
}
