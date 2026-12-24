import { SENDING_REFUSALS, sendingRefusal } from '@legarec/contracts';
import { ApiError } from './client';

/** The refusals that are no rule of the reminders, in the words of the web portal. */
const OTHERS: Record<string, string> = {
  STOPPED: 'ce numéro a répondu STOP : il ne reçoit plus de SMS',
  NO_MAILBOX: 'vous n’avez pas encore de boîte e-mail OVH prête : le Directeur la crée dans Paramètres techniques',
  QUOTA: 'le nombre de messages de l’heure est atteint pour votre boîte',
};
export interface Refusal {
  code: string;
  text: string;
}
/** Why nothing was done, in the words of the firm, those of the screen (`words`) first; null for any other failure. */
export function refusalOf(error: unknown, words: Record<string, string> = {}): Refusal | null {
  if (!(error instanceof ApiError) || (error.status !== 409 && error.status !== 429) || !error.code) return null;
  const known = sendingRefusal.safeParse(error.code);
  const text = words[error.code] ?? (known.success ? SENDING_REFUSALS[known.data] : OTHERS[error.code]);
  return text ? { code: error.code, text } : null;
}

/** Refused by a rule that the screen can explain: the message is shown as it is. */
export class RefusedError extends Error {}
/** Waits for a change; a refusal whose reason is known becomes the sentence of the screen, anything else stays as it was. */
export async function explained<T>(change: Promise<T>, sentence: (reason: string) => string, words?: Record<string, string>): Promise<T> {
  try {
    return await change;
  } catch (error) {
    const refusal = refusalOf(error, words);
    throw refusal ? new RefusedError(sentence(refusal.text)) : error;
  }
}
