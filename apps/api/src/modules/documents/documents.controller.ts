import {
  documentCases,
  documentHistory,
  documentTrash,
  documentImportQuery,
  documentList,
  documentSearchQuery,
  importedDocument,
  REQUEST_BODIES,
} from '@legarec/contracts';
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ActsOnCases, Staff } from '../../platform/access/access';
import { currentActor, uploadedType } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import type { StaffActor } from '../cases/cases.service';
import { DocumentsService } from './documents.service';
import type { z } from 'zod';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
// Question 410: the delegated Developer acts on the cases he reads for the Director.
const WithCases = ActsOnCases;
/** Documents posted, per account: as many as the reminders of a case card. */
const SENT: RateLimit = { name: 'document-sendings', max: 120, seconds: 3_600 };

@ApiTags('documents')
@Controller('staff/documents')
export class DocumentsController {
  constructor(
    @Inject(DocumentsService) private readonly documents: DocumentsService,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  /** One page of « Tous les documents » (06/12/2026): the filters in the URL, the search in the body, never in the URL. */
  @Post('search')
  @WithCases()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: documentList })
  search(
    @Body({ schema: bodies['POST /documents/search'] }) { query }: In<'POST /documents/search'>,
    @Query({ schema: documentSearchQuery }) filters: z.infer<typeof documentSearchQuery>,
  ) {
    return this.documents.search(query, filters);
  }

  /**
   * The body is the file, without its name (it never leaves the browser). From « Documents » of a case (13/12/2026), the case
   * in the URL: the file goes to that one alone.
   */
  @Post('import')
  @WithCases()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: importedDocument })
  import(
    @Body({ schema: bodies['POST /documents/import'] }) bytes: Uint8Array,
    @Query({ schema: documentImportQuery }) { caseId }: z.infer<typeof documentImportQuery>,
  ) {
    return this.documents.import(bytes, uploadedType(), caseId);
  }

  /** « Rattacher à un dossier » (06/12/2026): the open cases one acts on that the words find; the words in the body. */
  @Post(':id/cases')
  @WithCases()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: documentCases })
  cases(@Param('id') id: string, @Body({ schema: bodies['POST /documents/:id/cases'] }) { query }: In<'POST /documents/:id/cases'>) {
    return this.documents.cases(id, query);
  }

  /** A document to file joins the case chosen; 409 if the document or the case changed since the confirmation. */
  @Post(':id/attach')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async attach(@Param('id') id: string, @Body({ schema: bodies['POST /documents/:id/attach'] }) { caseId }: In<'POST /documents/:id/attach'>) {
    await this.documents.attach(id, caseId);
  }

  @Post(':id/share')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  share(@Param('id') id: string) {
    return this.documents.share(id);
  }

  /** « Corbeille » (17/12/2026): what this person may restore, with the day each document is erased. */
  @Get('trash')
  @WithCases()
  @ApiOkResponse({ standardSchema: documentTrash })
  trashed() {
    return this.documents.trashed();
  }

  /** « Mettre à la corbeille »: 409 with the reason when the document stays (a proof, communicated, being scanned). */
  @Post(':id/trash')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  trash(@Param('id') id: string) {
    return this.documents.trash(id);
  }

  /** « Restaurer », or « Annuler » of the toast: back where it was. */
  @Post(':id/restore')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  restore(@Param('id') id: string) {
    return this.documents.restore(id);
  }

  /** Posted to the debtor as a plain letter (question 210); refused with the reason (409) when a rule forbids it. */
  @Post(':id/send')
  @WithCases()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async send(@Param('id') id: string) {
    await this.limits.take(SENT, (currentActor() as StaffActor).userId);
    await this.documents.send(id);
  }

  /** What the role may read of the life of a document, oldest first. */
  @Get(':id/history')
  @WithCases()
  @ApiOkResponse({ standardSchema: documentHistory })
  history(@Param('id') id: string) {
    return this.documents.history(id);
  }

  @Get(':id/file')
  @WithCases()
  @ApiOkResponse({ description: 'Le fichier, sous un nom neutre.' })
  async file(@Param('id') id: string) {
    const { bytes, type, name } = await this.documents.file(id);
    return new StreamableFile(bytes, { type, disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  /** A proof of sending (11/12/2026): each reading noted in the audit. */
  @Get(':id/proof')
  @WithCases()
  @ApiOkResponse({ description: 'La preuve d’envoi, sous un nom neutre.' })
  async proof(@Param('id') id: string) {
    const { bytes, type, name } = await this.documents.proof(id);
    return new StreamableFile(bytes, { type, disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }

  /** The original of a letter that carried the access code (question 118): the Director alone, noted in the audit. */
  @Get(':id/original')
  @Staff('DIRECTOR')
  @ApiOkResponse({ description: 'L’original envoyé, avec le code d’accès, sous un nom neutre.' })
  async original(@Param('id') id: string) {
    const { bytes, type, name } = await this.documents.original(id);
    return new StreamableFile(bytes, { type, disposition: `attachment; filename="${name}"`, length: bytes.byteLength });
  }
}
