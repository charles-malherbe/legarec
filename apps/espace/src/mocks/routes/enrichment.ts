import { canEnrich, emailCheckBody, simulatedEmailCheck, type EnrichmentJob } from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { done, guarded, notFound } from '../http';

/** Enrichissement (19/12/2026), simulated: one file finished; a file sent advances each time the list is read. */
type Info = { request: Request; params: Record<string, string | readonly string[] | undefined> };
const DAY = 86_400_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const seed = (): EnrichmentJob[] => [
  {
    id: '7b0f6a52-3c1e-4d83-9a67-0d5c2f1e8b34',
    status: 'FINISHED',
    total: 42,
    done: 42,
    createdAt: at(-DAY),
    finishedAt: at(-DAY + 240_000),
    expiresAt: at(29 * DAY),
  },
];
let jobs = seed();
export const resetEnrichment = () => void (jobs = seed());

export const enrichmentHandlers = [
  http.post(
    '/api/email-check',
    guarded<Info>(
      () => true,
      async ({ request }) => {
        const parsed = emailCheckBody.safeParse(await request.json());
        return parsed.success ? HttpResponse.json(simulatedEmailCheck(parsed.data.email)) : HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      },
    ),
  ),
  http.get(
    '/api/enrichment/jobs',
    guarded(canEnrich, () => {
      const answer = HttpResponse.json({ connected: true, jobs });
      jobs = jobs.map((job) => {
        if (job.status === 'FINISHED') return job;
        const worked = Math.min(job.total, job.done + Math.ceil(job.total / 2));
        return { ...job, done: worked, ...(worked === job.total ? { status: 'FINISHED' as const, finishedAt: at(0) } : {}) };
      });
      return answer;
    }),
  ),
  http.post(
    '/api/enrichment/jobs',
    guarded<Info>(canEnrich, async ({ request }, session) => {
      const [header = '', ...lines] = (await request.text()).split(/\r?\n/u).filter(Boolean);
      const column = header.split(/[;,]/u).find((title) => /^(?:soci[ée]t[ée]|raison sociale|siren|siret)$/iu.test(title.trim()));
      if (!lines.length) return HttpResponse.json({ code: 'CSV_UNREADABLE' }, { status: 422 });
      if (!column) return HttpResponse.json({ code: 'CSV_COLUMNS' }, { status: 422 });
      const job: EnrichmentJob = {
        id: crypto.randomUUID(),
        status: 'RUNNING',
        total: lines.length,
        done: 0,
        createdAt: at(0),
        finishedAt: null,
        expiresAt: at(30 * DAY),
      };
      jobs = [job, ...jobs];
      audit(session, `Fichier envoyé à l’enrichissement : ${job.total} lignes`);
      return HttpResponse.json({ ...job, columns: { company: column.trim() } });
    }),
  ),
  http.get(
    '/api/enrichment/jobs/:id/file',
    guarded<Info>(canEnrich, ({ params }) => {
      if (!jobs.some((job) => job.id === params.id)) return notFound();
      return new HttpResponse('\uFEFFSociété;siren;siren_statut\r\nMatériaux Delta;;NOT_FOUND\r\n', {
        headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="enrichissement.csv"' },
      });
    }),
  ),
  http.delete(
    '/api/enrichment/jobs/:id',
    guarded<Info>(canEnrich, ({ params }) => {
      if (!jobs.some((job) => job.id === params.id)) return notFound();
      jobs = jobs.filter((job) => job.id !== params.id);
      return done();
    }),
  ),
];
