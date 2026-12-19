import { randomUUID } from 'node:crypto';
import type { Binding } from '../../platform/crypto/keyring';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import { mayActOn, type JobDefinition } from '../../platform/queue/jobs';
import { telephonyOf, type TelephonySetup } from './calls.jobs';
import { NoApiTelephony, TelephonyError } from './telephony';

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
 * The recordings of the calls (question 245; decision of 25/11/2026, question 117). Since 12/12/2026, 3CX archives them
 * itself on the SFTP server of the firm and Legarec copies nothing (the bucket `legarec-appels` is gone): once the sheet
 * of a call says that its recording was announced, the worker asks 3CX where it keeps it and notes that path, which
 * « Écouter » reads on the server. Never a recording without its announcement; nothing is deleted at 3CX nor on the
 * server. Harmless when run again: one row per call.
 */
export const recordingJobs = (setup: TelephonySetup): Record<string, JobDefinition> => ({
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
      // An announcement taken back since: the recording is never noted (question 117).
      if (!read.recordingAnnounced) throw new GiveUp('NOT_ANNOUNCED');
      if (!read.endedAt) throw new GiveUp('NOT_ENDED');
      const asApplication = await authorize(mayActOn(read.caseId));
      const done = await asApplication((tx) => tx.callRecording.findFirst({ where: { callId }, select: { id: true } }));
      // Without an extension, nothing of 3CX is the caller's.
      if (done || !read.extension) return;
      const telephony = await telephonyOf(asApplication, setup);
      if (!telephony) throw new GiveUp('NOT_CONNECTED');
      // The licence of 4 extensions (19/12/2026): no recording is looked for from Legarec.
      if (telephony instanceof NoApiTelephony) throw new GiveUp('NO_API');
      let file;
      try {
        file = await telephony.recordingFile({ extension: read.extension, numbers: read.numbers, ...recordingWindow(read.endedAt) });
      } catch (error) {
        if (error instanceof TelephonyError) throw new TryLater('TELEPHONY');
        throw error;
      }
      if (!file) {
        // 3CX writes it once the call has ended: asked again a little later, then taken as missing (voicemail, refusal).
        if (Date.now() - read.endedAt.getTime() < RECORDING_WAIT_MS) throw new TryLater('NO_RECORDING');
        return;
      }
      await asApplication((tx) =>
        tx.callRecording.create({
          data: { id: randomUUID(), callId, caseId: read.caseId, creditorId: read.creditorId, archivePath: file.path, seconds: file.seconds },
          select: { id: true },
        }),
      );
    },
  },
});
