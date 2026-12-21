import { randomUUID } from 'node:crypto';
import type { Vault } from '../crypto/vault';
import type { Mapping } from '../csv/columns';
import type { Enrichment } from '../enrich/enricher';
import type { RecordInput } from '../model/fields';
import { transaction, type Database } from '../storage/database';

export interface JobItemInput {
  /** The caller's own mark, to find the record again. */
  reference?: string | undefined;
  /** Null: nothing in it leads anywhere, it is answered as it is. */
  record: RecordInput | null;
  /** The line of a CSV file, as it was. */
  row?: string[] | undefined;
}
export interface CsvShape {
  header: string[];
  delimiter: string;
  mapping: Mapping;
}
export interface NewJob {
  keyId: string;
  /** For whom, when the client works for several people: its own opaque mark, of which a digest is kept. */
  owner: string | null;
  overwrite: boolean;
  webhook: string | null;
  items: readonly JobItemInput[];
  csv?: CsvShape;
}
export interface Job {
  id: string;
  keyId: string;
  owner: string | null;
  kind: 'batch' | 'csv';
  overwrite: boolean;
  total: number;
  done: number;
  createdAt: string;
  finishedAt: string | null;
  expiresAt: string;
}
export interface JobItem {
  position: number;
  input: JobItemInput;
  result: Enrichment | null;
  done: boolean;
}
export interface Task {
  jobId: string;
  position: number;
  input: JobItemInput;
  previous: Enrichment | null;
  overwrite: boolean;
  attempts: number;
}
export interface Notice {
  jobId: string;
  keyId: string;
  url: string;
  attempts: number;
  total: number;
  finishedAt: string;
}

interface JobRow {
  id: string;
  key_id: string;
  owner: string | null;
  kind: 'batch' | 'csv';
  overwrite: number;
  total: number;
  done: number;
  created_at: string;
  finished_at: string | null;
}
interface ItemRow {
  job_id: string;
  position: number;
  input: Uint8Array;
  output: Uint8Array | null;
  state: 'WAITING' | 'RUNNING' | 'DONE';
  attempts: number;
}
const DAY = 86_400_000;
const JOB = `SELECT *, (SELECT COUNT(*) FROM job_items WHERE job_id = jobs.id AND state = 'DONE') AS done FROM jobs`;
/** Two retries at most are asked by the runner: beyond, the service fell while it worked on this record. */
const FALLS_MAX = 4;
const NOTHING: Enrichment = { complete: false, fields: {} };

/** The jobs, in the file of the service: a restart loses nothing. The records and the results are encrypted (`Vault`). */
export class JobStore {
  constructor(
    private readonly db: Database,
    private readonly vault: Vault,
    private readonly days: number,
    private readonly now: () => Date = () => new Date(),
    /** Told when a job can no longer be read (another key, a damaged line) and was erased. */
    private readonly onUnreadable: () => void = () => undefined,
  ) {}

  private later(ms: number): string {
    return new Date(this.now().getTime() + ms).toISOString();
  }

