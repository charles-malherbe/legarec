import { firmSignature } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { signatureImage } from '../../letters/layout';
import { SimulatedScanner } from '../../platform/scanner/scanner';
import { documentJobs } from '../documents/documents.jobs';
import { Database } from '../../platform/database/database';
import { storageFor, type Storage } from '../../platform/storage/storage';
import { imageSize } from './signature';

let test: TestApp;
let worker: MailWorker;
let jobs: Database;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
/** A PNG of `width` × `height` pixels, read to its header. */
const png = (width = 1, height = 1) => {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(bytes, 0);
  bytes.write('IHDR', 12, 'latin1');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8;
  bytes[25] = 6;
  return new Uint8Array(bytes);
};
/** A JPEG whose first frame says `width` × `height`. */
const jpeg = (width: number, height: number) =>
  new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 0, 0, 0]);
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const put = (as: string, file: Uint8Array, type = 'image/png') =>
  test.call('POST', '/staff/firm-signature/image', { as, file, headers: { 'content-type': type, 'idempotency-key': randomUUID() } });
const view = async (as: string) => {
  const answer = await test.call('GET', '/staff/firm-signature', { as });
  expect(answer.status).toBe(200);
  return firmSignature.parse(answer.body);
};
const choose = (as: string, directorId: string, current: string | null) =>
  test.call('PUT', '/staff/firm-signature/signer', { as, body: { directorId, current }, headers: { 'idempotency-key': randomUUID() } });
/** What a letter would carry now, read as the worker reads it. */
const onLetters = () => signatureImage((work) => jobs.run({ kind: 'worker', job: 'case-letter' }, work), storageFor(test.config));
const audited = async (action: string) => Number((await rows<{ n: string }>('SELECT count(*) AS n FROM audit_log WHERE action = $1', [action]))[0]!.n);

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
  jobs = new Database(test.database.url('jobs'), { poolSize: 2 });
});
afterAll(async () => {
  await worker.stop();
  await jobs.close();
  await test.stop();
});

describe('the size of an image of signature', () => {
  it('is read in the header of a PNG or of a JPEG', () => {
    expect(imageSize(png(320, 90), 'PNG')).toEqual({ width: 320, height: 90 });
    expect(imageSize(jpeg(640, 200), 'JPEG')).toEqual({ width: 640, height: 200 });
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff]), 'JPEG')).toBeNull();
  });
});

