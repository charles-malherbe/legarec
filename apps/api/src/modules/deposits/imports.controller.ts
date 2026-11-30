import { importDone, importReport, REQUEST_BODIES } from '@legarec/contracts';
import { Body, Controller, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { uploadedType } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { ClaimImports } from '../partners/imports';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;

/**
 * The import of a file of claims by the Director, for a creditor (30/11/2026): read as the creditor's own import is, then
 * each debtor opened at once, since the Director is the one who accepts deposits.
 */
@ApiTags('deposits')
@Controller('staff/imports')
@Staff('DIRECTOR')
export class StaffImportsController {
  constructor(@Inject(ClaimImports) private readonly imports: ClaimImports) {}

  /** Read line by line: nothing is created before the confirmation. */
  @Post('creditors/:id')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: importReport })
  read(@Param('id') creditorId: string, @Body({ schema: bodies['POST /imports/creditors/:id'] }) bytes: Uint8Array) {
    return this.imports.read(bytes, uploadedType(), creditorId);
  }

  @Post(':id/confirm')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: importDone })
  confirm(@Param('id') id: string, @Body({ schema: bodies['POST /imports/:id/confirm'] }) { expected }: In<'POST /imports/:id/confirm'>) {
    return this.imports.open(id, expected);
  }
}