  create({ keyId, owner, overwrite, webhook, items, csv }: NewJob): Job {
    const id = randomUUID();
    const at = this.later(0);
    transaction(this.db, () => {
      this.db
        .prepare(`INSERT INTO jobs (id, key_id, owner, kind, overwrite, total, shape, webhook, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          id,
          keyId,
          owner,
          csv ? 'csv' : 'batch',
          overwrite ? 1 : 0,
          items.length,
          csv ? this.vault.close(`${id}:shape`, csv) : null,
          webhook ? this.vault.close(`${id}:webhook`, webhook) : null,
          at,
        );
      const insert = this.db.prepare('INSERT INTO job_items (job_id, position, input, state, next_at) VALUES (?, ?, ?, ?, ?)');
      for (const [position, item] of items.entries())
        insert.run(id, position, this.vault.close(`${id}:${position}:in`, item), item.record ? 'WAITING' : 'DONE', at);
      this.finishIfDone(id);
    });
    return this.get(id)!;
  }

  get(id: string): Job | null {
    const row = this.db.prepare(`${JOB} WHERE id = ?`).get(id) as JobRow | undefined;
    return row ? this.jobOf(row) : null;
  }

  /** The latest first, fifty at most. */
  of(keyId: string, owner: string | null): Job[] {
    const rows = this.db.prepare(`${JOB} WHERE key_id = ? AND owner IS ? ORDER BY created_at DESC, id LIMIT 50`).all(keyId, owner);
    return (rows as unknown as JobRow[]).map((row) => this.jobOf(row));
  }

  private jobOf(row: JobRow): Job {
    return {
      id: row.id,
      keyId: row.key_id,
      owner: row.owner,
      kind: row.kind,
      overwrite: row.overwrite === 1,
      total: row.total,
      done: Number(row.done),
      createdAt: row.created_at,
      finishedAt: row.finished_at,
      expiresAt: new Date(Date.parse(row.created_at) + this.days * DAY).toISOString(),
    };
  }

  shapeOf(id: string): CsvShape | null {
    const row = this.db.prepare('SELECT shape FROM jobs WHERE id = ?').get(id) as { shape: Uint8Array | null } | undefined;
    return row?.shape ? (this.vault.open(`${id}:shape`, row.shape) as CsvShape) : null;
  }

  items(id: string, offset = 0, limit = Number.MAX_SAFE_INTEGER): JobItem[] {
    const rows = this.db.prepare('SELECT * FROM job_items WHERE job_id = ? ORDER BY position LIMIT ? OFFSET ?').all(id, limit, offset) as unknown as ItemRow[];
    return rows.map((row) => ({ position: row.position, input: this.inputOf(row), result: this.resultOf(row), done: row.state === 'DONE' }));
  }
  private inputOf(row: ItemRow): JobItemInput {
    return this.vault.open(`${row.job_id}:${row.position}:in`, row.input) as JobItemInput;
  }
  private resultOf(row: ItemRow): Enrichment | null {
    return row.output ? (this.vault.open(`${row.job_id}:${row.position}:out`, row.output) as Enrichment) : null;
  }

  /** Records not finished, all jobs together. */
  waiting(): number {
    return Number((this.db.prepare(`SELECT COUNT(*) AS count FROM job_items WHERE state <> 'DONE'`).get() as { count: number }).count);
  }

  /** What was running when the service stopped starts again; a record that was there at each fall is closed as it is. */
  recover(): void {
    const suspects = this.db.prepare(`SELECT job_id, position FROM job_items WHERE state = 'RUNNING' AND attempts >= ?`).all(FALLS_MAX) as unknown as ItemRow[];
    for (const { job_id: jobId, position } of suspects) this.save({ jobId, position }, NOTHING, null);
    this.db.prepare(`UPDATE job_items SET state = 'WAITING' WHERE state = 'RUNNING'`).run();
  }

  /** The next record to enrich: from the job served the longest ago, so that a large file does not hold back a small one. */
  take(): Task | null {
    for (;;) {
      const task = this.next();
      if (task !== 'unreadable') return task;
      this.onUnreadable();
    }
  }

  private next(): Task | 'unreadable' | null {
    return transaction(this.db, () => {
      const at = this.later(0);
      const row = this.db
        .prepare(
          `SELECT item.*, job.overwrite FROM job_items item JOIN jobs job ON job.id = item.job_id
           WHERE item.state = 'WAITING' AND item.next_at <= ? ORDER BY job.touched_at, job.rowid, item.next_at, item.position LIMIT 1`,
        )
        .get(at) as (ItemRow & { overwrite: number }) | undefined;
      if (!row) return null;
      let read: Pick<Task, 'input' | 'previous'>;
      try {
        read = { input: this.inputOf(row), previous: this.resultOf(row) };
      } catch {
        // Encrypted under another key, or damaged: nobody will ever read this job, and it must not stop the others.
        this.remove(row.job_id);
        return 'unreadable';
      }
      this.db.prepare(`UPDATE job_items SET state = 'RUNNING', attempts = attempts + 1 WHERE job_id = ? AND position = ?`).run(row.job_id, row.position);
      this.db.prepare('UPDATE jobs SET touched_at = (SELECT MAX(touched_at) + 1 FROM jobs) WHERE id = ?').run(row.job_id);
      return {
        jobId: row.job_id,
        position: row.position,
        ...read,
        overwrite: row.overwrite === 1,
        attempts: row.attempts + 1,
      };
    });
  }

  /** Keeps what was found; `retryIn`: the record is asked again after that time, otherwise it is done. */
  save(task: Pick<Task, 'jobId' | 'position'>, result: Enrichment, retryIn: number | null): void {
    transaction(this.db, () => {
      const { jobId, position } = task;
      this.db
        .prepare('UPDATE job_items SET output = ?, state = ?, next_at = ? WHERE job_id = ? AND position = ?')
        .run(this.vault.close(`${jobId}:${position}:out`, result), retryIn === null ? 'DONE' : 'WAITING', this.later(retryIn ?? 0), jobId, position);
      this.finishIfDone(jobId);
    });
  }

  /** Puts a record back as it was: the service is stopping. */
  release({ jobId, position }: Pick<Task, 'jobId' | 'position'>): void {
    this.db.prepare(`UPDATE job_items SET state = 'WAITING', attempts = attempts - 1 WHERE job_id = ? AND position = ?`).run(jobId, position);
  }

  private finishIfDone(id: string): void {
    const at = this.later(0);
    this.db
      .prepare(
        `UPDATE jobs SET finished_at = ?, notice_at = CASE WHEN webhook IS NULL THEN NULL ELSE ? END
         WHERE id = ? AND finished_at IS NULL AND NOT EXISTS (SELECT 1 FROM job_items WHERE job_id = jobs.id AND state <> 'DONE')`,
      )
      .run(at, at, id);
  }

  /** The finished jobs whose client has yet to be told. */
  notices(): Notice[] {
    const rows = this.db
      .prepare('SELECT * FROM jobs WHERE notice_at IS NOT NULL AND notice_at <= ? ORDER BY notice_at LIMIT 20')
      .all(this.later(0)) as unknown as (JobRow & {
      webhook: Uint8Array;
      notices: number;
    })[];
    return rows.flatMap((row) => {
      try {
        const url = this.vault.open(`${row.id}:webhook`, row.webhook) as string;
        return [{ jobId: row.id, keyId: row.key_id, url, attempts: row.notices, total: row.total, finishedAt: row.finished_at! }];
      } catch {
        this.noticed(row.id, null);
        return [];
      }
    });
  }
  /** `retryIn` null: told, or given up. */
  noticed(id: string, retryIn: number | null): void {
    this.db.prepare('UPDATE jobs SET notices = notices + 1, notice_at = ? WHERE id = ?').run(retryIn === null ? null : this.later(retryIn), id);
  }

  remove(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM jobs WHERE id = ?').run(id).changes) > 0;
  }
  /** Erases the jobs created too long ago, finished or not; the number of jobs erased. */
  purge(): number {
    return Number(this.db.prepare('DELETE FROM jobs WHERE created_at <= ?').run(this.later(-this.days * DAY)).changes);
  }
}
