import { formatCents } from '@legarec/contracts';
import type { Transaction } from '../platform/database/database';
import { GiveUp, TryLater } from '../platform/queue/errors';
import { mayActOn, type JobDefinition } from '../platform/queue/jobs';
import { telephonyOf, type TelephonySetup } from '../modules/calls/calls.jobs';
import { RecordingTooLong, TelephonyError } from '../modules/calls/telephony';
import { SettingValues } from '../modules/settings/values';
import type { Vault } from '../modules/vault/vault';
import { aiSettings } from './ai.jobs';
import { minimize, refusedByGuard } from './guards';
import {
  CALL_SUMMARY_SYSTEM,
  CALL_SUMMARY_VERSION,
  callSummaryInput,
  callSummaryOutput,
  type CallFacts,
  type CallProposal,
  type CallSummary,
} from './prompts/call-summary';
import { costOf, costOfSound, type AiSetup } from './provider';

/** Paramètres › Assistant IA: « Transcription et résumé des appels ». */
export const CALL_SUMMARY_SETTING = 'ia1';
const MAX_TOKENS = 900;
/** 3CX writes the recording when the call ends: after this, a recording it does not have is taken as missing. */
const RECORDING_WAIT_MS = 60_000;
/** A call lasts less than an hour: its recording started in the hour before its end. */
const CALL_MAX_MS = 60 * 60_000;

type Run = <T>(work: (tx: Transaction) => Promise<T>) => Promise<T>;
type Outcome = 'SUGGESTED' | 'REFUSED_BY_GUARD' | 'FAILED' | 'OVER_BUDGET';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

interface Read {
  caseId: string;
  creditorId: string;
  open: boolean;
  announced: boolean;
  qualified: boolean;
  endedAt: Date;
  extension: string | null;
  /** The numbers of the case and of the call: one of them is the other party. */
  numbers: string[];
  facts: Omit<CallFacts, 'transcript'>;
  /** What the case knows of the debtor and of the people to reach, and the name of the colleague: masked before anything leaves. */
  known: string[];
}

