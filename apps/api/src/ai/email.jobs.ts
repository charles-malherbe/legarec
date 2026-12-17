import { formatCents } from '@legarec/contracts';
import type { Transaction } from '../platform/database/database';
import { GiveUp } from '../platform/queue/errors';
import { mayActOn, type JobDefinition } from '../platform/queue/jobs';
import { SettingValues } from '../modules/settings/values';
import type { Vault } from '../modules/vault/vault';
import { aiSettings } from './ai.jobs';
import { withoutCodes } from '../modules/debtor-access/code-out';
import { minimize, refusedByGuard } from './guards';
import { EMAIL_DRAFT_SYSTEM, EMAIL_DRAFT_VERSION, emailDraftInput, emailDraftOutput } from './prompts/email-draft';
import { EMAIL_TRIAGE_SYSTEM, EMAIL_TRIAGE_VERSION, emailTriageInput, emailTriageOutput, type EmailFacts } from './prompts/email-triage';
import { costOf, type AiSetup } from './provider';

/** Paramètres › Assistant IA: « Tri et analyse des e-mails » and « Brouillons de réponse ». */
export const EMAIL_TRIAGE_SETTING = 'ia2';
export const EMAIL_DRAFT_SETTING = 'ia3';

type Run = <T>(work: (tx: Transaction) => Promise<T>) => Promise<T>;
type Outcome = 'SUGGESTED' | 'REFUSED_BY_GUARD' | 'FAILED' | 'OVER_BUDGET';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** What the assistant is asked with, of a message received, and what its answer must be (an e-mail sorted or answered, an SMS answered). */
export interface Kind<F> {
  feature: 'EMAIL_TRIAGE' | 'EMAIL_DRAFT' | 'SMS_DRAFT';
  setting: string;
  version: string;
  system: string;
  input: (facts: F) => string;
  model: (ai: AiSetup) => string;
  maxTokens: number;
  /** The answer, checked: what is kept, and the texts the guards read. Null: not what was asked. */
  read: (answer: unknown) => { output: object; texts: string[] } | null;
  /** The message and what its case says of the debt; null when unknown to whoever reads, or without a case. */
  facts: (tx: Transaction, exchangeId: string) => Promise<Read<F> | null>;
  /** What was sent, in short, for the journal: counts, never the text. */
  summary: (facts: F, sent: number) => string;
  /** A draft is asked again until one is proposed; a sorting is made once, whatever its outcome. */
  untilProposed: boolean;
  /**
   * The access codes the message may hold (an SMS): taken out of what leaves, and an answer that holds one, or anything
   * like one after the word « code », refused by the guards. Read with the rights of the application.
   */
  codes?: (tx: Transaction, read: Read<F>, exchangeId: string) => Promise<string[]>;
}
/** The sorting: the fast model (docs/ia.md), at the arrival of the message. */
const TRIAGE: Kind<EmailFacts> = {
  feature: 'EMAIL_TRIAGE',
  setting: EMAIL_TRIAGE_SETTING,
  version: EMAIL_TRIAGE_VERSION,
  system: EMAIL_TRIAGE_SYSTEM,
  input: emailTriageInput,
  model: (ai) => ai.fast,
  maxTokens: 600,
  read: (answer) => {
    const parsed = emailTriageOutput.safeParse(answer);
    return parsed.success ? { output: parsed.data, texts: [parsed.data.summary, ...parsed.data.facts.map((fact) => fact.v)] } : null;
  },
  facts: messageFacts,
  summary: emailSummary,
  untilProposed: false,
};
/** The draft: the advanced model, when a colleague asks for it. */
const DRAFT: Kind<EmailFacts> = {
  feature: 'EMAIL_DRAFT',
  setting: EMAIL_DRAFT_SETTING,
  version: EMAIL_DRAFT_VERSION,
  system: EMAIL_DRAFT_SYSTEM,
  input: emailDraftInput,
  model: (ai) => ai.advanced,
  maxTokens: 800,
  read: (answer) => {
    const parsed = emailDraftOutput.safeParse(answer);
    return parsed.success ? { output: parsed.data, texts: [parsed.data.text] } : null;
  },
  facts: messageFacts,
  summary: emailSummary,
  untilProposed: true,
};

