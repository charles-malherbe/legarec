import { SENDING_REFUSALS, sendingRefusal } from '@legarec/contracts';
import { ApiError } from './client';

/** Refused by a rule that the screen can explain: its sentence is shown as it is. */
export class Refusal extends Error {}

/** Waits for a change; a refusal (409) whose code is known becomes its sentence, anything else stays as it was. */
export async function explained<T>(change: Promise<T>, textOf: (code: string) => string | null | undefined): Promise<T> {
  try {
    return await change;
  } catch (error) {
    const text = error instanceof ApiError && error.status === 409 && error.code ? textOf(error.code) : null;
    throw text ? new Refusal(text) : error;
  }
}
/** Why a sending was refused, in the words of the firm. */
export const sendingRefusalOf = (code: string): string | null => {
  const known = sendingRefusal.safeParse(code);
  return known.success ? SENDING_REFUSALS[known.data] : null;
};
