import { callsData } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../test/app';
import { startMailWorker, type MailWorker } from '../../test/worker';
import { silentWav, type RecordingQuery, type Telephony } from '../modules/calls/telephony';
import { Database } from '../platform/database/database';
import { createLogger } from '../platform/logging/logger';
import { purge } from '../platform/queue/maintenance';
import { storageFor } from '../platform/storage/storage';
import { Vault } from '../modules/vault/vault';
import { transcriptBinding } from './call.jobs';
import { CALL_SUMMARY_SYSTEM } from './prompts/call-summary';
import { aiSetup, SimulatedProvider, type CompletionRequest, type TranscriptionRequest } from './provider';

// The summary of a call by the assistant (proposal 19 of 07/12/2026): asked by « Résumer » once the call has ended, its
// recording announced, never at the hang-up (question 362); read at 3CX, transcribed (the transcription kept 6 months,
// encrypted, question 361), proposed as the sheet of the call, never saved without the colleague.
const ON = {
  AI_ENABLED: 'true',
  IA_MODELE_RAPIDE: 'modele-rapide',
  IA_MODELE_AVANCE: 'modele-avance',
  AI_PROVIDER: 'simulated',
  AI_PRICE_INPUT: '1',
  AI_PRICE_OUTPUT: '2',
  AI_TRANSCRIPTION_MODEL: 'transcription-test',
  AI_PRICE_TRANSCRIPTION: '0.06',
};
const HEARD =
  'Bonjour Monsieur Ferrand, je vous appelle pour Bâtiplus Confidentiel. Oui, on a eu un gros retard de chantier. ' +
  'Les 18 600 € partent par virement d’ici vendredi 28. Mon IBAN : FR76 3000 6000 0112 3456 7890 189, rappelez-moi au 06 12 34 56 78.';
const SHEET = {
  outcome: 'PROMISE_TO_PAY',
  summary: 'Le débiteur reconnaît la dette et promet un virement de 18 600 € au plus tard le 28/11/2026.',
  amount: 18600,
  date: '2026-11-28',
  invoices: ['F-2026-0712', 'F-9999'],
  facts: [
    { k: 'Résultat', v: 'Promesse de paiement' },
    { k: 'Montant', v: '18 600 € · virement' },
  ],
  chips: ['Promesse 18 600 €', 'Paiement le 28/11'],
  lines: [
    { who: 'COLLABORATEUR', text: 'Je vous appelle au sujet de vos factures.' },
    { who: 'INTERLOCUTEUR', text: 'Les 18 600 € partent par virement d’ici vendredi 28.' },
  ],
};
const QUALIFIED = {
  outcome: 'NO_ANSWER',
  tcxCode: 'NON_REPONSE',
  interlocutor: 'standard',
  notes: '',
  promise: null,
  alreadyPaid: null,
  dispute: null,
  absent: null,
  months: null,
  recall: null,
  announced: true,
  sendRecap: false,
};

let test: TestApp;
let worker: MailWorker;
let creditorId = '';
let reference = 79_000;
const asked: CompletionRequest[] = [];
const heard: TranscriptionRequest[] = [];
const searched: RecordingQuery[] = [];
let answer = (_request: CompletionRequest) => JSON.stringify(SHEET);
let recording: () => Promise<Uint8Array | null> = () => Promise.resolve(silentWav(3));
/** Stands for 3CX: the recording of the call, as the test wants it. */
const telephony: Telephony = {
  simulated: false,
  drop: () => Promise.resolve(),
  ringing: () => Promise.resolve([]),
  recording: (query) => (searched.push(query), recording()),
  // Where 3CX archives it (12/12/2026): one place per call, never read by the summary.
  recordingFile: () => Promise.resolve({ path: `summary/${randomUUID()}.wav`, seconds: 3 }),
  presence: () => Promise.resolve([]),
};
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const queue = async (as = 'officerA') => callsData.parse((await call(as, 'GET', '/calls')).body);
const targetOf = async (caseId: string) => (await queue()).targets.find((item) => item.caseId === caseId);
const set = (key: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET value = $2::jsonb', [
    key,
    value,
    test.s.director,
  ]);
