import { CALL_OUTCOMES, formatCents, type CallOutcome, type Exchange } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';
import { dayOf, longDay } from '../../platform/format';

const LABELS = Object.fromEntries(CALL_OUTCOMES.map((item) => [item.code, item.label])) as Record<CallOutcome, string>;
/** What a sheet answers when nobody was reached (the mock-up: « Appel sans réponse »). */
const UNREACHED: ReadonlySet<CallOutcome> = new Set(['ABSENT', 'NO_ANSWER', 'WRONG_NUMBER']);
const METHODS: Record<string, string> = { TRANSFER: 'par virement', CHEQUE: 'par chèque' };
const short = (date: Date) => `${dayOf(date).slice(8, 10)}/${dayOf(date).slice(5, 7)}`;
/** « 18 600 € », « 1 250.50 € »: written as every amount (decimal point since 13/12/2026). */
const euros = (cents: bigint) => formatCents(Number(cents));

/** « 4 min 32 », « 45 s »: from the start of the call to its end, or nothing while it lasts. */
export function durationOf(startedAt: Date, endedAt: Date | null): string | null {
  if (!endedAt) return null;
  const seconds = Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')}`;
}

export interface RecapCall {
  id: string;
  direction: 'OUTBOUND' | 'INBOUND';
  startedAt: Date;
  answeredAt: Date | null;
  endedAt: Date | null;
  outcome: CallOutcome | null;
  interlocutor: string | null;
  promiseCents: bigint | null;
  promiseOn: Date | null;
  promiseMethod: string | null;
  planMonths: number | null;
  recall: string | null;
  recallReminderId: string | null;
}
/** The callback a sheet planned in the agenda, while it is there. */
export interface PlannedCallback {
  dueOn: Date;
  dueTime: string | null;
  doneAt: Date | null;
}

/** What the call gave and what follows, in a sentence: the result qualified, then what was planned. */
export function recapText(call: RecapCall, callback: PlannedCallback | null): string {
  if (!call.outcome) {
    if (call.direction === 'INBOUND' && !call.answeredAt) return 'Appel manqué, à rappeler.';
    return 'Fiche d’appel non remplie.';
  }
  const parts: string[] = [];
  if (call.outcome === 'PROMISE_TO_PAY' && call.promiseCents !== null && call.promiseOn) {
    const method = call.promiseMethod ? ` ${METHODS[call.promiseMethod] ?? ''}`.trimEnd() : '';
    parts.push(`Promesse de paiement de ${euros(call.promiseCents)} pour le ${short(call.promiseOn)}${method}`);
  } else if (call.outcome === 'PAYMENT_PLAN' && call.planMonths) {
    parts.push(`Demande d’échéancier sur ${call.planMonths} mois`);
  } else parts.push(LABELS[call.outcome]);
  if (call.interlocutor?.trim() && !UNREACHED.has(call.outcome)) parts.push(`avec ${call.interlocutor.trim()}`);
  let text = `${parts.join(' ')}.`;
  if (call.outcome === 'CALLBACK') {
    if (callback && !callback.doneAt) text += ` Rappel prévu le ${short(callback.dueOn)}${callback.dueTime ? ` à ${callback.dueTime.slice(0, 5)}` : ''}.`;
    else if (call.recall === 'custom') text += ' Date du rappel à choisir dans l’agenda.';
  }
  return text;
}

/** « Appel sortant · 4 min 32 », « Appel sans réponse », « Appel manqué ». */
export function recapTitle(call: RecapCall): string {
  if (call.outcome && UNREACHED.has(call.outcome)) return 'Appel sans réponse';
  if (call.direction === 'INBOUND' && !call.answeredAt && !call.outcome) return 'Appel manqué';
  const duration = durationOf(call.answeredAt ?? call.startedAt, call.endedAt);
  const kind = call.direction === 'INBOUND' ? 'Appel entrant' : 'Appel sortant';
  return duration ? `${kind} · ${duration}` : kind;
}

/**
 * The calls of a case as lines of « Échanges avec le débiteur »: the result qualified, the duration and what follows
 * (lot T). Whoever reads the case reads its calls (row security of `calls`); the notes of the sheet stay on the call.
 * `listen`: the reader may listen to the recordings (the Director and the manager, as `GET /staff/calls/recordings/:id`):
 * each call whose recording is kept says so (question 385), and whose transcription is kept (question 396).
 */
export async function callExchanges(tx: Transaction, caseId: string, take: number, listen = false): Promise<(Exchange & { at: Date })[]> {
  const calls = await tx.call.findMany({
    where: { caseId },
    orderBy: { startedAt: 'desc' },
    take,
    select: {
      id: true,
      direction: true,
      startedAt: true,
      answeredAt: true,
      endedAt: true,
      outcome: true,
      interlocutor: true,
      promiseCents: true,
      promiseOn: true,
      promiseMethod: true,
      planMonths: true,
      recall: true,
      recallReminderId: true,
    },
  });
  const kept = new Set(
    listen && calls.length
      ? (await tx.callRecording.findMany({ where: { callId: { in: calls.map((call) => call.id) } }, select: { callId: true } })).map((row) => row.callId)
      : [],
  );
  const transcribed = new Set(
    listen && calls.length
      ? (await tx.callTranscript.findMany({ where: { callId: { in: calls.map((call) => call.id) } }, select: { callId: true } })).map((row) => row.callId)
      : [],
  );
  const planned = calls.flatMap((call) => (call.recallReminderId ? [call.recallReminderId] : []));
  const callbacks = new Map(
    planned.length
      ? (await tx.plannedReminder.findMany({ where: { id: { in: planned } }, select: { id: true, dueOn: true, dueTime: true, doneAt: true } })).map((item) => [
          item.id,
          item,
        ])
      : [],
  );
  return calls.map((call) => ({
    id: call.id,
    channel: 'CALL' as const,
    title: recapTitle(call),
    text: recapText(call, call.recallReminderId ? (callbacks.get(call.recallReminderId) ?? null) : null),
    when: longDay(call.startedAt),
    delivery: null,
    acknowledgmentId: null,
    verified: true,
    ...(listen ? { recording: kept.has(call.id), transcript: transcribed.has(call.id) } : {}),
    at: call.startedAt,
  }));
}
