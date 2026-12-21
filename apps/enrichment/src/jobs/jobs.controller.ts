import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { webhookOriginOf } from '../auth/api-keys';
import { keyOf, type KeyedRequest } from '../auth/guard';
import { Digests } from '../crypto/digest';
import { chooseColumns, COLUMN_FIELDS, leadsSomewhere, recordOf } from '../csv/columns';
import { CsvError, decodeCsv, readCsv } from '../csv/read';
import { writeCsv } from '../csv/write';
import { recheck } from '../enrich/recheck';
import { ApiError, invalid, notFound } from '../http/errors';
import { isUsable, recordShape } from '../model/fields';
import { OptOutList } from '../optout/optout';
import { JobRunner } from './runner';
import { JobStore, type Job, type JobItem, type NewJob } from './store';

export const JOB_LIMITS = Symbol('JOB_LIMITS');
export interface JobLimits {
  /** Records of one job. */
  records: number;
  /** Records not finished, all jobs together. */
  waiting: number;
}

export const batchBody = z.strictObject({
  records: z.array(z.strictObject({ reference: z.string().max(200).optional(), ...recordShape.shape })).min(1),
  options: z.strictObject({ overwrite: z.boolean().default(false) }).default({ overwrite: false }),
  /** Where to tell that the job is finished: on the origin allowed for the key. */
  webhook: z.url().max(2000).optional(),
});
const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');
export const csvQuery = z.strictObject({
  overwrite: flag,
  webhook: z.url().max(2000).optional(),
  /** `company:Client,email:Courriel 2`, for the columns that are not recognised. */
  columns: z
    .string()
    .max(2000)
    .default('')
    .transform((text, context) => {
      const pairs = text
        .split(',')
        .filter(Boolean)
        .map((pair) => [pair.slice(0, pair.indexOf(':')).trim(), pair.slice(pair.indexOf(':') + 1).trim()] as const);
      if (pairs.every(([field, name]) => (COLUMN_FIELDS as readonly string[]).includes(field) && name)) return Object.fromEntries(pairs);
      context.addIssue({ code: 'custom', message: 'Not a list of columns.' });
      return z.NEVER;
    }),
});
export const pageQuery = z.strictObject({ offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(0).max(500).default(100) });
export const formatQuery = z.strictObject({ format: z.enum(['excel', 'plain']).default('excel') });

@Controller('v1')
export class JobsController {
  constructor(
    @Inject(JobStore) private readonly store: JobStore,
    @Inject(JobRunner) private readonly runner: JobRunner,
    @Inject(OptOutList) private readonly optOut: OptOutList,
    @Inject(Digests) private readonly digests: Digests,
    @Inject(JOB_LIMITS) private readonly limits: JobLimits,
  ) {}

  /** Many records, worked through in the background. */
  @Post('enrich/batch')
  @HttpCode(202)
  batch(@Body({ schema: batchBody }) body: z.infer<typeof batchBody>, @Req() request: KeyedRequest) {
    const items = body.records.map(({ reference, ...record }) => ({ reference, record: isUsable(record) ? record : null }));
    return this.create(request, { overwrite: body.options.overwrite, webhook: body.webhook ?? null, items });
  }

  /** The body is the file itself. Its name is never asked: it could name somebody. */
  @Post('jobs/csv')
  @HttpCode(202)
  csv(@Body() body: unknown, @Query({ schema: csvQuery }) query: z.infer<typeof csvQuery>, @Req() request: KeyedRequest) {
    if (!Buffer.isBuffer(body)) throw new ApiError(415, 'UNSUPPORTED_TYPE');
    let table;
    try {
      table = readCsv(decodeCsv(body), this.limits.records);
    } catch (error) {
      if (error instanceof CsvError) throw new ApiError(422, 'CSV_UNREADABLE', { problem: error.problem, line: error.line });
      throw error;
    }
    const mapping = chooseColumns(table.header, query.columns);
    if (!mapping || !leadsSomewhere(mapping)) throw new ApiError(422, 'CSV_COLUMNS', { expected: COLUMN_FIELDS });
    if (!table.rows.length) throw new ApiError(422, 'CSV_UNREADABLE', { problem: 'empty', line: null });
    const items = table.rows.map((row) => {
      const record = recordOf(row, mapping);
      return { row, record: record && isUsable(record) ? record : null };
    });
    const job = this.create(request, {
      overwrite: query.overwrite,
      webhook: query.webhook ?? null,
      items,
      csv: { header: table.header, delimiter: table.delimiter, mapping },
    });
    return { ...job, columns: Object.fromEntries(Object.entries(mapping).map(([field, index]) => [field, table.header[index]])) };
  }

