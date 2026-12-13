import { letterImports, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { StaffOrOfficeDelegate } from '../../platform/access/access';
import { Commits } from '../../platform/http/transaction.interceptor';
import { LetterImportsService } from './letter-imports.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;

/**
 * « Importer depuis MySendingBox » of Documents › Suivi des courriers (13/12/2026): the Director, the Responsable du
 * recouvrement, and the Developer for the Director under the administrative delegation. PostgreSQL checks it again, and the
 * case of each letter.
 */
@ApiTags('reminders')
@Controller('staff/letters/imports')
@StaffOrOfficeDelegate(['ADMINISTRATIVE'], 'DIRECTOR', 'COLLECTION_MANAGER')
export class LetterImportsController {
  constructor(@Inject(LetterImportsService) private readonly imports: LetterImportsService) {}

  @Get()
  @ApiOkResponse({ standardSchema: letterImports })
  list() {
    return this.imports.list();
  }

  @Post()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  ask(@Body({ schema: bodies['POST /letters/imports'] }) body: In<'POST /letters/imports'>) {
    return this.imports.ask(body.since);
  }

  @Put(':id')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  decide(@Param('id') id: string, @Body({ schema: bodies['PUT /letters/imports/:id'] }) body: In<'PUT /letters/imports/:id'>) {
    return this.imports.decide(id, body);
  }

  @Delete(':id/case')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  unmatch(@Param('id') id: string) {
    return this.imports.unmatch(id);
  }
}