export interface Read<F> {
  caseId: string;
  creditorId: string;
  open: boolean;
  facts: F;
  /** What the case and the conversation know of the debtor and of the sender: masked before anything leaves. */
  known: string[];
}
/** What a case says of its debt, for the assistant: never a name nor a contact detail, which go to `known`, masked. */
export interface Debt {
  reference: string;
  debtorKind: 'particulier' | 'professionnel';
  outstanding: string;
  invoices: { number: string; left: string }[];
  plan: string | null;
}

/** The debt of a case, whether it is still open, and what it knows of the debtor (to be masked). Null when unread. */
export async function debtOf(tx: Transaction, caseId: string): Promise<{ debt: Debt; open: boolean; known: string[] } | null> {
  const row = await tx.case.findFirst({
    where: { id: caseId },
    select: {
      reference: true,
      closedOn: true,
      anonymizedAt: true,
      depositedName: true,
      contactName: true,
      debtorAddress: true,
      debtor: { select: { kind: true, name: true } },
      contacts: { select: { value: true } },
      invoices: { select: { number: true, principalCents: true, principalPaidCents: true } },
      plans: { where: { status: { in: ['ACTIVE', 'DEFAULT'] } }, take: 1, select: { months: true, totalCents: true } },
    },
  });
  if (!row) return null;
  const open = row.invoices.filter((invoice) => invoice.principalPaidCents < invoice.principalCents);
  const plan = row.plans[0];
  return {
    open: row.closedOn === null && row.anonymizedAt === null,
    known: [row.debtor.name, row.depositedName, row.contactName, row.debtorAddress, ...row.contacts.map((contact) => contact.value)].filter(
      (value): value is string => !!value,
    ),
    debt: {
      reference: row.reference,
      debtorKind: row.debtor.kind === 'INDIVIDUAL' ? 'particulier' : 'professionnel',
      outstanding: formatCents(open.reduce((sum, invoice) => sum + invoice.principalCents - invoice.principalPaidCents, 0)),
      invoices: open.map((invoice) => ({ number: invoice.number, left: formatCents(invoice.principalCents - invoice.principalPaidCents) })),
      plan: plan ? `${plan.months} mensualités, ${formatCents(plan.totalCents)}` : null,
    },
  };
}

/**
 * The last message received and what its case says of the debt: never the name of the debtor, nor a contact detail (masked),
 * nor anything of another case. Null when the message is unknown to whoever reads, or has no case.
 */
async function messageFacts(tx: Transaction, exchangeId: string): Promise<Read<EmailFacts> | null> {
  const message = await tx.exchange.findFirst({
    where: { id: exchangeId, direction: 'IN', channel: 'EMAIL' },
    select: { caseId: true, creditorId: true, subject: true, text: true, counterpart: true, conversation: { select: { counterpartName: true } } },
  });
  if (!message?.caseId || !message.creditorId) return null;
  const found = await debtOf(tx, message.caseId);
  if (!found) return null;
  return {
    caseId: message.caseId,
    creditorId: message.creditorId,
    open: found.open,
    known: [...found.known, message.conversation.counterpartName, message.counterpart].filter((value): value is string => !!value),
    facts: { subject: message.subject, text: message.text, ...found.debt },
  };
}
function emailSummary(facts: EmailFacts, sent: number): string {
  return `Message de ${facts.text.length} caractères, ${facts.invoices.length} factures ouvertes, ${sent} caractères envoyés`;
}

export const identifier = (value: unknown): string => {
  if (typeof value !== 'string' || !UUID.test(value)) throw new GiveUp('NO_IDENTIFIER');
  return value;
};

/**
 * The e-mails received (docs/ia.md, « E-mails »): the sorting of the last message of a conversation with a case, queued by
 * the application (`sweepIncomingEmails`); the draft of an answer, asked by a colleague who acts on its case. Both are kept
 * in the journal whatever happens, shown marked « Proposé par l'IA », and never applied: the category stays the one the
 * team chooses, the draft is inserted by a click, read, completed and sent by a colleague.
 */
