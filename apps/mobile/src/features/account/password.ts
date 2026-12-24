import { ApiError } from '../../lib/client';

export const OFFLINE = 'Le service ne répond pas. Vérifiez votre connexion et réessayez.';
export const LOCKED = 'Compte bloqué pendant 15 minutes après 5 tentatives échouées.';
const SAME_AS_ADDRESS = 'Le nouveau mot de passe doit être différent de votre adresse e-mail.';

/** The rules of the API (`passwordForm`), ticked as the password is typed. */
export const rulesOf = (email: string, next: string, again: string): [string, boolean][] => [
  ['12 caractères minimum', next.trim().length >= 12],
  ['Au moins un chiffre', /\d/u.test(next)],
  ['Au moins un caractère spécial', /[^\p{L}\d\s]/u.test(next)],
  ['Différent de l’adresse e-mail', next.length > 0 && !email.toLowerCase().includes(next.toLowerCase())],
  ['Les deux saisies sont identiques', next.length > 0 && next === again],
];
/** Why the API kept the former password, under the field it is about. */
export function passwordErrors(error: unknown): { current?: string; next?: string } {
  if (!(error instanceof ApiError) || error.status >= 500) return { current: OFFLINE };
  // The application goes back to the sign-in.
  if (error.status === 401) return {};
  if (error.status === 423) return { current: LOCKED };
  return error.code === 'INVALID' ? { next: SAME_AS_ADDRESS } : { current: 'Mot de passe actuel incorrect.' };
}
/** The window that asks for a proof was closed: nothing has failed. */
export const notProved = (error: unknown) => error instanceof ApiError && error.status === 403;