const journal = (caseId: string) =>
  rows<{ feature: string; outcome: string; decision: string; model: string; prompt_version: string; asked_by: string | null; call_id: string | null }>(
    'SELECT feature, outcome, decision, model, prompt_version, asked_by, call_id FROM ai_suggestions WHERE case_id = $1 ORDER BY created_at',
    [caseId],
  );
/** A case held by the claims officer A, with an open invoice, the phone of the debtor and the name of its contact. */
const newCase = async () => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Bâtiplus Confidentiel') RETURNING id");
  const [made] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, contact_name) VALUES ($1, $2, $3, $4, 'Julien Ferrand') RETURNING id",
    [`LGR-2026-${(reference += 1)}`, creditorId, debtor!.id, test.s.officerA],
  );
  await rows(
    `INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, principal_cents, claimed_cents)
     VALUES ($1, $2, 'F-2026-0712', '2026-09-01', '2026-10-01', 4820000, 4820000)`,
    [made!.id, creditorId],
  );
  await rows(
    `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, is_primary)
     VALUES ($1, $2, 'PHONE', 'Mobile', '06 12 34 56 78', '0612345678', 'CREDITOR', 'VERIFIED', true)`,
    [made!.id, creditorId],
  );
  return made!.id;
};
/** The call of officer A on the case ends; its summary is asked. */
const callAndAsk = async (caseId: string) => {
  expect((await call('officerA', 'POST', `/calls/${caseId}/hangup`)).status).toBe(204);
  return call('officerA', 'POST', `/calls/${caseId}/ai-summary`);
};

