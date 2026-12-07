import { randomUUID } from 'node:crypto';
import type { Binding } from '../../platform/crypto/keyring';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition } from '../../platform/queue/jobs';
import type { Storage } from '../../platform/storage/storage';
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
/**
 * The recordings kept, all together, at most (question 383): 10 GB, a tenth of the disk of the server, as long as the
 * bucket `legarec-enregistrements` is not there. Beyond it, a recording is not copied and stays at 3CX, which keeps it a
 * few days: the disk never fills up because of them.
 */
export const RECORDINGS_MAX_BYTES = 10 * 1024 ** 3;
/** The file is encrypted with a key of the vault bound to its row: copied under another row, it no longer opens. */
export const recordingBinding = (id: string): Binding => ({ table: 'call_recordings', id, column: 'storage_key' });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/**
 * The recordings of the calls (question 245; decision of 25/11/2026, question 117): once the sheet of a call says that its
 * recording was announced, the worker reads it at 3CX (as the summary of the call does), encrypts it with the vault and
 * puts it in the storage of the files, then writes its row. Never a recording without its announcement; nothing is
 * deleted at 3CX, which keeps its copy only a few days (decision of 26/11/2026). Harmless when run again: one row per call.
 */
export const recordingJobs = (setup: TelephonySetup, storage: Pick<Storage, 'put' | 'remove'>): Record<string, JobDefinition> => ({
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
      const kept = await asApplication((tx) => tx.callRecording.aggregate({ _sum: { sizeBytes: true } }));
      if ((kept._sum.sizeBytes ?? 0) + sound.byteLength > RECORDINGS_MAX_BYTES) throw new GiveUp('RECORDINGS_FULL');
      const id = randomUUID();
      const stored = await storage.put(setup.vault.sealBytesFor(recordingBinding(id), sound));
      try {
        await asApplication((tx) =>
          tx.callRecording.create({
            data: { id, callId, caseId: read.caseId, creditorId: read.creditorId, storageKey: stored.key, sizeBytes: stored.size, seconds },
            select: { id: true },
          }),
        );
      } catch (error) {
        // Another run wrote it first, or the case was forgotten meanwhile: this file has no row.
        await storage.remove(stored.key);
        throw error;
      }
    },
  },
});
