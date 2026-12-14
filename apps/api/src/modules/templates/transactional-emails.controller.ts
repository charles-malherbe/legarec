import {
  REQUEST_BODIES,
  transactionalEmailDetail,
  transactionalEmailPreview,
  transactionalEmailPreviewQuery,
  transactionalEmailsData,
} from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { AnyStaff, Staff, StaffOrOfficeDelegate } from '../../platform/access/access';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import type { StaffActor } from '../cases/cases.service';
import { TransactionalEmailsService } from './transactional-emails.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
/** Import, restore, submit: the Director and the manager, as for the templates (PostgreSQL checks it again). */
const Edits = () => Staff('DIRECTOR', 'COLLECTION_MANAGER');

/**
 * « E-mails transactionnels » of Paramètres › Modèles (13/12/2026): read by the team, as the templates. Since the request of
 * the user of 13/12/2026 (lot H3), changed by the firm as a template of « Recouvrement »: imported by the Director or the
 * manager, published by the Director or the holder of the administrative delegation; never one of security (409). The
 * demonstration only in a preview: neither a case nor a person, no access code.
 */
@ApiTags('templates')
@Controller('staff/transactional-emails')
export class TransactionalEmailsController {
  constructor(@Inject(TransactionalEmailsService) private readonly emails: TransactionalEmailsService) {}

  @Get()
  @AnyStaff()
  @ApiOkResponse({ standardSchema: transactionalEmailsData })
  list() {
    return this.emails.list();
  }

  /** The e-mail as it leaves (subject and HTML), shown by the screen in a sandboxed frame: in service, waiting, or earlier. */
  @Get(':id/preview')
  @AnyStaff()
  @ApiOkResponse({ standardSchema: transactionalEmailPreview })
  preview(@Param('id') id: string, @Query({ schema: transactionalEmailPreviewQuery }) query: z.infer<typeof transactionalEmailPreviewQuery>) {
    return this.emails.preview(id, query);
  }

  /** Its file, its versions, the file waiting and its checks. */
  @Get(':id')
  @AnyStaff()
  @ApiOkResponse({ standardSchema: transactionalEmailDetail })
  detail(@Param('id') id: string) {
    return this.emails.detail(currentActor() as StaffActor, id);
  }

  @Post(':id/import')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  import(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /transactional-emails/:id/import'] }) { source, fileName }: In<'POST /transactional-emails/:id/import'>,
  ) {
    return this.emails.import(id, source, fileName);
  }

  @Delete(':id/import')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  cancel(@Param('id') id: string) {
    return this.emails.cancel(id, false);
  }

  @Post(':id/import/undo')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  undo(@Param('id') id: string) {
    return this.emails.cancel(id, true);
  }

  /** « Revenir au modèle du kit » (no version), or an earlier version: a new file to submit. */
  @Post(':id/restore')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  restore(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /transactional-emails/:id/restore'] }) { version }: In<'POST /transactional-emails/:id/restore'>,
  ) {
    return this.emails.restore(id, version);
  }

  @Post(':id/submit')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  submit(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /transactional-emails/:id/submit'] }) { acknowledged }: In<'POST /transactional-emails/:id/submit'>,
  ) {
    return this.emails.submit(id, acknowledged);
  }

  /** The Director, or on their behalf the holder of the administrative delegation. */
  @Post(':id/review')
  @StaffOrOfficeDelegate(['ADMINISTRATIVE'], 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  review(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /transactional-emails/:id/review'] }) { approved, reason }: In<'POST /transactional-emails/:id/review'>,
  ) {
    return this.emails.review(id, approved, reason);
  }
}