beforeAll(async () => {
  test = await startApp([], { services: ON });
  const setup = aiSetup(
    { ...ON, NODE_ENV: 'test', AI_PRICE_INPUT: 1, AI_PRICE_OUTPUT: 2, AI_PRICE_TRANSCRIPTION: 0.06 } as never,
    new SimulatedProvider(
      (request) => (asked.push(request), answer(request)),
      (request) => (heard.push(request), HEARD),
    ),
  );
  worker = startMailWorker(test, { ai: setup!, telephony });
  [{ id: creditorId }] = (await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Appels IA') RETURNING id")) as [{ id: string }];
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'IA_API_KEY', $2)", [id, new Vault(test.config).seal(id, 'cle-de-test')]);
  await rows("UPDATE users SET extension = '101' WHERE id = $1", [test.s.officerA]);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the summary of a call', () => {
  it('reads the recording at 3CX, has it transcribed, and proposes the sheet without a name', async () => {
    const caseId = await newCase();
    // Hung up: nothing is asked of the assistant until « Résumer » (question 362).
    expect((await call('officerA', 'POST', `/calls/${caseId}/hangup`)).status).toBe(204);
    expect(await targetOf(caseId)).toMatchObject({ aiPending: false, aiAsked: false, ai: null });
    expect(
      await rows("SELECT 1 FROM outbox WHERE name = 'call-summary' AND payload ->> 'call' IN (SELECT id::text FROM calls WHERE case_id = $1)", [caseId]),
    ).toEqual([]);
    const asking = await call('officerA', 'POST', `/calls/${caseId}/ai-summary`);
    expect(asking.status).toBe(204);
    // Being prepared: asked a moment ago, nothing in the journal yet.
    expect((await queue()).aiAfterCall).toBe(true);
    expect(await targetOf(caseId)).toMatchObject({ aiPending: true, aiAsked: true, ai: null });
    const before = asked.length;
    await worker.run();
    expect(asked.length).toBe(before + 1);
    // The recording of the extension of the colleague, with a number of the case, in the hour before the end of the call.
    const query = searched.at(-1)!;
    expect(query.extension).toBe('101');
    expect(query.numbers).toContain('06 12 34 56 78');
    expect(query.to.getTime() - query.from.getTime()).toBeGreaterThanOrEqual(3_600_000);
    expect(heard.at(-1)!.model).toBe('transcription-test');
    const sent = asked.at(-1)!;
    expect(sent.model).toBe('modele-avance');
    expect(sent.system).toBe(CALL_SUMMARY_SYSTEM);
    expect(sent.user.startsWith('<transcription>')).toBe(true);
    expect(sent.user).toContain('gros retard de chantier');
    expect(sent.user).toContain('F-2026-0712');
    // Neither the name of the debtor nor of their contact, even alone, nor their bank data or phone.
    expect(sent.user).not.toMatch(/Bâtiplus|Ferrand|Julien|FR76|06 12 34/iu);
    expect(sent.user).toContain('[IBAN MASQUÉ]');
    const target = await targetOf(caseId);
    expect(target?.aiPending).toBe(false);
    expect(target?.ai).toEqual({
      outcome: 'PROMISE_TO_PAY',
      summary: SHEET.summary,
      amount: 1_860_000,
      date: '2026-11-28',
      // Only the invoices of the case.
      invoices: ['F-2026-0712'],
      facts: SHEET.facts,
      chips: SHEET.chips,
      lines: [
        { who: 'Vous', text: SHEET.lines[0]!.text },
        { who: 'Interlocuteur', text: SHEET.lines[1]!.text },
      ],
    });
    const [line] = await journal(caseId);
    expect(line).toMatchObject({
      feature: 'CALL_SUMMARY',
      outcome: 'SUGGESTED',
      decision: 'PENDING',
      model: 'transcription-test + modele-avance',
      prompt_version: 'resume-appel-v2',
      asked_by: test.s.officerA,
    });
    expect(line?.call_id).toBeTruthy();
    // The transcription of 3 seconds at 0.06 € a minute (3 000 millionths), and the tokens.
    const [cost] = await rows<{ cost: string }>('SELECT cost_micro::text AS cost FROM ai_suggestions WHERE case_id = $1', [caseId]);
    expect(Number(cost!.cost)).toBeGreaterThan(3000);
    // The sound is kept nowhere; the whole transcription, in the journal neither.
    expect(JSON.stringify(await rows('SELECT input_summary, output FROM ai_suggestions WHERE case_id = $1', [caseId]))).not.toContain('gros retard');
    // The transcription, kept 6 months, encrypted, bound to its row (question 361). To the very day in Paris: age() counts 31/10 to 30/04 as five months.
    const [kept] = await rows<{ id: string; call_id: string; text_cipher: Buffer; months: number }>(
      `SELECT id, call_id, text_cipher,
         (SELECT n FROM generate_series(1, 24) n WHERE expires_on = ((created_at AT TIME ZONE 'Europe/Paris')::date + make_interval(months => n))::date) AS months
       FROM call_transcripts WHERE case_id = $1`,
      [caseId],
    );
    expect(kept).toMatchObject({ call_id: line!.call_id, months: 6 });
    expect(kept!.text_cipher.includes(Buffer.from('chantier'))).toBe(false);
    expect(new Vault(test.config).openFor(transcriptBinding(kept!.id), kept!.text_cipher)).toBe(HEARD);
    expect(() => new Vault(test.config).openFor(transcriptBinding(randomUUID()), kept!.text_cipher)).toThrow();
    // Read by the Director and the manager, each reading in the audit (question 396); never by the officer who called.
    for (const as of ['director', 'manager']) expect((await call(as, 'GET', `/calls/transcripts/${line!.call_id}`)).body).toEqual({ text: HEARD });
    expect((await call('officerA', 'GET', `/calls/transcripts/${line!.call_id}`)).status).toBe(403);
    expect((await call('manager', 'GET', `/calls/transcripts/${randomUUID()}`)).status).toBe(404);
    expect(await rows("SELECT actor_id FROM audit_log WHERE action = 'CALL_TRANSCRIPT_READ' AND entity_id = $1 ORDER BY occurred_at", [line!.call_id])).toEqual(
      [{ actor_id: test.s.director }, { actor_id: test.s.manager }],
    );
    // Offered on the case to them alone, beside « Écouter ».
    const exchanges = async (as: string) =>
      ((await call(as, 'GET', `/cases/${caseId}`)).body as { exchanges: { id: string; transcript?: boolean }[] }).exchanges.find(
        (item) => item.id === line!.call_id,
      );
    expect(await exchanges('manager')).toMatchObject({ transcript: true });
    expect((await exchanges('officerA'))?.transcript).toBeUndefined();
  });

  it('is asked once per call, and the decision on it is noted once', async () => {
    const caseId = await newCase();
    expect((await callAndAsk(caseId)).status).toBe(204);
    expect((await call('officerA', 'POST', `/calls/${caseId}/ai-summary`)).status).toBe(204);
    const tasks = await rows<{ by: string }>(
      "SELECT payload ->> 'by' AS by FROM outbox WHERE queue = 'ai' AND name = 'call-summary' AND payload ->> 'call' IN (SELECT id::text FROM calls WHERE case_id = $1)",
      [caseId],
    );
    expect(tasks).toEqual([{ by: test.s.officerA }]);
    await worker.run();
    expect((await call('officerA', 'POST', `/calls/${caseId}/ai-decision`, { decision: 'ACCEPTED' })).status).toBe(204);
    expect((await call('officerA', 'POST', `/calls/${caseId}/ai-decision`, { decision: 'IGNORED' })).status).toBe(204);
    expect((await journal(caseId)).map((row) => row.decision)).toEqual(['ACCEPTED']);
    const [decided] = await rows<{ decided_by: string }>('SELECT decided_by FROM ai_suggestions WHERE case_id = $1', [caseId]);
    expect(decided?.decided_by).toBe(test.s.officerA);
    // Still shown until the sheet is saved: the screen keeps what was applied.
    expect((await targetOf(caseId))?.ai?.outcome).toBe('PROMISE_TO_PAY');
    expect((await call('officerA', 'POST', `/calls/${caseId}/qualification`, QUALIFIED)).status).toBe(204);
    expect((await targetOf(caseId))?.ai).toBeNull();
  });

  it('notes a proposal nobody decided on as ignored when the sheet is saved (question 369)', async () => {
    const caseId = await newCase();
    await callAndAsk(caseId);
    await worker.run();
    expect((await call('officerA', 'POST', `/calls/${caseId}/qualification`, QUALIFIED)).status).toBe(204);
    expect((await journal(caseId)).map((row) => row.decision)).toEqual(['IGNORED']);
    // Nothing proposed for the call: nothing to decide.
    expect((await call('officerA', 'POST', `/calls/${caseId}/ai-decision`, { decision: 'ACCEPTED' })).status).toBe(404);
  });

  it('is refused without a call ended, or when the assistant is off', async () => {
    const caseId = await newCase();
    expect((await call('officerA', 'POST', `/calls/${caseId}/ai-summary`)).body).toMatchObject({ code: 'NO_CALL' });
    await set('firm.ia.ia1', 'false');
    try {
      const refused = await callAndAsk(caseId);
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ code: 'AI_OFF' });
      const shown = await queue();
      expect(shown.aiAfterCall).toBe(false);
      expect(shown.targets.find((item) => item.caseId === caseId)?.aiPending).toBe(false);
    } finally {
      await rows("DELETE FROM settings WHERE key = 'firm.ia.ia1'");
    }
    // Neither the Director, who acts only on their cases, nor a claims officer who does not read it.
    expect((await call('director', 'POST', `/calls/${caseId}/ai-summary`)).status).toBe(403);
    expect((await call('officerB', 'POST', `/calls/${caseId}/ai-summary`)).status).toBe(404);
  });

  it('says it could not be prepared when 3CX has no recording a minute after the end of the call', async () => {
    const caseId = await newCase();
    // The recordings of the sheets saved before are copied first (question 245), while 3CX still has them.
    await worker.run();
    recording = () => Promise.resolve(null);
    try {
      await callAndAsk(caseId);
      await rows("UPDATE calls SET ended_at = now() - interval '2 minutes' WHERE case_id = $1", [caseId]);
      const before = asked.length;
      await worker.run();
      expect(asked.length).toBe(before);
    } finally {
      recording = () => Promise.resolve(silentWav(3));
    }
    expect(await journal(caseId)).toMatchObject([{ outcome: 'FAILED', decision: 'PENDING' }]);
    // Asked, and nothing to propose: the screen says that it could not be prepared.
    expect(await targetOf(caseId)).toMatchObject({ aiPending: false, aiAsked: true, ai: null });
  });

  it('sends nothing for a call qualified before its turn, and shows nothing the guards refuse', async () => {
    const qualified = await newCase();
    await callAndAsk(qualified);
    expect((await call('officerA', 'POST', `/calls/${qualified}/qualification`, QUALIFIED)).status).toBe(204);
    const before = [asked.length, heard.length];
    await worker.run();
    expect([asked.length, heard.length]).toEqual(before);
    expect(await journal(qualified)).toEqual([]);

    const refused = await newCase();
    answer = () => JSON.stringify({ ...SHEET, summary: 'Prévenir son employeur si le virement ne part pas.' });
    try {
      await callAndAsk(refused);
      await worker.run();
    } finally {
      answer = () => JSON.stringify(SHEET);
    }
    expect(await journal(refused)).toMatchObject([{ outcome: 'REFUSED_BY_GUARD' }]);
    expect(await targetOf(refused)).toMatchObject({ aiPending: false, ai: null });
  });
});

