import {
  creditorAgreement,
  creditorChoices,
  creditorCreated,
  creditorDetail,
  creditorFile,
  creditorListItem,
  creditorFigures,
  REQUEST_BODIES,
  revealedIban,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, StreamableFile } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Staff, StaffOrDelegate } from '../../platform/access/access';
import { RequiresProof } from '../../platform/access/proof';
import { forbidden } from '../../platform/errors/api-error';
import { currentActor, uploadedType } from '../../platform/http/context';
import { Commits, OneTimeAnswer } from '../../platform/http/transaction.interceptor';
import { AGREEMENT_FILE_NAME, CreditorAgreements } from './agreements';
import { CreditorsService, type StaffActor } from './creditors.service';

const bodies = REQUEST_BODIES.staff;
const me = () => currentActor() as StaffActor;
/** Read by whoever holds cases, and by the Developer for the Director with the administrative delegation (question 275). */
/** The bank accounts of the creditors: the Director, or the manager on their behalf; never the Developer (question 275). */
const KeepsBankAccounts = () => StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR');
const notDeveloper = () => {
  if (me().role === 'DEVELOPER') throw forbidden();
};
const ReadsCreditors = () => StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER');

@ApiTags('creditors')
@Controller('staff/creditors')
export class CreditorsController {
  constructor(
    @Inject(CreditorsService) private readonly creditors: CreditorsService,
    @Inject(CreditorAgreements) private readonly agreements: CreditorAgreements,
  ) {}

  @Get()
  @ReadsCreditors()
  @ApiOkResponse({ standardSchema: z.array(creditorListItem) })
  list() {
    return this.creditors.list();
  }

  @Get('figures')
  @ReadsCreditors()
  @ApiOkResponse({ standardSchema: creditorFigures })
  figures() {
    return this.creditors.figures();
  }

  @Get('choices')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @ApiOkResponse({ standardSchema: creditorChoices })
  choices() {
    return this.creditors.choices(me());
  }

  @Get(':id')
  @ReadsCreditors()
  @ApiOkResponse({ standardSchema: creditorDetail })
  detail(@Param('id') id: string) {
    return this.creditors.detail(me(), id);
  }

  @Get(':id/file')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @ApiOkResponse({ standardSchema: creditorFile })
  file(@Param('id') id: string) {
    return this.creditors.file(me(), id);
  }

  @Post()
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: creditorCreated })
  create(@Body({ schema: bodies['POST /creditors'] }) body: z.infer<(typeof bodies)['POST /creditors']>) {
    return this.creditors.create(me(), body);
  }

  @Put(':id')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  change(@Param('id') id: string, @Body({ schema: bodies['PUT /creditors/:id'] }) body: z.infer<(typeof bodies)['PUT /creditors/:id']>) {
    return this.creditors.change(me(), id, body);
  }

  @Post(':id/amendments')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  amend(@Param('id') id: string, @Body({ schema: bodies['POST /creditors/:id/amendments'] }) body: z.infer<(typeof bodies)['POST /creditors/:id/amendments']>) {
    return this.creditors.amend(me(), id, body);
  }

  /** Signed mandate agreement (question 198): what the creditor reads, and a newer file not shown yet. */
  @Get(':id/agreement')
  @ReadsCreditors()
  @ApiOkResponse({ standardSchema: creditorAgreement })
  agreement(@Param('id') id: string) {
    return this.agreements.view(id);
  }

  @Get(':id/agreement/file')
  @ReadsCreditors()
  @ApiOkResponse({ description: 'La convention signée, sous un nom neutre.' })
  async agreementFile(@Param('id') id: string) {
    const bytes = await this.agreements.staffFile(id);
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${AGREEMENT_FILE_NAME}"`, length: bytes.byteLength });
  }

  /** The body is the PDF alone, without its name; it replaces the former one once ClamAV finds it clean. */
  @Post(':id/agreement')
  @Staff('DIRECTOR', 'COLLECTION_MANAGER')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  putAgreement(@Param('id') id: string, @Body({ schema: bodies['POST /creditors/:id/agreement'] }) bytes: Uint8Array) {
    return this.agreements.upload(id, bytes, uploadedType());
  }

  @RequiresProof()
  @Post(':id/bank-accounts')
  @KeepsBankAccounts()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  replace(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /creditors/:id/bank-accounts'] }) body: z.infer<(typeof bodies)['POST /creditors/:id/bank-accounts']>,
  ) {
    notDeveloper();
    return this.creditors.replaceAccount(me(), id, body);
  }

  @RequiresProof()
  @Post(':id/bank-accounts/:accountId/confirm')
  @KeepsBankAccounts()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  confirm(
    @Param('id') id: string,
    @Param('accountId') accountId: string,
    @Body({ schema: bodies['POST /creditors/:id/bank-accounts/:accountId/confirm'] })
    { confirmedWith }: z.infer<(typeof bodies)['POST /creditors/:id/bank-accounts/:accountId/confirm']>,
  ) {
    notDeveloper();
    return this.creditors.confirmAccount(me(), id, accountId, confirmedWith);
  }

  @Post(':id/bank-accounts/:accountId/reveal')
  @KeepsBankAccounts()
  @Commits()
  @OneTimeAnswer()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: revealedIban })
  reveal(@Param('id') id: string, @Param('accountId') accountId: string) {
    notDeveloper();
    return this.creditors.reveal(id, accountId);
  }
}
