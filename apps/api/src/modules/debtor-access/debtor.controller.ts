import {
  codeBySms,
  debtorCase,
  debtorLink,
  debtorMessages,
  debtorSession,
  paymentInfo,
  planSignatureCodeSent,
  REQUEST_BODIES,
  uploadedFile,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, StreamableFile } from '@nestjs/common';
import { ApiGoneResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsOnCases, Anonymous, Debtor } from '../../platform/access/access';
import { ApiError } from '../../platform/errors/api-error';
import { currentActor, uploadedType } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { LimitedSpace } from './limited';
import { RIB_FILE_NAME } from './rib';
import { PortalMessages } from './portal-messages';
import { DebtorSignIn } from '../auth/debtor-sign-in';
import { DebtorViews } from './debtor-views';

const bodies = REQUEST_BODIES.debtor;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const me = () => (currentActor() as { kind: 'debtor'; debtorId: string }).debtorId;

/** paiement.legarec.fr: no account, an identifier and a code. */
@ApiTags('debtor')
@Controller('debtor')
export class DebtorController {
  constructor(
    @Inject(DebtorSignIn) private readonly signIn: DebtorSignIn,
    @Inject(DebtorViews) private readonly views: DebtorViews,
    @Inject(PortalMessages) private readonly messages: PortalMessages,
    @Inject(LimitedSpace) private readonly limited: LimitedSpace,
  ) {}

  @Get('session')
  @Debtor()
  @ApiOkResponse({ standardSchema: debtorSession })
  session() {
    return this.views.session(me());
  }

