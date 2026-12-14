import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { Database } from '../../platform/database/database';
import { createLogger } from '../../platform/logging/logger';
import { purge } from '../../platform/queue/maintenance';
import { ArchiveError, Recordings, type Archive } from '../../platform/storage/recordings';
import { storageFor } from '../../platform/storage/storage';
import { Vault } from '../vault/vault';
import { transcriptBinding } from '../../ai/call.jobs';
import { recordingBinding } from './recordings';
import { silentWav, TelephonyError, type RecordingQuery, type Telephony } from './telephony';

// The recordings of the calls (question 245). Since 12/12/2026, 3CX archives them on the SFTP server of the firm and
// Legarec copies nothing: once the sheet says the recording was announced, the worker notes where 3CX keeps it; the
// Director and the manager listen to it from Équipe › Appels passés or the case (question 385), read on the server, each
// time audited. A recording copied before stays readable until its 6 months are over.
const SHEET = {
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
let jobs: Database;
let creditorId = '';
let reference = 81_000;
let named = 0;
const searched: RecordingQuery[] = [];
/** Where 3CX says it keeps the recording, as the test wants it. */
// Named as 3CX names its files (13/12/2026): brackets, an encoded space, the extension and the number of the call.
let file: () => Promise<{ path: string; seconds: number } | null> = () =>
  Promise.resolve({ path: `102/[Jean%20Exemple]_102-+33612345678_20261113083631(${(named += 1)}).wav`, seconds: 3 });
/** Stands for 3CX. */
const telephony: Telephony = {
  simulated: false,
  drop: () => Promise.resolve(),
  ringing: () => Promise.resolve([]),
  recording: () => Promise.reject(new Error('never downloaded any more')),
  recordingFile: (query) => (searched.push(query), file()),
  presence: () => Promise.resolve([]),
};
/** Stands for the SFTP server of the firm: what 3CX archived there, read only. */
const archived = new Map<string, Buffer>();
let server: 'up' | 'down' | 'unset' = 'up';
const archive: Archive = {
  read: (path) => {
    if (server === 'down') return Promise.reject(new ArchiveError('UNREACHABLE'));
    const found = archived.get(path);
    return found ? Promise.resolve(found) : Promise.reject(new ArchiveError('MISSING'));
  },
};
const logger = createLogger('debug', new Writable({ write: (_chunk, _encoding, done) => done() }));
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const recordings = (caseId: string) =>
  rows<{ id: string; call_id: string | null; storage_key: string | null; archive_path: string | null; seconds: number; months: number }>(
    `SELECT id, call_id, storage_key, archive_path, seconds,
       (extract(year FROM age(expires_on, created_at::date)) * 12 + extract(month FROM age(expires_on, created_at::date)))::int AS months
     FROM call_recordings WHERE case_id = $1`,
    [caseId],
  );
/** A case held by the claims officer A, with the phone of the debtor. */
const newCase = async () => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Enregistré SARL') RETURNING id");
  const [made] = await rows<{ id: string }>('INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ($1, $2, $3, $4) RETURNING id', [
    `LGR-2026-${(reference += 1)}`,
    creditorId,
    debtor!.id,
    test.s.officerA,
  ]);
  await rows(
    `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, is_primary)
     VALUES ($1, $2, 'PHONE', 'Mobile', '06 98 76 54 32', '0698765432', 'CREDITOR', 'VERIFIED', true)`,
    [made!.id, creditorId],
  );
  return made!.id;
};
/** The call of officer A ends, and its sheet is saved. */
const callAndQualify = async (caseId: string, announced = true) => {
  expect((await call('officerA', 'POST', `/calls/${caseId}/hangup`)).status).toBe(204);
  expect((await call('officerA', 'POST', `/calls/${caseId}/qualification`, { ...SHEET, announced })).status).toBe(204);
  const [found] = await rows<{ id: string }>('SELECT id FROM calls WHERE case_id = $1', [caseId]);
  return found!.id;
};
/** The call is recorded and its place noted; 3CX has archived the sound on the server. */
const recordedCall = async () => {
  const caseId = await newCase();
  const callId = await callAndQualify(caseId);
  await worker.run();
  const [row] = await recordings(caseId);
  archived.set(row!.archive_path!, Buffer.from(silentWav(3)));
  return { caseId, callId, row: row! };
};

