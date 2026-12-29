import { withCentsMark } from '@legarec/contracts';
import { CALL_SUMMARY_SYSTEM } from './prompts/call-summary';
import { CASE_NOTE_SYSTEM } from './prompts/case-note';
import { CREDITOR_REQUEST_SYSTEM } from './prompts/creditor-request';
import { EMAIL_DRAFT_SYSTEM } from './prompts/email-draft';
import { SMS_DRAFT_SYSTEM } from './prompts/sms-draft';
import { EMAIL_SUBJECT_SYSTEM } from './prompts/email-subject';
import { EMAIL_TRIAGE_SYSTEM } from './prompts/email-triage';

export interface Completion {
  text: string;
  inputTokens: number;
  outputTokens: number;
}
export interface CompletionRequest {
  model: string;
  system: string;
  user: string;
  maxTokens: number;
}
export interface TranscriptionRequest {
  model: string;
  /** The sound of a call, WAV: kept in memory only, never written. */
  audio: Uint8Array;
}
/** The single interface of the providers (docs/ia.md): the rest of the API knows none of them. */
export interface AiProvider {
  complete(request: CompletionRequest, key: string): Promise<Completion>;
  /** The words of a recording, in French; absent when the provider does not transcribe (Anthropic). */
  transcribe?(request: TranscriptionRequest, key: string): Promise<string>;
}
export class ProviderError extends Error {
  override readonly name = 'ProviderError';
}

const TIMEOUT_MS = 60_000;
/** A call of half an hour takes the transcription longer than a text. */
const TRANSCRIPTION_TIMEOUT_MS = 180_000;
/** The longest transcription kept in memory: half an hour of speech is about 30 000 characters. */
export const TRANSCRIPT_MAX = 60_000;
async function post(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // A redirection would carry the key elsewhere.
    redirect: 'error',
  });
  // Neither the body nor the key is ever quoted: only the status.
  if (!response.ok) throw new ProviderError(`status ${response.status}`);
  return response.json();
}

export class AnthropicProvider implements AiProvider {
  async complete({ model, system, user, maxTokens }: CompletionRequest, key: string): Promise<Completion> {
    const answer = (await post(
      'https://api.anthropic.com/v1/messages',
      { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      {
        model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: 'user', content: user }],
      },
    )) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    return {
      text: (answer.content ?? [])
        .filter((part) => part.type === 'text')
        .map((part) => part.text ?? '')
        .join(''),
      inputTokens: answer.usage?.input_tokens ?? 0,
      outputTokens: answer.usage?.output_tokens ?? 0,
    };
  }
}

export class OpenAiCompatibleProvider implements AiProvider {
  constructor(private readonly base: string) {}

  private url(path: string): string {
    return new URL(path, this.base.endsWith('/') ? this.base : `${this.base}/`).toString();
  }

  /** `audio/transcriptions` of the same address and key (OVHcloud AI Endpoints: Whisper large-v3, decision of 26/11/2026). */
  async transcribe({ model, audio }: TranscriptionRequest, key: string): Promise<string> {
    const form = new FormData();
    // A name that says nothing of the call: the provider reads the kind of sound from it.
    form.append('file', new Blob([audio.slice()], { type: 'audio/wav' }), 'appel.wav');
    form.append('model', model);
    form.append('language', 'fr');
    form.append('response_format', 'json');
    const response = await fetch(this.url('audio/transcriptions'), {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(TRANSCRIPTION_TIMEOUT_MS),
      // A redirection would carry the key, and the call, elsewhere.
      redirect: 'error',
    });
    if (!response.ok) throw new ProviderError(`status ${response.status}`);
    const answer = (await response.json()) as { text?: unknown };
    if (typeof answer.text !== 'string') throw new ProviderError('no text');
    return answer.text.slice(0, TRANSCRIPT_MAX);
  }