  /** Same answer for an unknown identifier and a wrong code: `INVALID`, `LOCKED`, `BLOCKED`, `TOO_MANY`. */
  @Post('access')
  @Anonymous('debtor')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: debtorSession })
  async access(@Body({ schema: bodies['POST /debtor/access'] }) { identifier, code, remember }: In<'POST /debtor/access'>) {
    const debtorId = await this.signIn.access(identifier, code, remember);
    return this.signIn.asDebtor(debtorId, () => this.views.session(debtorId));
  }

  @Post('logout')
  @Anonymous('debtor')
  @HttpCode(204)
  @ApiNoContentResponse()
  logout() {
    return this.signIn.close();
  }

  @Get('cases/:id')
  @Debtor()
  @ApiOkResponse({ standardSchema: debtorCase })
  detail(@Param('id') id: string) {
    return this.views.detail(id);
  }

  /** The link of a letter or a text message: it fills the identifier in, never the code. */
  @Get('links/:token')
  @Anonymous('debtor')
  @ApiOkResponse({ standardSchema: debtorLink })
  link(@Param('token') token: string) {
    return this.limited.link(token);
  }

  @Post('code-by-sms')
  @Anonymous('debtor')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: codeBySms })
  codeBySms(@Body({ schema: bodies['POST /debtor/code-by-sms'] }) identifier: In<'POST /debtor/code-by-sms'>) {
    return this.limited.codeBySms(identifier);
  }

  @Get('limited/payment')
  @Anonymous('debtor')
  @ApiOkResponse({ standardSchema: paymentInfo })
  limitedPayment() {
    return this.limited.payment();
  }

  @Get('limited/rib/file')
  @Anonymous('debtor')
  @ApiOkResponse({ description: 'Le RIB du compte dédié du cabinet, en PDF.' })
  async limitedRib() {
    return pdfFile(await this.limited.rib(), RIB_FILE_NAME);
  }

  @Post('limited/messages')
  @Anonymous('debtor')
  @HttpCode(204)
  @ApiNoContentResponse()
  limitedMessage(@Body({ schema: bodies['POST /debtor/limited/messages'] }) body: In<'POST /debtor/limited/messages'>) {
    return this.limited.message(body);
  }

  @Get('cases/:id/messages')
  @Debtor()
  @ApiOkResponse({ standardSchema: debtorMessages })
  list(@Param('id') id: string) {
    return this.messages.list(id);
  }

  /** The access code is taken out of what the debtor writes, before anything keeps it. */
  @Post('cases/:id/messages')
  @Debtor()
  @HttpCode(204)
  @ApiNoContentResponse()
  write(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /debtor/cases/:id/messages'] }) { text, attachmentKind, attachments }: In<'POST /debtor/cases/:id/messages'>,
  ) {
    return this.messages.write(id, text, attachmentKind, attachments);
  }

  @Post('cases/:id/messages/read')
  @Debtor()
  @HttpCode(204)
  @ApiNoContentResponse()
  read(@Param('id') id: string) {
    return this.messages.read(id);
  }

  @Post('cases/:id/requests')
  @Debtor()
  @HttpCode(204)
  @ApiNoContentResponse()
  request(@Param('id') id: string, @Body({ schema: bodies['POST /debtor/cases/:id/requests'] }) request: In<'POST /debtor/cases/:id/requests'>) {
    return this.messages.request(id, request);
  }

  /**
   * The former « Accepter cet échéancier »: gone since the signature by a one-time code (question 449). A screen of before
   * is told so, and accepts nothing.
   */
  @Post('cases/:id/plan/acceptance')
  @Debtor()
  @Commits()
  @HttpCode(410)
  @ApiGoneResponse({ description: 'Remplacé par « Signer l’échéancier » (`POST …/plan/signature`).' })
  accept(@Body({ schema: bodies['POST /debtor/cases/:id/plan/acceptance'] }) _body: In<'POST /debtor/cases/:id/plan/acceptance'>) {
    throw new ApiError(410, 'GONE');
  }

  /** « Recevoir un code de signature »: by SMS or by e-mail, to a contact of the case, masked in the answer. */
  @Post('cases/:id/plan/signature-code')
  @Debtor()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: planSignatureCodeSent })
  askCode(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /debtor/cases/:id/plan/signature-code'] }) { channel }: In<'POST /debtor/cases/:id/plan/signature-code'>,
  ) {
    return this.views.askCode(id, channel);
  }

  /** « Signer l'échéancier »: the code received, the name typed, and the plan as read (fingerprint of its PDF, total, installments). */
  @Post('cases/:id/plan/signature')
  @Debtor()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  sign(@Param('id') id: string, @Body({ schema: bodies['POST /debtor/cases/:id/plan/signature'] }) body: In<'POST /debtor/cases/:id/plan/signature'>) {
    return this.views.sign(me(), id, body);
  }

  @Get('cases/:id/plan/signed-file')
  @Debtor()
  @ApiOkResponse({ description: 'Le PDF de l’échéancier signé et de son certificat, sous un nom neutre.' })
  async signedFile(@Param('id') id: string) {
    return pdfFile(await this.views.signedFile(id), 'echeancier-signe.pdf');
  }

  @Get('cases/:id/plan/file')
  @Debtor()
  @ApiOkResponse({ description: 'Le PDF de l’échéancier, sous un nom neutre.' })
  async planFile(@Param('id') id: string) {
    return pdfFile(await this.views.planFile(id), 'echeancier.pdf');
  }

  @Get('cases/:id/receipts/:receipt/file')
  @Debtor()
  @ApiOkResponse({ description: 'Le PDF de la quittance, sous un nom neutre.' })
  async receiptFile(@Param('id') id: string, @Param('receipt') receipt: string) {
    return pdfFile(await this.views.receiptFile(id, receipt), 'quittance.pdf');
  }

  @Get('cases/:id/invoices/:invoice/file')
  @Debtor()
  @ApiOkResponse({ description: 'La copie de la facture, sous un nom neutre : son numéro seul (question 271).' })
  async invoiceFile(@Param('id') id: string, @Param('invoice') invoice: string) {
    const { bytes, type, name } = await this.views.invoiceFile(id, invoice);
    return new StreamableFile(bytes, { type, disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  /** The body is the file alone, without its name. */
  @Post('attachments')
  @Debtor()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: uploadedFile })
  attach(@Body({ schema: bodies['POST /debtor/attachments'] }) bytes: Uint8Array) {
    return this.messages.upload(bytes, uploadedType());
  }
}

const pdfFile = (bytes: Buffer, name: string) =>
  new StreamableFile(bytes, { type: 'application/pdf', disposition: `attachment; filename="${name}"`, length: bytes.byteLength });

/** The answers of the team in the space of the debtor. */
@ApiTags('cases')
@Controller('staff/cases/:id/portal-messages')
export class StaffPortalController {
  constructor(@Inject(PortalMessages) private readonly messages: PortalMessages) {}

  @Post()
  @ActsOnCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  answer(@Param('id') id: string, @Body({ schema: REQUEST_BODIES.staff['POST /cases/:id/portal-messages'] }) { text }: { text: string }) {
    return this.messages.answer(id, text);
  }
}