export const emailAiJobs = (setup: () => AiSetup | null, vault: Pick<Vault, 'open'>): Record<string, JobDefinition> => ({
  'email-triage': {
    from: ['SYSTEM'],
    // A single try: a second one would be billed again, and the first one might already be.
    repeatable: false,
    run: async ({ payload, authorize }) => {
      const exchange = identifier(payload.exchange);
      const ai = setup();
      if (!ai) throw new GiveUp('AI_OFF');
      // No author: the rights of the application, which reads every case; the same facts and the same masks.
      const asApplication = await authorize(() => Promise.resolve(true));
      await ask(TRIAGE, { ai, vault, exchange, author: null, read: asApplication, asApplication });
    },
  },
  'email-draft': {
    from: ['STAFF'],
    repeatable: false,
    run: async ({ payload, asAuthor, authorize }) => {
      const exchange = identifier(payload.exchange);
      const ai = setup();
      if (!ai) throw new GiveUp('AI_OFF');
      // The case of the message, as its author reads it; acting on it is checked again before anything leaves.
      const caseId = await asAuthor(async (tx) => (await tx.exchange.findFirst({ where: { id: exchange }, select: { caseId: true } }))?.caseId);
      if (!caseId) throw new GiveUp('UNKNOWN_MESSAGE');
      const asApplication = await authorize(mayActOn(caseId));
      await ask(DRAFT, { ai, vault, exchange, author: String(payload.by ?? '') || null, read: asAuthor, asApplication });
    },
  },
});

