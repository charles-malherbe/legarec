import {
  notePlan,
  notesImported,
  accessCodeResponse,
  caseCheckResult,
  caseChoices,
  caseDetail,
  caseExchangeList,
  caseExchangesExportQuery,
  caseExchangesQuery,
  caseList,
  caseOpened,
  caseSearchQuery,
  casesExportQuery,
  reminderPreview,
  REQUEST_BODIES,
  sendingOutcome,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { ActsAsManager, ActsOnCases, Staff, StaffOrDelegate } from '../../platform/access/access';
import { dayOf } from '../../platform/format';
import { currentActor } from '../../platform/http/context';
import { exportFile } from '../../platform/http/csv';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import { AccessCodes } from '../debtor-access/access-codes';
import { SendingsService } from '../reminders/sendings.service';
import { CaseExchangesService } from './case-exchanges.service';
import { NoteFiles } from './note-files';
import { CasesService, type StaffActor } from './cases.service';
import { ContactsService } from './contacts.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
const me = () => currentActor() as StaffActor;
const REMINDERS: RateLimit = { name: 'case-reminders', max: 120, seconds: 3_600 };
/** E-mails asked from the list by one account in an hour: three full pages. */
const REMINDER_LINES: RateLimit = { name: 'case-reminder-lines', max: 300, seconds: 3_600 };
// Question 410: the delegated Developer acts on the cases he reads for the Director.
const WithCases = ActsOnCases;
/** The list and a case: also the Developer, who reads for the Director with the administrative delegation (question 275). */
const ReadsCases = () => StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER');
/** Whoever opens a case (D1). */
const Opens = () => Staff('DIRECTOR', 'COLLECTION_MANAGER');

@ApiTags('cases')
@Controller('staff/cases')
export class CasesController {
  constructor(
    @Inject(CasesService) private readonly cases: CasesService,
    @Inject(NoteFiles) private readonly noteFiles: NoteFiles,
    @Inject(CaseExchangesService) private readonly exchanges: CaseExchangesService,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(AccessCodes) private readonly codes: AccessCodes,
    @Inject(SendingsService) private readonly sendings: SendingsService,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  @Post('search')
  @ReadsCases()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: caseList })
  search(
    @Body({ schema: bodies['POST /cases/search'] }) { query }: In<'POST /cases/search'>,
    @Query({ schema: caseSearchQuery }) filters: z.infer<typeof caseSearchQuery>,
  ) {
    return this.cases.search(query, filters);
  }

  /** The list as the screen filters it, whole: a CSV. The search stays in the body, never in the URL. */
  @Post('export')
  @WithCases()
  @HttpCode(200)
  @ApiOkResponse({ description: 'Fichier Excel (ou CSV avec format=csv), sous un nom neutre.' })
  async export(
    @Body({ schema: bodies['POST /cases/export'] }) { query }: In<'POST /cases/export'>,
    @Query({ schema: casesExportQuery }) filters: z.infer<typeof casesExportQuery>,
  ) {
    return exportFile(await this.cases.export(query, filters), 'debiteurs', dayOf(new Date()), filters.format);
  }

  /**
   * « Échanges » of Débiteurs (10/12/2026): the letters, e-mails and SMS of the cases read, filtered and by page. The
   * search stays in the body, never in the URL.
   */
  @Post('exchanges')
  @WithCases()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: caseExchangeList })
  exchangeList(
    @Body({ schema: bodies['POST /cases/exchanges'] }) { query }: In<'POST /cases/exchanges'>,
    @Query({ schema: caseExchangesQuery }) filters: z.infer<typeof caseExchangesQuery>,
  ) {
    return this.exchanges.list(query, filters);
  }

  /** The same list, whole: a CSV. */
  @Post('exchanges/export')
  @WithCases()
  @HttpCode(200)
  @ApiOkResponse({ description: 'Fichier Excel (ou CSV avec format=csv), sous un nom neutre.' })
  async exportExchanges(
    @Body({ schema: bodies['POST /cases/exchanges/export'] }) { query }: In<'POST /cases/exchanges/export'>,
    @Query({ schema: caseExchangesExportQuery }) filters: z.infer<typeof caseExchangesExportQuery>,
  ) {
    // The letters of « Suivi des courriers » (13/12/2026) are named as such.
    const letters = filters.channel === 'POSTAL' || filters.channel === 'LETTER' || filters.channel === 'REGISTERED_LETTER';
    return exportFile(await this.exchanges.export(query, filters), letters ? 'courriers' : 'echanges', dayOf(new Date()), filters.format);
  }

  @Get('choices')
  @Opens()
  @ApiOkResponse({ standardSchema: caseChoices })
  choices() {
    return this.cases.choices(me());
  }

  /** In a body: the number of a sole trader names a person. */
  @Post('check')
  @Opens()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: caseCheckResult })
  check(@Body({ schema: bodies['POST /cases/check'] }) { creditorId, number }: In<'POST /cases/check'>) {
    return this.cases.check(creditorId, number);
  }

  @Post('assign')
  @StaffOrDelegate('ADMINISTRATIVE', 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  assign(@Body({ schema: bodies['POST /cases/assign'] }) { ids, officerId }: In<'POST /cases/assign'>) {
    return this.cases.assign(ids, officerId);
  }

  /** The notes of a file (30/12/2026): a reading, the numbers and the words in the body; nothing is written. */
  @Post('notes/preview')
  @Staff('DIRECTOR')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: notePlan })
  previewNotes(@Body({ schema: bodies['POST /cases/notes/preview'] }) { lines }: In<'POST /cases/notes/preview'>) {
    return this.noteFiles.preview(lines);
  }

  @Post('notes/import')
  @Staff('DIRECTOR')
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: notesImported })
  importNotes(@Body({ schema: bodies['POST /cases/notes/import'] }) { lines, expected }: In<'POST /cases/notes/import'>) {
    return this.noteFiles.write(lines, expected);
  }

  /** Before the confirmation of a grouped reminder: what each case would receive now, or why nothing (question 220). */
  @Post('reminders/preview')
  @WithCases()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: reminderPreview })
  async previewReminders(@Body({ schema: bodies['POST /cases/reminders/preview'] }) { ids }: In<'POST /cases/reminders/preview'>) {
    await this.limits.take(REMINDERS, me().userId);
    return this.sendings.preview(ids);
  }

  /**
   * The e-mail reminder confirmed for each case chosen in the list (question 220). All the cases are read and acted on by
   * the caller, or nothing is done; then each one follows the rules of a single reminder: what they refuse is left out,
   * with its reason (`sendingOutcome`). Another template than the one confirmed never leaves.
   */
  @Post('reminders')
  @WithCases()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: sendingOutcome })
  async remindMany(@Body({ schema: bodies['POST /cases/reminders'] }) { items }: In<'POST /cases/reminders'>) {
    const author = me().userId;
    await this.limits.take(REMINDERS, author);
    // Each case asked weighs one e-mail of the hour of this account, whatever becomes of it.
    await this.limits.take(REMINDER_LINES, author, new Set(items.map((item) => item.id)).size);
    return this.sendings.remindMany(items);
  }

  @Post()
  @Opens()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: caseOpened })
  open(@Body({ schema: bodies['POST /cases'] }) body: In<'POST /cases'>) {
    return this.cases.open(me(), body);
  }

  @Get(':id')
  @ReadsCases()
  @ApiOkResponse({ standardSchema: caseDetail })
  detail(@Param('id') id: string) {
    return this.cases.detail(me(), id);
  }

  @Post(':id/invoices')
  @Opens()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  addInvoices(@Param('id') id: string, @Body({ schema: bodies['POST /cases/:id/invoices'] }) body: In<'POST /cases/:id/invoices'>) {
    return this.cases.addToCase(me(), id, body);
  }

  /**
   * The status of an invoice (17/12/2026): whoever acts on the case, as for a note; reversible (« Annuler » sends the one
   * before), so nothing to confirm. The Director reads the cases of others without changing them.
   */
  @Put(':id/invoices/:invoiceId/state')
  @WithCases()
  @HttpCode(204)
  @ApiNoContentResponse()
  changeInvoiceState(
    @Param('id') id: string,
    @Param('invoiceId') invoiceId: string,
    @Body({ schema: bodies['PUT /cases/:id/invoices/:invoiceId/state'] }) { state }: In<'PUT /cases/:id/invoices/:invoiceId/state'>,
  ) {
    return this.cases.changeInvoiceState(id, invoiceId, state);
  }

  @Get(':id/access-code')
  @WithCases()
  @ApiOkResponse({ standardSchema: accessCodeResponse })
  accessCode(@Param('id') id: string) {
    return this.codes.show(id);
  }

  @Post(':id/access-code/regenerate')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  renewAccessCode(
    @Param('id') id: string,
    @Body({ schema: bodies['POST /cases/:id/access-code/regenerate'] }) { version }: In<'POST /cases/:id/access-code/regenerate'>,
  ) {
    return this.codes.renew(id, version);
  }

  @Post(':id/notes')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  addNote(@Param('id') id: string, @Body({ schema: bodies['POST /cases/:id/notes'] }) { text, visibleToCreditor, draft }: In<'POST /cases/:id/notes'>) {
    return this.cases.addNote(id, text, visibleToCreditor, draft);
  }

  /**
   * A reminder to the debtor, from a case one acts on. Refused with its reason (409, `sendingRefusal`) when the rules of the
   * firm forbid it: caps of the debtor, hours, first letter, individual, closed case, values of the firm between brackets.
   */
  @Post(':id/reminders')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async remind(@Param('id') id: string, @Body({ schema: bodies['POST /cases/:id/reminders'] }) body: In<'POST /cases/:id/reminders'>) {
    // Far above what a day of work asks: a script gone wrong stops here, before the caps of each debtor.
    await this.limits.take(REMINDERS, me().userId);
    return this.sendings.remind(id, body);
  }

  /**
   * The Director and the manager in their own right (question 138), and the delegated Developer for the Director (question
   * 410): the debtor of all its cases, for all the creditors.
   */
  @Put(':id/debtor')
  @ActsAsManager()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  correctDebtor(@Param('id') id: string, @Body({ schema: bodies['PUT /cases/:id/debtor'] }) body: In<'PUT /cases/:id/debtor'>) {
    return this.cases.correctDebtor(id, body);
  }

  /**
   * The SIRET, the address and the person to speak to of this case (06/12/2026): the Director and the manager, and the
   * delegated Developer for the Director (question 410), from a case they act on.
   */
  @Put(':id/debtor-details')
  @ActsAsManager()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  changeDebtorDetails(@Param('id') id: string, @Body({ schema: bodies['PUT /cases/:id/debtor-details'] }) body: In<'PUT /cases/:id/debtor-details'>) {
    return this.cases.changeDebtorDetails(id, body);
  }

  /**
   * « Confirmer l'adresse » (lot 7, 07/12/2026): after a letter came back, the manager or the Director, on a case they act
   * on (question 341, as « Modifier le débiteur »), and the delegated Developer for the Director (question 410), says its
   * address is right; letters may leave again. The letter shown is named: 409 once another one is to check, or none.
   */
  @Post(':id/address/confirm')
  @ActsAsManager()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  confirmAddress(@Param('id') id: string, @Body({ schema: bodies['POST /cases/:id/address/confirm'] }) body: In<'POST /cases/:id/address/confirm'>) {
    return this.cases.confirmAddress(id, body);
  }

  @Post(':id/coordinates')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  addContact(@Param('id') id: string, @Body({ schema: bodies['POST /cases/:id/coordinates'] }) body: In<'POST /cases/:id/coordinates'>) {
    return this.contacts.add(me(), id, body);
  }

  @Put(':id/coordinates/:coordinateId')
  @WithCases()
  @HttpCode(204)
  @ApiNoContentResponse()
  changeContact(
    @Param('id') id: string,
    @Param('coordinateId') contactId: string,
    @Body({ schema: bodies['PUT /cases/:id/coordinates/:coordinateId'] }) body: In<'PUT /cases/:id/coordinates/:coordinateId'>,
  ) {
    return this.contacts.change(id, contactId, body);
  }
}