describe('the transcription of a call', () => {
  it('goes with the purge of the night after 6 months, and at once with its case forgotten (question 361)', async () => {
    const jobs = new Database(test.database.url('jobs'));
    const logger = createLogger('debug', new Writable({ write: (_chunk, _encoding, done) => done() }));
    try {
      const kept = async (caseId: string) => rows('SELECT 1 FROM call_transcripts WHERE case_id = $1', [caseId]);
      const due = await newCase();
      expect((await callAndAsk(due)).status).toBe(204);
      await worker.run();
      expect(await kept(due)).toHaveLength(1);
      expect((await purge(jobs, logger, storageFor(test.config)))['call-transcripts']).toBe(0);
      await rows("UPDATE call_transcripts SET expires_on = (now() AT TIME ZONE 'Europe/Paris')::date WHERE case_id = $1", [due]);
      expect((await purge(jobs, logger, storageFor(test.config)))['call-transcripts']).toBe(1);
      expect(await kept(due)).toEqual([]);

      const forgotten = await newCase();
      expect((await callAndAsk(forgotten)).status).toBe(204);
      await worker.run();
      expect(await kept(forgotten)).toHaveLength(1);
      await rows(
        "UPDATE cases SET status = 'SETTLED', closed_on = ((now() AT TIME ZONE 'Europe/Paris')::date - interval '5 years 1 day')::date WHERE id = $1",
        [forgotten],
      );
      expect((await purge(jobs, logger, storageFor(test.config))).cases).toBeGreaterThanOrEqual(1);
      expect(await kept(forgotten)).toEqual([]);
    } finally {
      await jobs.close();
    }
  });
});