/** One sorting or one draft: read, cached, checked against the budget, asked, checked against the guards, written in the journal. */
export async function ask<F>(
  kind: Kind<F>,
  {
    ai,
    vault,
    exchange,
    author,
    read: readWith,
    asApplication,
  }: { ai: AiSetup; vault: Pick<Vault, 'open'>; exchange: string; author: string | null; read: Run; asApplication: Run },
): Promise<void> {
  const read = await readWith((tx) => kind.facts(tx, exchange));
  if (!read) throw new GiveUp('UNKNOWN_MESSAGE');
  // Closed or anonymized since: nothing leaves.
  if (!read.open) throw new GiveUp('CASE_CLOSED');
  // Already there for this message: no second call (a sorting is made once; a draft until one is proposed).
  const done = await asApplication((tx) =>
    tx.aiSuggestion.findFirst({
      where: { exchangeId: exchange, feature: kind.feature, ...(kind.untilProposed ? { outcome: 'SUGGESTED' } : {}) },
      select: { id: true },
    }),
  );
  if (done) return;
  const codes = kind.codes ? await asApplication((tx) => kind.codes!(tx, read, exchange)) : null;
  const masked = minimize(kind.input(read.facts), read.known);
  // The access codes of the debtor never leave, nor anything that looks like one after the word « code ».
  const user = codes ? withoutCodes(masked, codes) : masked;
  // What was sent, in short: counts, never the text.
  const summary = kind.summary(read.facts, user.length);
  let budgetMicro = 0;
  const record = (data: { outcome: Outcome; output?: object; inputTokens?: number; outputTokens?: number; costMicro?: number }) =>
    asApplication(async (tx) => {
      await tx.aiSuggestion.create({
        data: {
          feature: kind.feature,
          caseId: read.caseId,
          creditorId: read.creditorId,
          exchangeId: exchange,
          inputSummary: summary,
          model: kind.model(ai),
          promptVersion: kind.version,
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
    return { settings: aiSettings(values, kind.setting), spent: Number(spent?.micro ?? 0n), key };
  });
  if (!state.settings.on) throw new GiveUp('AI_FEATURE_OFF');
  budgetMicro = state.settings.budgetMicro;
  // The budget is checked before the call (docs/ia.md): over it, nothing leaves until next month.
  if (state.spent >= state.settings.budgetMicro) {
    await record({ outcome: 'OVER_BUDGET' });
    return;
  }
  if (!state.key?.id || !state.key.value_cipher) throw new GiveUp('NO_KEY');
  const key = vault.open(state.key.id, state.key.value_cipher);
  const model = kind.model(ai);
  let completion;
  try {
    completion = await ai.provider.complete({ model, system: kind.system, user, maxTokens: kind.maxTokens }, key);
  } catch {
    // The provider may have billed it all the same: counted at the most it could cost.
    const estimate = { inputTokens: Math.ceil((kind.system.length + user.length) / 3), outputTokens: kind.maxTokens };
    await record({ outcome: 'FAILED', ...estimate, costMicro: costOf(ai.price, { text: '', ...estimate }) });
    return;
  }
  const cost = { inputTokens: completion.inputTokens, outputTokens: completion.outputTokens, costMicro: costOf(ai.price, completion) };
  let answer;
  try {
    answer = kind.read(JSON.parse(completion.text));
  } catch {
    answer = null;
  }
  if (!answer) {
    await record({ outcome: 'FAILED', ...cost });
    return;
  }
  // An access code in a proposal is refused, as any other guard: the code leaves only by its own sending.
  if (refusedByGuard(answer.texts) || (codes && answer.texts.some((text) => withoutCodes(text, codes) !== text))) {
    await record({ outcome: 'REFUSED_BY_GUARD', ...cost });
    return;
  }
  await record({ outcome: 'SUGGESTED', output: answer.output, ...cost });
}

/** Older than this, a message is no longer sorted: switched on later, the assistant does not go back over the mailbox. */
const RECENT_HOURS = 48;
const AT_ONCE = 20;

/**
 * Run by the clock in the queue `ai`, with the summaries of the cases: queues the sorting of each message received in the
 * last two days that is the last of its conversation, has an open case, and has not been sorted (question 370: a message
 * without a case is never sent). Nothing is queued when the AI is off, `ia2` off, no key, or the budget of the month spent.
 * Returns how many were queued.
 */
export async function sweepIncomingEmails(setup: () => AiSetup | null, run: Run): Promise<number> {
  if (!setup()) return 0;
  return run(async (tx) => {
    // Two workers at once queue nothing twice.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('ai-email-triage', 0))`;
    const settings = aiSettings(await SettingValues.read(tx), EMAIL_TRIAGE_SETTING);
    if (!settings.on) return 0;
    const [spent] = await tx.$queryRaw<{ micro: bigint }[]>`SELECT app.ai_spent() AS micro`;
    if (Number(spent?.micro ?? 0n) >= settings.budgetMicro) return 0;
    // Without a key, every task would end without a call.
    const [key] = await tx.$queryRaw<{ id: string | null }[]>`SELECT id FROM app.ai_key()`;
    if (!key?.id) return 0;
    const due = await tx.$queryRaw<{ id: string }[]>`
      SELECT e.id::text AS id
      FROM exchanges e
      JOIN conversations v ON v.id = e.conversation_id
      JOIN cases c ON c.id = e.case_id
      WHERE e.direction = 'IN' AND e.channel = 'EMAIL' AND e.occurred_at > now() - make_interval(hours => ${RECENT_HOURS})
        -- A message that did not reach its address is told by its sender, never by the assistant.
        AND v.category <> 'BOUNCE'
        AND c.closed_on IS NULL AND c.anonymized_at IS NULL
        -- The last message received of its conversation: the one the page shows.
        AND NOT EXISTS (
          SELECT 1 FROM exchanges x
          WHERE x.conversation_id = e.conversation_id AND x.direction = 'IN' AND (x.occurred_at, x.id) > (e.occurred_at, e.id)
        )
        AND NOT EXISTS (SELECT 1 FROM ai_suggestions s WHERE s.exchange_id = e.id AND s.feature = 'EMAIL_TRIAGE')
        AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.queue = 'ai' AND o.name = 'email-triage' AND o.payload ->> 'exchange' = e.id::text)
      ORDER BY e.occurred_at, e.id
      LIMIT ${AT_ONCE}`;
    for (const { id } of due) await tx.$queryRaw`SELECT app.enqueue('ai', 'email-triage', ${JSON.stringify({ exchange: id })}::jsonb, NULL, NULL::timestamptz)`;
    return due.length;
  });
}
