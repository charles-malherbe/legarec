import {
  REQUEST_BODIES,
  templateCreated,
  templateDetail,
  templateDraft,
  templatePreviewAsked,
  templateRender,
  templateRenderQuery,
  templatesData,
} from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { AnyStaff, Staff, StaffOrOfficeDelegate } from '../../platform/access/access';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits, type RateLimit } from '../../platform/limits/rate-limits';
import type { StaffActor } from '../cases/cases.service';
import { TemplatesService } from './templates.service';

const bodies = REQUEST_BODIES.staff;
type In<K extends keyof typeof bodies> = z.infer<(typeof bodies)[K]>;
/** Import, restore, submit: the Director and the manager (PostgreSQL checks it again). */
const Edits = () => Staff('DIRECTOR', 'COLLECTION_MANAGER');
/** Hide, show again, remove one of the firm: whoever validates templates (05/12/2026), the Director or the administrative delegate. */
const Validates = () => StaffOrOfficeDelegate(['ADMINISTRATIVE'], 'DIRECTOR');
/** Tests sent to oneself, per account. */
const TESTS: RateLimit = { name: 'template-tests', max: 20, seconds: 3_600 };
/** Chromium writes each one: a colleague asks a few, never hundreds. */
const PREVIEWS: RateLimit = { name: 'template-previews', max: 60, seconds: 3_600 };
/** The editor checks as one writes, a pause after each change: a long afternoon of writing, never a flood. */
export const DRAFTS: RateLimit = { name: 'template-drafts', max: 1_200, seconds: 3_600 };

@ApiTags('templates')
@Controller('staff/templates')
export class TemplatesController {
  constructor(
    @Inject(TemplatesService) private readonly templates: TemplatesService,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  @Get()
  @AnyStaff()
  @ApiOkResponse({ standardSchema: templatesData })
  list() {
    return this.templates.list();
  }

  /** The PDF of a preview asked by oneself, under a neutral name; 409 while the worker writes it. */
  @Get('previews/:id/file')
  @AnyStaff()
  @ApiOkResponse({ description: 'L’aperçu en PDF, sous un nom neutre.' })
  async previewFile(@Param('id') id: string) {
    const bytes = await this.templates.previewFile(id);
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: 'attachment; filename="apercu.pdf"', length: bytes.byteLength });
  }

  /**
   * The preview of a template as it leaves (13/12/2026): rendered here with Handlebars, with an example of the preview, for the
   * frame without any right of the espace. Read by whoever reads the template.
   */
  @Get(':id/render')
  @AnyStaff()
  @ApiOkResponse({ standardSchema: templateRender })
  render(@Param('id') id: string, @Query({ schema: templateRenderQuery }) query: z.infer<typeof templateRenderQuery>) {
    return this.templates.render(id, query);
  }

  @Get(':id')
  @AnyStaff()
  @ApiOkResponse({ standardSchema: templateDetail })
  detail(@Param('id') id: string) {
    return this.templates.detail(currentActor() as StaffActor, id);
  }

  /** A template added by the firm: a starter text in brackets until a file is imported and published. */
  @Post()
  @Edits()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: templateCreated })
  create(@Body({ schema: bodies['POST /templates'] }) { name, kind }: In<'POST /templates'>) {
    return this.templates.create(name, kind);
  }

  /** Removed logically (13/12/2026): the firm's own templates alone, versions and documents kept; one of the catalogue, 409. */
  @Delete(':id')
  @Validates()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  remove(@Param('id') id: string) {
    return this.templates.remove(id);
  }

  /** Offered neither to send nor to generate (05/12/2026); kept with its versions. */
  @Post(':id/hide')
  @Validates()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  hide(@Param('id') id: string) {
    return this.templates.hide(id, true);
  }

  @Post(':id/show')
  @Validates()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  show(@Param('id') id: string) {
    return this.templates.hide(id, false);
  }

  @Post(':id/import')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  import(@Param('id') id: string, @Body({ schema: bodies['POST /templates/:id/import'] }) body: In<'POST /templates/:id/import'>) {
    return this.templates.import(id, body);
  }

  @Delete(':id/import')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  cancel(@Param('id') id: string) {
    return this.templates.cancel(id, false);
  }

  @Post(':id/import/undo')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  undo(@Param('id') id: string) {
    return this.templates.cancel(id, true);
  }

  @Post(':id/restore')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  restore(@Param('id') id: string, @Body({ schema: bodies['POST /templates/:id/restore'] }) { version }: In<'POST /templates/:id/restore'>) {
    return this.templates.restore(id, version);
  }

  @Post(':id/submit')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  submit(@Param('id') id: string, @Body({ schema: bodies['POST /templates/:id/submit'] }) { acknowledged }: In<'POST /templates/:id/submit'>) {
    return this.templates.submit(id, acknowledged);
  }

  /**
   * The editor of the espace (14/12/2026, zone by zone since 15/12/2026): the zones being written, checked as an import and
   * rendered once accepted, nothing kept. By whoever imports templates, as what it prepares is an import.
   */
  @Post(':id/draft')
  @Edits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: templateDraft })
  async draft(@Param('id') id: string, @Body({ schema: bodies['POST /templates/:id/draft'] }) { zones, sample, highlight }: In<'POST /templates/:id/draft'>) {
    await this.limits.take(DRAFTS, (currentActor() as StaffActor).userId);
    return this.templates.draft(id, zones, sample, highlight);
  }

  /** « Télécharger l’aperçu (PDF) »: written by the worker with an example of the preview, never a real case. */
  @Post(':id/preview')
  @AnyStaff()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: templatePreviewAsked })
  async preview(@Param('id') id: string, @Body({ schema: bodies['POST /templates/:id/preview'] }) { sample }: In<'POST /templates/:id/preview'>) {
    await this.limits.take(PREVIEWS, (currentActor() as StaffActor).userId);
    return this.templates.preview(id, sample);
  }

  /** « M’envoyer un test »: to one's own address, by whoever imports templates (question 210). */
  @Post(':id/test')
  @Edits()
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  async test(@Param('id') id: string) {
    await this.limits.take(TESTS, (currentActor() as StaffActor).userId);
    await this.templates.test(id);
  }

  /** The Director, or on their behalf the manager or the Developer. */
  @Post(':id/review')
  @StaffOrOfficeDelegate(['ADMINISTRATIVE'], 'DIRECTOR')
  @Commits()
  @HttpCode(204)
  @ApiNoContentResponse()
  review(@Param('id') id: string, @Body({ schema: bodies['POST /templates/:id/review'] }) { approved, reason }: In<'POST /templates/:id/review'>) {
    return this.templates.review(id, approved, reason);
  }
}