  async complete({ model, system, user, maxTokens }: CompletionRequest, key: string): Promise<Completion> {
    const answer = (await post(
      this.url('chat/completions'),
      { authorization: `Bearer ${key}` },
      {
        model,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      },
    )) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    return {
      text: answer.choices?.[0]?.message?.content ?? '',
      inputTokens: answer.usage?.prompt_tokens ?? 0,
      outputTokens: answer.usage?.completion_tokens ?? 0,
    };
  }
}

/** Development and tests: answers from what it was given, without any network. */
export class SimulatedProvider implements AiProvider {
  constructor(
    private readonly answer: (request: CompletionRequest) => string,
    private readonly heard: (request: TranscriptionRequest) => string = () => SIMULATED_TRANSCRIPT,
  ) {}

  async complete(request: CompletionRequest): Promise<Completion> {
    return { text: this.answer(request), inputTokens: Math.ceil(request.user.length / 4), outputTokens: 120 };
  }

  async transcribe(request: TranscriptionRequest): Promise<string> {
    return this.heard(request);
  }
}

/** What the simulated provider hears in any recording: a call of the demonstration, without a name. */
const SIMULATED_TRANSCRIPT =
  'Bonjour, je vous appelle au sujet de vos factures en attente. Oui, je sais, nous avons eu du retard. ' +
  'Je peux faire un virement de 1 000 euros vendredi, pour le reste il me faudrait un échéancier.';

/**
 * Development without a provider: an answer that says it is simulated, for a comment of a report, the sorting or the
 * draft of an e-mail or of an SMS, the sheet of a call, or the summary of a case.
 */
const SIMULATED = 'simulé en développement : aucun fournisseur d’IA n’est appelé.';
const simulatedAnswer = (request: CompletionRequest) => {
  if (request.system.includes('<rapport>')) return JSON.stringify({ paragraphs: [`Commentaire ${SIMULATED}`] });
  if (request.system === EMAIL_TRIAGE_SYSTEM) return JSON.stringify({ category: 'OTHER', summary: `Tri ${SIMULATED}`, facts: [], actions: [] });
  if (request.system === EMAIL_DRAFT_SYSTEM) return JSON.stringify({ text: `Bonjour,\n\nBrouillon ${SIMULATED}` });
  if (request.system === EMAIL_SUBJECT_SYSTEM) return JSON.stringify({ text: 'Votre dossier (exemple)' });
  if (request.system === CASE_NOTE_SYSTEM) return JSON.stringify({ text: `Résumé ${SIMULATED}` });
  if (request.system === CREDITOR_REQUEST_SYSTEM) return JSON.stringify({ text: `Bonjour,\n\nBrouillon ${SIMULATED}\n\nMerci d’avance.` });
  if (request.system === SMS_DRAFT_SYSTEM)
    return JSON.stringify({ text: "Bonjour, merci pour votre message. Brouillon SMS simulé : aucun fournisseur d'IA appelé." });
  if (request.system === CALL_SUMMARY_SYSTEM)
    return JSON.stringify({
      summary: `Résumé ${SIMULATED}`,
      outcome: 'PAYMENT_PLAN',
      amount: null,
      date: null,
      invoices: [],
      facts: [{ k: 'Résultat', v: 'Demande d’échéancier' }],
      chips: ['Échéancier demandé'],
      lines: [
        { who: 'COLLABORATEUR', text: 'Je vous appelle au sujet de vos factures en attente.' },
        { who: 'INTERLOCUTEUR', text: 'Pour le reste il me faudrait un échéancier.' },
      ],
    });
  return simulatedSummary();
};
const simulatedSummary = () =>
  JSON.stringify({
    lines: ['Situation', 'Promesses', 'Dernier contact', 'Blocage', 'Suggestion'].map((k) => ({
      k,
      v: 'Synthèse simulée en développement : aucun fournisseur d’IA n’est appelé.',
    })),
  });