/** The words of a person's name, from three letters: masked one by one. */
const wordsOf = (name: string | null) => (name ?? '').split(/[\s,.'’-]+/u).filter((word) => word.length >= 3);

/** The call, as its author reads it, and what its case says of the debt. Null when it is unknown to them, or not over. */
async function callFacts(tx: Transaction, callId: string): Promise<Read | null> {
  const call = await tx.call.findFirst({
    where: { id: callId },
    select: { caseId: true, creditorId: true, takenBy: true, phone: true, endedAt: true, qualifiedAt: true, recordingAnnounced: true },
  });
  if (!call?.takenBy || !call.endedAt) return null;
  const colleague = await tx.user.findUnique({ where: { id: call.takenBy }, select: { extension: true, firstName: true, lastName: true } });
  const row = await tx.case.findFirst({
    where: { id: call.caseId },
    select: {
      reference: true,
      closedOn: true,
      anonymizedAt: true,
      depositedName: true,
      contactName: true,
      debtorAddress: true,
      debtor: { select: { kind: true, name: true } },
      contacts: { select: { kind: true, value: true } },
      invoices: { select: { number: true, principalCents: true, principalPaidCents: true } },
      plans: { where: { status: 'ACTIVE' }, take: 1, select: { months: true, totalCents: true } },
    },
  });
  if (!row) return null;
  const open = row.invoices.filter((invoice) => invoice.principalPaidCents < invoice.principalCents);
  const plan = row.plans[0];
  return {
    caseId: call.caseId,
    creditorId: call.creditorId,
    open: row.closedOn === null && row.anonymizedAt === null,
    announced: call.recordingAnnounced,
    qualified: call.qualifiedAt !== null,
    endedAt: call.endedAt,
    extension: colleague?.extension ?? null,
    numbers: [...row.contacts.filter((contact) => contact.kind === 'PHONE').map((contact) => contact.value), ...(call.phone ? [call.phone] : [])],
    // A call says « Monsieur Ferrand » more often than the whole name: each word of a person's name is masked too.
    known: [
      row.debtor.name,
      row.depositedName,
      row.contactName,
      ...wordsOf(row.contactName),
      ...(row.debtor.kind === 'INDIVIDUAL' ? wordsOf(row.debtor.name) : []),
      row.debtorAddress,
      colleague?.firstName,
      colleague?.lastName,
      ...row.contacts.map((contact) => contact.value),
    ].filter((value): value is string => !!value),
    facts: {
      reference: row.reference,
      debtorKind: row.debtor.kind === 'INDIVIDUAL' ? 'particulier' : 'professionnel',
      outstanding: formatCents(open.reduce((sum, invoice) => sum + invoice.principalCents - invoice.principalPaidCents, 0)),
      invoices: open.map((invoice) => ({ number: invoice.number, left: formatCents(invoice.principalCents - invoice.principalPaidCents) })),
      plan: plan ? `${plan.months} mensualités, ${formatCents(plan.totalCents)}` : null,
    },
  };
}

/** How long a WAV lasts, from its header; null when it is not one. */
export function wavSeconds(sound: Uint8Array): number | null {
  if (sound.byteLength < 44) return null;
  const view = new DataView(sound.buffer, sound.byteOffset, sound.byteLength);
  const tag = (at: number) => String.fromCharCode(...sound.subarray(at, at + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let byteRate = 0;
  for (let at = 12; at + 8 <= sound.byteLength;) {
    const size = view.getUint32(at + 4, true);
    if (tag(at) === 'fmt ' && size >= 16 && at + 20 <= sound.byteLength) byteRate = view.getUint32(at + 16, true);
    if (tag(at) === 'data') return byteRate > 0 ? Math.max(1, Math.ceil(Math.min(size, sound.byteLength - at - 8) / byteRate)) : null;
    at += 8 + size + (size % 2);
  }
  return null;
}

const identifier = (value: unknown): string => {
  if (typeof value !== 'string' || !UUID.test(value)) throw new GiveUp('NO_IDENTIFIER');
  return value;
};

/**
 * The calls (docs/ia.md, « Appels »): once a call whose recording was announced has ended, its colleague asks for its
 * summary (`POST /staff/calls/:id/ai-summary`). The worker reads the recording at 3CX, has it transcribed, and asks the
 * advanced model for the sheet; the sound and the transcription stay in memory. Kept in the journal whatever happens,
 * shown marked « Proposé par l'IA », and never applied: « Appliquer à la fiche » fills the sheet, the colleague saves it.
 */
export const callAiJobs = (setup: () => AiSetup | null, vault: Pick<Vault, 'open'>, telephony: TelephonySetup): Record<string, JobDefinition> => ({
  'call-summary': {
    from: ['STAFF'],
    // A single try with the provider: a second one would be billed again. Waiting for the recording is not a try.
    repeatable: false,
    run: async ({ payload, asAuthor, authorize }) => {
      const callId = identifier(payload.call);
      const ai = setup();
      if (!ai?.transcription || !ai.provider.transcribe) throw new GiveUp('AI_OFF');
      const read = await asAuthor((tx) => callFacts(tx, callId));
      if (!read) throw new GiveUp('UNKNOWN_CALL');
      // Closed or anonymized since: nothing leaves. Qualified since: the sheet is written, a proposal would come too late.
      if (!read.open) throw new GiveUp('CASE_CLOSED');
      if (read.qualified) throw new GiveUp('QUALIFIED');
      if (!read.announced) throw new GiveUp('NOT_ANNOUNCED');
      const asApplication = await authorize(mayActOn(read.caseId));
      await summarize({ ai, transcription: ai.transcription, vault, telephony, callId, read, author: String(payload.by ?? '') || null, asApplication });
    },
  },
});

async function summarize({
  ai,
  transcription,
  vault,
  telephony,
  callId,
  read,
  author,
  asApplication,
}: {
  ai: AiSetup;
  transcription: NonNullable<AiSetup['transcription']>;
  vault: Pick<Vault, 'open'>;
  telephony: TelephonySetup;
  callId: string;
  read: Read;
  author: string | null;
  asApplication: Run;
}): Promise<void> {
  // Already in the journal for this call: no second call.
  const done = await asApplication((tx) => tx.aiSuggestion.findFirst({ where: { callId, feature: 'CALL_SUMMARY' }, select: { id: true } }));
  if (done) return;
  const models = `${transcription.model} + ${ai.advanced}`.slice(0, 120);
  let budgetMicro = 0;
  const record = (data: { outcome: Outcome; summary: string; output?: object; inputTokens?: number; outputTokens?: number; costMicro?: number }) =>
    asApplication(async (tx) => {
      await tx.aiSuggestion.create({
        data: {
          feature: 'CALL_SUMMARY',
          caseId: read.caseId,
          creditorId: read.creditorId,
          callId,
          inputSummary: data.summary.slice(0, 300),
          model: models,
          promptVersion: CALL_SUMMARY_VERSION,
          askedBy: author,
          outcome: data.outcome,
          output: data.output,
          inputTokens: data.inputTokens ?? 0,
          outputTokens: data.outputTokens ?? 0,
          costMicro: BigInt(data.costMicro ?? 0),
        },
        select: { id: true },
      });
      // At 80 % of the budget, the Director is told, once a month.
      await tx.$executeRaw`SELECT app.ai_budget_alert(${BigInt(budgetMicro)}::bigint)`;
    });
  const state = await asApplication(async (tx) => {
    const values = await SettingValues.read(tx);
    const [spent] = await tx.$queryRaw<{ micro: bigint }[]>`SELECT app.ai_spent() AS micro`;
    const [key] = await tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.ai_key()`;
    return { settings: aiSettings(values, CALL_SUMMARY_SETTING), spent: Number(spent?.micro ?? 0n), key };
  });
  if (!state.settings.on) throw new GiveUp('AI_FEATURE_OFF');
  budgetMicro = state.settings.budgetMicro;
  // The budget is checked before each call to the provider (docs/ia.md): over it, nothing leaves until next month.
  if (state.spent >= budgetMicro) {
    await record({ outcome: 'OVER_BUDGET', summary: 'Budget du mois atteint avant la transcription' });
    return;
  }
  if (!state.key?.id || !state.key.value_cipher) throw new GiveUp('NO_KEY');
  if (!read.extension) {
    await record({ outcome: 'FAILED', summary: 'Aucun poste 3CX pour le collaborateur' });
    return;
  }
  const phone = await telephonyOf(asApplication, telephony);
  if (!phone) throw new GiveUp('NOT_CONNECTED');
  let sound;
  try {
    sound = await phone.recording({
      extension: read.extension,
      numbers: read.numbers,
      from: new Date(read.endedAt.getTime() - CALL_MAX_MS),
      to: new Date(read.endedAt.getTime() + RECORDING_WAIT_MS),
    });
  } catch (error) {
    if (error instanceof RecordingTooLong) {
      await record({ outcome: 'FAILED', summary: 'Enregistrement de plus de 25 Mo : appel trop long pour être transcrit' });
      return;
    }
    if (error instanceof TelephonyError) throw new TryLater('TELEPHONY');
    throw error;
  }
  if (!sound) {
    // 3CX writes it once the call has ended: asked again a little later, then taken as missing.
    if (Date.now() - read.endedAt.getTime() < RECORDING_WAIT_MS) throw new TryLater('NO_RECORDING');
    await record({ outcome: 'FAILED', summary: 'Aucun enregistrement de l’appel chez 3CX' });
    return;
  }
  const seconds = wavSeconds(sound);
  if (seconds === null) {
    await record({ outcome: 'FAILED', summary: 'Enregistrement illisible (WAV attendu)' });
    return;
  }
  const key = vault.open(state.key.id, state.key.value_cipher);
  const soundMicro = costOfSound(transcription.perMinute, seconds);
  let transcript: string;
  try {
    // The sound is sent once, and kept nowhere.
    transcript = (await ai.provider.transcribe!({ model: transcription.model, audio: sound }, key)).trim();
  } catch {
    // The provider may have billed it all the same: counted at what the sound costs.
    await record({ outcome: 'FAILED', summary: `Appel de ${seconds} s : transcription en échec`, costMicro: soundMicro });
    return;
  }
  if (!transcript) {
    await record({ outcome: 'FAILED', summary: `Appel de ${seconds} s : rien d’audible`, costMicro: soundMicro });
    return;
  }
  // The budget again, before the second call: the transcription is paid.
  if (state.spent + soundMicro >= budgetMicro) {
    await record({ outcome: 'OVER_BUDGET', summary: `Appel de ${seconds} s transcrit, budget du mois atteint ensuite`, costMicro: soundMicro });
    return;
  }
  const user = minimize(callSummaryInput({ ...read.facts, transcript }), read.known);
  // What was sent, in short: counts, never the text.
  const summary = `Appel de ${seconds} s, transcription de ${transcript.length} caractères, ${read.facts.invoices.length} factures ouvertes, ${user.length} caractères envoyés`;
  let completion;
  try {
    completion = await ai.provider.complete({ model: ai.advanced, system: CALL_SUMMARY_SYSTEM, user, maxTokens: MAX_TOKENS }, key);
  } catch {
    const estimate = { inputTokens: Math.ceil((CALL_SUMMARY_SYSTEM.length + user.length) / 3), outputTokens: MAX_TOKENS };
    await record({ outcome: 'FAILED', summary, ...estimate, costMicro: soundMicro + costOf(ai.price, { text: '', ...estimate }) });
    return;
  }
  const cost = { inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, costMicro: soundMicro + costOf(ai.price, completion) };
  let answer: CallSummary | null;
  try {
    const parsed = callSummaryOutput.safeParse(JSON.parse(completion.text));
    answer = parsed.success ? parsed.data : null;
  } catch {
    answer = null;
  }
  if (!answer) {
    await record({ outcome: 'FAILED', summary, ...cost });
    return;
  }
  if (refusedByGuard([answer.summary, ...answer.facts.map((fact) => fact.v), ...answer.chips, ...answer.lines.map((line) => line.text)])) {
    await record({ outcome: 'REFUSED_BY_GUARD', summary, ...cost });
    return;
  }
  // Only the invoices of the case, as it numbers them; an amount in cents.
  const numbers = new Set(read.facts.invoices.map((invoice) => invoice.number));
  const proposal: CallProposal = {
    ...answer,
    amount: answer.amount === null ? null : Math.round(answer.amount * 100),
    invoices: [...new Set(answer.invoices)].filter((number) => numbers.has(number)),
  };
  await record({ outcome: 'SUGGESTED', summary, output: proposal, ...cost });
}