beforeAll(async () => {
  test = await startApp([], {
    recordings: new Recordings(() => Promise.resolve(server === 'unset' ? null : archive), {
      read: (key) => storageFor(test.config).read(key),
      erase: () => Promise.resolve(false),
    }),
  });
  worker = startMailWorker(test, { telephony });
  jobs = new Database(test.database.url('jobs'));
  [{ id: creditorId }] = (await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Enregistrements') RETURNING id")) as [{ id: string }];
  await rows("UPDATE users SET extension = '102' WHERE id = $1", [test.s.officerA]);
});
afterAll(async () => {
  await jobs.close();
  await worker.stop();
  await test.stop();
});

describe('the recording of a call', () => {
  it('is noted where 3CX archives it once its announcement is confirmed, for 6 months, nothing copied', async () => {
    const caseId = await newCase();
    const callId = await callAndQualify(caseId);
    await worker.run();
    const query = searched.at(-1)!;
    expect(query.extension).toBe('102');
    expect(query.numbers).toContain('06 98 76 54 32');
    const [row] = await recordings(caseId);
    expect(row).toMatchObject({
      call_id: callId,
      storage_key: null,
      archive_path: `102/[Jean%20Exemple]_102-+33612345678_20261113083631(${named}).wav`,
      seconds: 3,
      months: 6,
    });
    // Once per call: a sheet saved again notes nothing more.
    expect((await call('officerA', 'DELETE', `/calls/${caseId}/qualification`)).status).toBe(204);
    expect((await call('officerA', 'POST', `/calls/${caseId}/qualification`, SHEET)).status).toBe(204);
    await worker.run();
    expect(await recordings(caseId)).toHaveLength(1);
  });

  it('is never noted without its announcement, nor when 3CX has none', async () => {
    const silent = await newCase();
    const before = searched.length;
    await callAndQualify(silent, false);
    await worker.run();
    expect(searched.length).toBe(before);
    expect(await recordings(silent)).toEqual([]);
    file = () => Promise.resolve(null);
    try {
      const voicemail = await newCase();
      await callAndQualify(voicemail);
      // Ended a moment ago: 3CX is asked again a little later, then the recording is taken as missing.
      await rows("UPDATE calls SET ended_at = now() - interval '2 minutes' WHERE case_id = $1", [voicemail]);
      await worker.run();
      expect(await recordings(voicemail)).toEqual([]);
    } finally {
      file = () => Promise.resolve({ path: `102/appel-${(named += 1)}.wav`, seconds: 3 });
    }
  });

  it('refuses a place that is not a path under the folder of the archives', async () => {
    const caseId = await newCase();
    await callAndQualify(caseId);
    await worker.run();
    for (const path of ['../etc/passwd', '/102/a.wav', '102/../a.wav', '102//a.wav', 'a;b.wav']) {
      await expect(rows('UPDATE call_recordings SET archive_path = $1 WHERE case_id = $2', [path, caseId])).rejects.toThrow();
    }
    // Neither both places, nor none.
    await expect(rows('UPDATE call_recordings SET storage_key = gen_random_uuid()::text WHERE case_id = $1', [caseId])).rejects.toThrow();
    await expect(rows('UPDATE call_recordings SET archive_path = NULL WHERE case_id = $1', [caseId])).rejects.toThrow();
  });

  it('waits while 3CX does not answer', async () => {
    file = () => Promise.reject(new TelephonyError('status 503'));
    const caseId = await newCase();
    try {
      await callAndQualify(caseId);
      // Tried again later, never given up: still waiting when the test stops looking.
      await expect(worker.run()).rejects.toThrow('tasks still running');
      expect(await recordings(caseId)).toEqual([]);
      const [task] = await rows<{ done: boolean; failed: boolean }>(
        "SELECT done_at IS NOT NULL AS done, failed_at IS NOT NULL AS failed FROM outbox WHERE name = 'call-recording' AND payload ->> 'call' IN (SELECT id::text FROM calls WHERE case_id = $1)",
        [caseId],
      );
      expect(task).toEqual({ done: false, failed: false });
    } finally {
      // Settled here, so that the other tests do not wait for it.
      await rows("UPDATE outbox SET done_at = now() WHERE name = 'call-recording' AND payload ->> 'call' IN (SELECT id::text FROM calls WHERE case_id = $1)", [
        caseId,
      ]);
      file = () => Promise.resolve({ path: `102/appel-${(named += 1)}.wav`, seconds: 3 });
    }
  });

  it('is listened to by the Director and the manager on the server of the archives, each time in the audit', async () => {
    const { callId } = await recordedCall();
    for (const as of ['director', 'manager']) {
      const heard = await call(as, 'GET', `/calls/recordings/${callId}`);
      expect(heard.status).toBe(200);
      expect(heard.headers.get('content-type')).toBe('audio/wav');
    }
    expect(await rows("SELECT actor_id FROM audit_log WHERE action = 'CALL_RECORDING_PLAYED' AND entity_id = $1 ORDER BY occurred_at", [callId])).toEqual([
      { actor_id: test.s.director },
      { actor_id: test.s.manager },
    ]);
    // The claims officer who called does not listen; an unknown call is not found.
    expect((await call('officerA', 'GET', `/calls/recordings/${callId}`)).status).toBe(403);
    expect((await call('manager', 'GET', `/calls/recordings/${randomUUID()}`)).status).toBe(404);
    expect((await call('manager', 'GET', '/calls/recordings/demo')).status).toBe(404);
  });

  it('is not found when the server is not set or no longer has it, and says so when the server does not answer', async () => {
    const { callId, row } = await recordedCall();
    const listened = () => rows("SELECT 1 FROM audit_log WHERE action = 'CALL_RECORDING_PLAYED' AND entity_id = $1", [callId]);
    try {
      server = 'unset';
      expect((await call('manager', 'GET', `/calls/recordings/${callId}`)).status).toBe(404);
      server = 'down';
      expect(await call('manager', 'GET', `/calls/recordings/${callId}`)).toMatchObject({ status: 409, body: { code: 'ARCHIVE_UNREACHABLE' } });
      server = 'up';
      archived.delete(row.archive_path!);
      expect((await call('manager', 'GET', `/calls/recordings/${callId}`)).status).toBe(404);
      // Nothing heard, nothing in the audit.
      expect(await listened()).toEqual([]);
    } finally {
      server = 'up';
    }
  });

  it('copied before 12/12/2026, is still read in the storage of the files, encrypted', async () => {
    const caseId = await newCase();
    const callId = await callAndQualify(caseId, false);
    const id = randomUUID();
    const sealed = new Vault(test.config).sealBytesFor(recordingBinding(id), silentWav(2));
    const { key } = await storageFor(test.config).put(sealed);
    await rows('INSERT INTO call_recordings (id, call_id, case_id, creditor_id, storage_key, size_bytes, seconds) VALUES ($1, $2, $3, $4, $5, $6, 2)', [
      id,
      callId,
      caseId,
      creditorId,
      key,
      sealed.byteLength,
    ]);
    const heard = await call('manager', 'GET', `/calls/recordings/${callId}`);
    expect(heard.status).toBe(200);
  });

  it('is offered on the case to the Director and the manager alone (question 385)', async () => {
    const { caseId, callId } = await recordedCall();
    const exchange = async (as: string) => {
      const answer = await call(as, 'GET', `/cases/${caseId}`);
      expect(answer.status).toBe(200);
      return (answer.body as { exchanges: { id: string; recording?: boolean }[] }).exchanges.find((item) => item.id === callId);
    };
    expect(await exchange('director')).toMatchObject({ recording: true });
    expect(await exchange('manager')).toMatchObject({ recording: true });
    expect((await exchange('officerA'))?.recording).toBeUndefined();
    // A call without its recording says so.
    const silent = await newCase();
    const unrecorded = await callAndQualify(silent, false);
    await worker.run();
    const answer = await call('manager', 'GET', `/cases/${silent}`);
    const items = (answer.body as { exchanges: { id: string; recording?: boolean }[] }).exchanges;
    expect(items.find((item) => item.id === unrecorded)).toMatchObject({ recording: false });
  });

  it('is listened to, and its transcription read, by the Developer for the Director under the administrative delegation (question 410)', async () => {
    const vault = new Vault(test.config);
    /** A recorded call, its transcription kept as the worker keeps it, on a case of `officer`. */
    const transcribed = async (officer: string) => {
      const made = await recordedCall();
      const id = randomUUID();
      await rows('INSERT INTO call_transcripts (id, call_id, case_id, creditor_id, text_cipher) VALUES ($1, $2, $3, $4, $5)', [
        id,
        made.callId,
        made.caseId,
        creditorId,
        vault.sealFor(transcriptBinding(id), 'Vous : Bonjour.'),
      ]);
      await rows('UPDATE cases SET officer_id = $2 WHERE id = $1', [made.caseId, officer]);
      return made;
    };
    const asDeveloper = (actingFor: 'ADMINISTRATIVE' | 'TECHNICAL' | undefined, callId: string) =>
      test.pool.run(
        { kind: 'staff', userId: test.s.developer, role: 'DEVELOPER', delegations: ['TECHNICAL', 'ADMINISTRATIVE'], ...(actingFor ? { actingFor } : {}) },
        (tx) => tx.$queryRaw<{ id: string }[]>`SELECT id FROM app.call_transcript(${callId}::uuid)`,
      );
    const heard = (callId: string) =>
      rows(
        "SELECT action, actor_id, on_behalf_of_id FROM audit_log WHERE entity_id = $1 AND action IN ('CALL_RECORDING_PLAYED', 'CALL_TRANSCRIPT_READ') ORDER BY occurred_at, id",
        [callId],
      );
    for (const officer of [test.s.officerA, test.s.manager]) {
      const { caseId, callId } = await transcribed(officer);
      const sound = await call('developer', 'GET', `/calls/recordings/${callId}`);
      expect(sound.status).toBe(200);
      expect(sound.headers.get('content-type')).toBe('audio/wav');
      expect((await call('developer', 'GET', `/calls/transcripts/${callId}`)).body).toEqual({ text: 'Vous : Bonjour.' });
      // Offered on the case, as to the manager.
      const shown = ((await call('developer', 'GET', `/cases/${caseId}`)).body as { exchanges: { id: string; recording?: boolean; transcript?: boolean }[] })
        .exchanges;
      expect(shown.find((item) => item.id === callId)).toMatchObject({ recording: true, transcript: true });
      expect(await heard(callId)).toEqual(
        ['CALL_RECORDING_PLAYED', 'CALL_TRANSCRIPT_READ'].map((action) => ({ action, actor_id: test.s.developer, on_behalf_of_id: test.s.director })),
      );
    }
    const { callId } = await transcribed(test.s.officerA);
    // Without the delegation, the route lets nothing through; PostgreSQL hands the transcription only to him acting for the Director.
    for (const path of ['recordings', 'transcripts']) expect((await call('developerAlone', 'GET', `/calls/${path}/${callId}`)).status, path).toBe(403);
    for (const actingFor of [undefined, 'TECHNICAL'] as const) expect(await asDeveloper(actingFor, callId), actingFor).toEqual([]);
    // Withdrawn by the Director: nothing heard nor read, though the session still names it.
    const [withdrawn] = await rows<{ granted_by: string }>(
      "UPDATE delegations SET withdrawn_at = now(), withdrawn_by = granted_by WHERE kind = 'ADMINISTRATIVE' AND delegate_role = 'DEVELOPER' AND withdrawn_at IS NULL RETURNING granted_by",
    );
    try {
      for (const path of ['recordings', 'transcripts']) expect((await call('developer', 'GET', `/calls/${path}/${callId}`)).status, path).toBe(403);
    } finally {
      await rows("INSERT INTO delegations (kind, delegate_role, granted_by) VALUES ('ADMINISTRATIVE', 'DEVELOPER', $1)", [withdrawn!.granted_by]);
    }
    // A case of a Director: not even found, by the API nor by PostgreSQL.
    const theirs = await transcribed(test.s.director);
    for (const path of ['recordings', 'transcripts']) expect((await call('developer', 'GET', `/calls/${path}/${theirs.callId}`)).status, path).toBe(404);
    expect(await asDeveloper('ADMINISTRATIVE', theirs.callId)).toEqual([]);
    expect([...(await heard(callId)), ...(await heard(theirs.callId))]).toEqual([]);
  });

  it('goes with the purge of the night after 6 months: its row only, nothing erased on the server of the firm', async () => {
    const { caseId, row } = await recordedCall();
    const storage = storageFor(test.config);
    const store = new Recordings(() => Promise.resolve(archive), storage);
    // Not yet due: kept.
    expect((await purge(jobs, logger, storage, store))['call-recordings']).toBe(0);
    expect(await recordings(caseId)).toHaveLength(1);
    await rows("UPDATE call_recordings SET expires_on = (now() AT TIME ZONE 'Europe/Paris')::date WHERE case_id = $1", [caseId]);
    expect((await purge(jobs, logger, storage, store))['call-recordings']).toBe(1);
    expect(await recordings(caseId)).toEqual([]);
    expect(archived.has(row.archive_path!)).toBe(true);
  });

  it('is due at once when its case is forgotten, its call gone', async () => {
    const { caseId } = await recordedCall();
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = ((now() AT TIME ZONE 'Europe/Paris')::date - interval '5 years 1 day')::date WHERE id = $1", [
      caseId,
    ]);
    const storage = storageFor(test.config);
    const counts = await purge(jobs, logger, storage, new Recordings(() => Promise.resolve(archive), storage));
    expect(counts.cases).toBeGreaterThanOrEqual(1);
    expect(counts['call-recordings']).toBeGreaterThanOrEqual(1);
    expect(await rows('SELECT 1 FROM calls WHERE case_id = $1', [caseId])).toEqual([]);
    expect(await recordings(caseId)).toEqual([]);
  });
});