describe('the lines quoted from a call', () => {
  it('leave the journal after 6 months, the rest of the line stays its year (question 361)', async () => {
    const caseId = await newCase();
    const output = JSON.stringify({ ...SHEET, amount: 1_860_000 });
    const insert = (age: string) =>
      rows(
        `INSERT INTO ai_suggestions (feature, case_id, creditor_id, outcome, input_summary, output, prompt_version, call_id, created_at)
         VALUES ('CALL_SUMMARY', $1, $2, 'SUGGESTED', 'Appel de 3 s', $3::jsonb, 'resume-appel-v1', $4, now() - $5::interval)`,
        [caseId, creditorId, output, randomUUID(), age],
      );
    await insert('7 months');
    await insert('5 months');
    await rows('SET ROLE legarec_retention');
    try {
      expect((await rows<{ removed: number }>('SELECT app.forget_call_lines() AS removed'))[0]!.removed).toBe(1);
    } finally {
      await rows('RESET ROLE');
    }
    const kept = await rows<{ lines: boolean; summary: string }>(
      "SELECT output ? 'lines' AS lines, output ->> 'summary' AS summary FROM ai_suggestions WHERE case_id = $1 ORDER BY created_at",
      [caseId],
    );
    expect(kept).toEqual([
      { lines: false, summary: SHEET.summary },
      { lines: true, summary: SHEET.summary },
    ]);
  });

  it('is never written for another feature: the call belongs to the summary of a call only', async () => {
    const caseId = await newCase();
    await expect(
      rows(
        `INSERT INTO ai_suggestions (feature, case_id, creditor_id, outcome, input_summary, prompt_version, call_id)
         VALUES ('CASE_SUMMARY', $1, $2, 'FAILED', '—', 'v', $3)`,
        [caseId, creditorId, randomUUID()],
      ),
    ).rejects.toThrow(/ai_suggestions_call/u);
  });
});
