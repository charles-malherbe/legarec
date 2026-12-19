import { enrichmentJobs, enrichmentStarted, REQUEST_BODIES, type EnrichmentJobs, type EnrichmentStarted } from '@legarec/contracts';
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, StreamableFile } from '@nestjs/common';
import { ApiConflictResponse, ApiNoContentResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Staff } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { currentActor } from '../../platform/http/context';
import { Commits } from '../../platform/http/transaction.interceptor';
import { RateLimits } from '../../platform/limits/rate-limits';
import type { StaffActor } from '../cases/cases.service';
import { EnrichmentClient } from './client';

/**
 * « Enrichissement » (19/12/2026): a CSV file handed to the enrichment service, and its result given back. Nothing of it is
 * written here, no case is read nor changed. The service is on this machine and answers within seconds: the only thing waited
 * for inside the transaction of a request, which holds no lock but its own key.
 */
@ApiTags('enrichment')
@Controller('staff/enrichment/jobs')
@Staff('DIRECTOR', 'COLLECTION_MANAGER')
export class EnrichmentController {
  constructor(
    @Inject(EnrichmentClient) private readonly client: EnrichmentClient,
    @Inject(Audit) private readonly audit: Audit,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {}

  /** The files of the person who asks, for thirty days. */
  @Get()
  @ApiOkResponse({ standardSchema: enrichmentJobs })
  async list(): Promise<EnrichmentJobs> {
    if (!(await this.client.connected())) return { connected: false, jobs: [] };
    return { connected: true, jobs: await this.client.list(owner()) };
  }

  /** « Compléter le fichier »: only the empty cells are ever proposed a value, nothing of the file is replaced. */
  @Post()
  @Commits()
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: enrichmentStarted })
  @ApiConflictResponse({ description: 'ENRICHMENT_OFF (409); CSV_UNREADABLE, CSV_COLUMNS, CSV_TOO_LONG (422); ENRICHMENT_UNAVAILABLE (503)' })
  async send(@Body({ schema: REQUEST_BODIES.staff['POST /enrichment/jobs'] }) bytes: Uint8Array): Promise<EnrichmentStarted> {
    await this.limits.take({ name: 'enrichment-files', max: 30, seconds: 3600 }, owner());
    const job = await this.client.send(owner(), bytes);
    await this.audit.log({ action: 'ENRICHMENT_SENT', params: { count: job.total } });
    return job;
  }

  /** The file sent, with what was found beside. */
  @Get(':id/file')
  async file(@Param('id') id: string): Promise<StreamableFile> {
    const bytes = await this.client.file(owner(), id);
    await this.audit.log({ action: 'ENRICHMENT_DOWNLOADED' });
    return new StreamableFile(bytes, { type: 'text/csv; charset=utf-8', disposition: 'attachment; filename="enrichissement.csv"', length: bytes.byteLength });
  }

  /** « Supprimer »: the file and its result leave the service at once. */
  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  async remove(@Param('id') id: string): Promise<void> {
    await this.client.remove(owner(), id);
  }
}

const owner = () => (currentActor() as StaffActor).userId;