  private create(request: KeyedRequest, input: Omit<NewJob, 'keyId' | 'owner'>) {
    const key = keyOf(request);
    if (input.items.length > this.limits.records) throw new ApiError(413, 'TOO_LARGE', { max: this.limits.records });
    if (input.webhook && (!key.webhookOrigin || webhookOriginOf(input.webhook) !== key.webhookOrigin)) throw invalid({ fields: ['webhook'] });
    if (this.store.waiting() + input.items.length > this.limits.waiting) throw new ApiError(429, 'QUEUE_FULL', { retryAfter: 300 });
    const job = this.store.create({ ...input, keyId: key.id, owner: this.ownerOf(request) });
    this.runner.wake();
    return view(job);
  }

  /** `Enrichment-Owner`: the mark of the person a client works for, which it vouches for. The service keeps its digest. */
  private ownerOf(request: KeyedRequest): string | null {
    const mark = request.headers['enrichment-owner'];
    if (mark === undefined) return null;
    if (typeof mark !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/u.test(mark)) throw invalid({ fields: ['Enrichment-Owner'] });
    return this.digests.of('job-owner', mark);
  }

  /** A job is seen by the key that made it, with the mark it was made for, and by no other: for the others it does not exist. */
  private own(id: string, request: KeyedRequest): Job {
    const job = /^[0-9a-f-]{36}$/u.test(id) ? this.store.get(id) : null;
    if (!job || job.keyId !== keyOf(request).id || job.owner !== this.ownerOf(request)) throw notFound();
    return job;
  }

  /** The latest jobs of the key, for that mark: fifty at most, without their results. */
  @Get('jobs')
  list(@Req() request: KeyedRequest) {
    return { jobs: this.store.of(keyOf(request).id, this.ownerOf(request)).map(view) };
  }

  /** The progress, and the results already there, a page at a time. */
  @Get('jobs/:id')
  read(@Param('id') id: string, @Query({ schema: pageQuery }) { offset, limit }: z.infer<typeof pageQuery>, @Req() request: KeyedRequest) {
    const job = this.own(id, request);
    const results = this.store.items(id, offset, limit).map((item) => ({ index: item.position, reference: item.input.reference, ...this.answer(item) }));
    return { ...view(job), offset, limit, results };
  }
  private answer({ input, result, done }: JobItem) {
    if (!input.record) return { state: 'UNUSABLE' };
    return { state: done ? 'DONE' : 'PENDING', ...(result ? recheck(result, input.record, this.optOut) : {}) };
  }

  /** The file sent, with what was found beside; `?format=plain` for a program. */
  @Get('jobs/:id/csv')
  file(
    @Param('id') id: string,
    @Query({ schema: formatQuery }) { format }: z.infer<typeof formatQuery>,
    @Req() request: KeyedRequest,
    @Res() response: Response,
  ): void {
    const job = this.own(id, request);
    const shape = this.store.shapeOf(id);
    if (!shape) throw notFound();
    if (!job.finishedAt) throw new ApiError(409, 'JOB_NOT_FINISHED', { done: job.done, total: job.total });
    const items = this.store.items(id);
    const outcomes = items.map(({ input, result }) => (input.record ? (result ? recheck(result, input.record, this.optOut) : 'PENDING') : 'UNUSABLE'));
    const text = writeCsv({ header: shape.header, delimiter: shape.delimiter, rows: items.map((item) => item.input.row ?? []) }, outcomes, format);
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="enrichissement-${id}.csv"`);
    response.send(text);
  }

  /** Erases the job and its results at once, without waiting for the purge. */
  @Delete('jobs/:id')
  @HttpCode(204)
  remove(@Param('id') id: string, @Req() request: KeyedRequest): void {
    this.store.remove(this.own(id, request).id);
  }
}

function view({ id, kind, total, done, createdAt, finishedAt, expiresAt }: Job) {
  return { id, kind, status: finishedAt ? 'FINISHED' : 'RUNNING', total, done, createdAt, finishedAt, expiresAt };
}