/**
 * The amounts of a proposal written as the firm writes them (« Séparateur des centimes », 14/12/2026): the instructions ask
 * for the point, the comma of the firm is put back before anyone reads the text.
 */
function firmAmounts(provider: AiProvider): AiProvider {
  return {
    complete: async (request, key) => {
      const done = await provider.complete(request, key);
      return { ...done, text: withCentsMark(done.text) };
    },
    ...(provider.transcribe ? { transcribe: (request: TranscriptionRequest, key: string) => provider.transcribe!(request, key) } : {}),
  };
}

export interface AiSetup {
  provider: AiProvider;
  advanced: string;
  fast: string;
  /** Euros per million tokens. */
  price: { input: number; output: number };
  /** The transcription of the calls: null without its model, its price, or a provider that transcribes. */
  transcription: { model: string; perMinute: number } | null;
}
/**
 * What the AI runs with, typed in Paramètres techniques › Assistant IA (07/12/2026), by the names of the variables of the
 * server they replace (services.ts). Every value must be there, the switch first.
 */
export interface AiConfig {
  NODE_ENV: string;
  AI_ENABLED?: 'true' | undefined;
  IA_MODELE_RAPIDE?: string | undefined;
  IA_MODELE_AVANCE?: string | undefined;
  AI_PROVIDER?: 'anthropic' | 'openai-compatible' | 'simulated' | undefined;
  AI_BASE_URL?: string | undefined;
  /** Euros per million tokens, sent and received. */
  AI_PRICE_INPUT?: number | undefined;
  AI_PRICE_OUTPUT?: number | undefined;
  AI_TRANSCRIPTION_MODEL?: string | undefined;
  /** Euros per minute of sound. */
  AI_PRICE_TRANSCRIPTION?: number | undefined;
}
/** Null, the AI is off: every value must be there, the switch of the server first. */
export function aiSetup(config: AiConfig, simulated?: SimulatedProvider): AiSetup | null {
  const { AI_ENABLED, IA_MODELE_RAPIDE, IA_MODELE_AVANCE, AI_PROVIDER, AI_BASE_URL, AI_PRICE_INPUT, AI_PRICE_OUTPUT } = config;
  if (AI_ENABLED !== 'true' || !IA_MODELE_AVANCE || !IA_MODELE_RAPIDE || !AI_PROVIDER || AI_PRICE_INPUT === undefined || AI_PRICE_OUTPUT === undefined)
    return null;
  const provider: AiProvider | null =
    AI_PROVIDER === 'anthropic'
      ? new AnthropicProvider()
      : AI_PROVIDER === 'openai-compatible'
        ? AI_BASE_URL?.startsWith('https://')
          ? new OpenAiCompatibleProvider(AI_BASE_URL)
          : null
        : config.NODE_ENV === 'production'
          ? null
          : (simulated ?? new SimulatedProvider(simulatedAnswer));
  if (!provider) return null;
  const { AI_TRANSCRIPTION_MODEL, AI_PRICE_TRANSCRIPTION } = config;
  return {
    provider: firmAmounts(provider),
    advanced: IA_MODELE_AVANCE,
    fast: IA_MODELE_RAPIDE,
    price: { input: AI_PRICE_INPUT, output: AI_PRICE_OUTPUT },
    transcription:
      AI_TRANSCRIPTION_MODEL && AI_PRICE_TRANSCRIPTION !== undefined && provider.transcribe
        ? { model: AI_TRANSCRIPTION_MODEL, perMinute: AI_PRICE_TRANSCRIPTION }
        : null,
  };
}

/** In millionths of a euro. */
export const costOf = (price: AiSetup['price'], completion: Completion) =>
  Math.ceil(completion.inputTokens * price.input + completion.outputTokens * price.output);
/** What the transcription of so many seconds of sound costs, in millionths of a euro. */
export const costOfSound = (perMinute: number, seconds: number) => Math.ceil((seconds / 60) * perMinute * 1_000_000);