describe('the signature of the letters (questions 308 and 378)', () => {
  it('is signed by the Director in office created first, until a Director chooses another one', async () => {
    const [second] = await rows<{ id: string }>(
      "INSERT INTO users (role, status, first_name, last_name, email) VALUES ('DIRECTOR', 'ACTIVE', 'Julien', 'Morel', $1) RETURNING id",
      [`${randomUUID()}@exemple.test`],
    );
    const first = await view('officerA');
    expect(first).toMatchObject({ canChoose: false, own: null, signer: { id: test.s.director, chosen: false, image: false } });
    expect(first.directors.map((item) => item.id)).toContain(second!.id);
    // A Director alone, never under a delegation; the signer shown when it was confirmed.
    expect((await choose('manager', second!.id, test.s.director)).status).toBe(403);
    expect((await choose('director', second!.id, second!.id)).body).toEqual({ code: 'CHANGED' });
    expect((await choose('director', test.s.officerA, test.s.director)).status).toBe(422);
    expect((await choose('director', second!.id, test.s.director)).status).toBe(204);
    expect((await view('director')).signer).toMatchObject({ id: second!.id, name: 'Julien Morel', chosen: true });
    expect(await audited('FIRM_SIGNER_CHANGED')).toBe(1);
    // The quotes and the invoices are signed by the same Director.
    const billing = await test.call('GET', '/staff/billing', { as: 'director' });
    expect((billing.body as { firm: { signer: string } }).firm.signer).toBe('Julien Morel, direction');
    // No longer in office: the first one in office signs again.
    await rows("UPDATE users SET status = 'DISABLED', disabled_at = now() WHERE id = $1", [second!.id]);
    expect((await view('director')).signer).toMatchObject({ id: test.s.director, chosen: false });
  });

  it('carries the image a Director put, once clean, for all the Directors', async () => {
    expect(await onLetters()).toBe('');
    // A Director (or the Developer, below) only, a PNG or a JPEG of a reasonable size.
    expect((await put('manager', png())).status).toBe(403);
    expect((await put('director', png(), 'image/jpeg')).status).toBe(415);
    expect((await put('director', new TextEncoder().encode('%PDF-1.4\n%%EOF\n'), 'application/pdf')).status).toBe(415);
    expect((await put('director', png(5000, 100))).status).toBe(415);
    expect((await put('director', new Uint8Array(2 * 1024 * 1024 + 1))).status).toBe(422);

    expect((await put('director', png(320, 90))).status).toBe(204);
    expect((await view('director')).own).toMatchObject({ shown: null, latest: { status: 'PENDING' } });
    expect(await onLetters()).toBe('');
    await worker.run();
    const seen = await view('director');
    expect(seen.own).toMatchObject({ shown: { size: expect.any(String) as unknown }, latest: null });
    expect(seen.signer).toMatchObject({ id: test.s.director, image: true });
    expect(await onLetters()).toBe(`data:image/png;base64,${Buffer.from(png(320, 90)).toString('base64')}`);
    expect(await audited('DIRECTOR_SIGNATURE_UPLOADED')).toBe(1);

    // Infected: never used, the former one stays.
    expect((await put('director', new Uint8Array([...png(10, 10), ...new TextEncoder().encode(EICAR)]))).status).toBe(204);
    await worker.run();
    expect((await view('director')).own).toMatchObject({ shown: { size: expect.any(String) as unknown }, latest: { status: 'INFECTED' } });
    expect(await onLetters()).toBe(`data:image/png;base64,${Buffer.from(png(320, 90)).toString('base64')}`);
    // A newer one found clean takes the place of the former one, whose file goes.
    const [former] = await rows<{ storage_key: string }>("SELECT storage_key FROM director_signatures WHERE director_id = $1 AND scan_status = 'CLEAN'", [
      test.s.director,
    ]);
    expect((await put('director', jpeg(400, 120), 'image/jpeg')).status).toBe(204);
    await worker.run();
    expect(await onLetters()).toMatch(/^data:image\/jpeg;base64,/u);
    expect(
      await rows('SELECT kind, scan_status, withdrawn_at IS NOT NULL AS withdrawn FROM director_signatures WHERE director_id = $1 ORDER BY created_at', [
        test.s.director,
      ]),
    ).toEqual([
      { kind: 'PNG', scan_status: 'CLEAN', withdrawn: true },
      { kind: 'PNG', scan_status: 'INFECTED', withdrawn: true },
      { kind: 'JPEG', scan_status: 'CLEAN', withdrawn: false },
    ]);
    await expect(storageFor(test.config).read(former!.storage_key)).rejects.toThrow();

    // One signature for all the Directors (13/12/2026): another Directeur signataire signs with the same image.
    const [second] = await rows<{ id: string }>(
      "INSERT INTO users (role, status, first_name, last_name, email) VALUES ('DIRECTOR', 'ACTIVE', 'Julien', 'Morel', $1) RETURNING id",
      [`${randomUUID()}@exemple.test`],
    );
    expect((await choose('director', second!.id, test.s.director)).status).toBe(204);
    expect((await view('director')).signer).toMatchObject({ id: second!.id, image: true });
    expect((await view('director')).directors.every((item) => item.image)).toBe(true);
    expect(await onLetters()).toMatch(/^data:image\/jpeg;base64,/u);

    // Withdrawn: the letters are signed as before, and the file goes.
    expect((await test.call('DELETE', '/staff/firm-signature/image', { as: 'manager', headers: { 'idempotency-key': randomUUID() } })).status).toBe(403);
    expect((await test.call('DELETE', '/staff/firm-signature/image', { as: 'director', headers: { 'idempotency-key': randomUUID() } })).status).toBe(204);
    expect(await onLetters()).toBe('');
    expect((await view('director')).own).toEqual({ shown: null, latest: null });
    await worker.run();
    const [last] = await rows<{ storage_key: string }>('SELECT storage_key FROM director_signatures WHERE kind = $1', ['JPEG']);
    await expect(storageFor(test.config).read(last!.storage_key)).rejects.toThrow();
    expect(await audited('DIRECTOR_SIGNATURE_WITHDRAWN')).toBe(1);
  });

  it('is put and withdrawn by the Developer too, in his own name (19/12/2026)', async () => {
    expect(await onLetters()).toBe('');
    expect((await put('developerAlone', png(300, 80))).status).toBe(204);
    await worker.run();
    expect(await onLetters()).toBe(`data:image/png;base64,${Buffer.from(png(300, 80)).toString('base64')}`);
    expect(await rows("SELECT on_behalf_of_id FROM audit_log WHERE action = 'DIRECTOR_SIGNATURE_UPLOADED' AND actor_id = $1", [test.s.developer])).toEqual([
      { on_behalf_of_id: null },
    ]);
    const withdrawn = await test.call('DELETE', '/staff/firm-signature/image', { as: 'developerAlone', headers: { 'idempotency-key': randomUUID() } });
    expect(withdrawn.status).toBe(204);
    expect(await onLetters()).toBe('');
  });
});

describe('the analysis of an image of signature (13/12/2026)', () => {
  it('reads it on the disk of the server, whatever the bucket answers', async () => {
    expect((await put('director', png(200, 60))).status).toBe(204);
    const [row] = await rows<{ id: string }>("SELECT id FROM director_signatures WHERE director_id = $1 AND scan_status = 'PENDING'", [test.s.director]);
    // A bucket named but failing: whatever is asked of the storage as a whole fails; only its disk answers.
    const disk = storageFor(test.config).serverOnly();
    const bucketDown = { read: () => Promise.reject(new Error('bucket')), erase: () => Promise.reject(new Error('bucket')), serverOnly: () => disk };
    await documentJobs(bucketDown as unknown as Storage, new SimulatedScanner())['scan-signature']!.run({
      taskId: randomUUID(),
      payload: { signature: row!.id },
      asAuthor: () => Promise.reject(new Error('not used')),
      authorize: () => Promise.resolve((work) => jobs.run({ kind: 'worker', job: 'documents' }, work)),
    });
    expect(await rows('SELECT scan_status FROM director_signatures WHERE id = $1', [row!.id])).toEqual([{ scan_status: 'CLEAN' }]);
    // The letters read it there too.
    const letters = await signatureImage((work) => jobs.run({ kind: 'worker', job: 'case-letter' }, work), bucketDown as unknown as Storage);
    expect(letters).toBe(`data:image/png;base64,${Buffer.from(png(200, 60)).toString('base64')}`);
  });
});
