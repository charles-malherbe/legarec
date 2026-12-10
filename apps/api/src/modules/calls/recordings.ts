import { randomUUID } from 'node:crypto';
import type { Binding } from '../../platform/crypto/keyring';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition } from '../../platform/queue/jobs';
import { BucketError } from '../../platform/storage/bucket';
import type { Recordings } from '../../platform/storage/recordings';
import { telephonyOf, type TelephonySetup } from './calls.jobs';
import { RecordingTooLong, TelephonyError, wavSeconds } from './telephony';

/** 3CX writes the recording when the call ends: after this, a recording it does not have is taken as missing. */
export const RECORDING_WAIT_MS = 60_000;
/** A call lasts less than an hour: its recording started in the hour before its end. */
const CALL_MAX_MS = 60 * 60_000;
/** Where the recording of a call that ended then is looked for at 3CX (the summary of the call reads it the same way). */
export const recordingWindow = (endedAt: Date) => ({
  from: new Date(endedAt.getTime() - CALL_MAX_MS),
  to: new Date(endedAt.getTime() + RECORDING_WAIT_MS),
});
/** The file is encrypted with a key of the vault bound to its row: copied under another row, it no longer opens. */
export const recordingBinding = (id: string): Binding => ({ table: 'call_recordings', id, column: 'storage_key' });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/**
 * The recordings of the calls (question 245; decision of 25/11/2026, question 117): once the sheet of a call says that its
 * recording was announced, the worker reads it at 3CX (as the summary of the call does), encrypts it with the vault and
 * puts it in the bucket `legarec-enregistrements`, then writes its row. Without that bucket, named and with its keys,
 * nothing is read nor copied (question 383): the recording stays at 3CX. Never a recording without its announcement;
 * nothing is deleted at 3CX, which keeps its copy only a few days (decision of 26/11/2026). Harmless when run again: one
 * row per call.
 */
export const recordingJobs = (setup: TelephonySetup, recordings: Pick<Recordings, 'bucket' | 'remove'>): Record<string, JobDefinition> => ({
  'call-recording': {
    from: ['STAFF'],
    repeatable: true,
    run: async ({ payload, asAuthor, authorize }) => {
      const callId = typeof payload.call === 'string' && UUID.test(payload.call) ? payload.call : null;
      if (!callId) throw new GiveUp('NO_IDENTIFIER');
      const read = await asAuthor(async (tx) => {
        const call = await tx.call.findFirst({
          where: { id: callId },
          select: { caseId: true, creditorId: true, takenBy: true, phone: true, endedAt: true, recordingAnnounced: true },
        });
        if (!call?.takenBy) return null;
        const colleague = await tx.user.findUnique({ where: { id: call.takenBy }, select: { extension: true } });
        const contacts = await tx.caseContact.findMany({ where: { caseId: call.caseId, kind: 'PHONE' }, select: { value: true } });
        return {
          ...call,
          extension: colleague?.extension ?? null,
          numbers: [...contacts.map((contact) => contact.value), ...(call.phone ? [call.phone] : [])],
        };
      });
      if (!read) throw new GiveUp('UNKNOWN_CALL');
      // An announcement taken back since: the recording is never copied (question 117).
      if (!read.recordingAnnounced) throw new GiveUp('NOT_ANNOUNCED');
      if (!read.endedAt) throw new GiveUp('NOT_ENDED');
      const asApplication = await authorize(mayActOn(read.caseId));
      const done = await asApplication((tx) => tx.callRecording.findFirst({ where: { callId }, select: { id: true } }));
      // Without an extension, nothing of 3CX is the caller's.
      if (done || !read.extension) return;
      // No bucket of the recordings, or not its keys: nothing is read at 3CX, nothing is copied (question 383).
      const bucket = await recordings.bucket();
      if (!bucket) throw new GiveUp('NO_RECORDINGS_BUCKET');
      const telephony = await telephonyOf(asApplication, setup);
      if (!telephony) throw new GiveUp('NOT_CONNECTED');
      let sound;
      try {
        sound = await telephony.recording({ extension: read.extension, numbers: read.numbers, ...recordingWindow(read.endedAt) });
      } catch (error) {
        if (error instanceof RecordingTooLong) throw new GiveUp('TOO_LONG');
        if (error instanceof TelephonyError) throw new TryLater('TELEPHONY');
        throw error;
      }
      if (!sound) {
        // 3CX writes it once the call has ended: asked again a little later, then taken as missing (voicemail, refusal).
        if (Date.now() - read.endedAt.getTime() < RECORDING_WAIT_MS) throw new TryLater('NO_RECORDING');
        return;
      }
      const seconds = wavSeconds(sound);
      if (seconds === null) throw new GiveUp('NOT_WAV');
      const id = randomUUID();
      const key = randomUUID();
      const sealed = setup.vault.sealBytesFor(recordingBinding(id), sound);
      try {
        await bucket.write(key, sealed);
      } catch (error) {
        // The bucket does not answer, or refuses: asked again later, then given up; the recording stays at 3CX.
        if (error instanceof BucketError) throw new TryLater('RECORDINGS_BUCKET');
        throw error;
      }
      try {
        await asApplication((tx) =>
          tx.callRecording.create({
            data: { id, callId, caseId: read.caseId, creditorId: read.creditorId, storageKey: key, sizeBytes: sealed.byteLength, seconds },
            select: { id: true },
          }),
        );
      } catch (error) {
        // Another run wrote it first, or the case was forgotten meanwhile: this file has no row.
        await recordings.remove(bucket, key);
        throw error;
      }
    },
  },
});
