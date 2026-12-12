import { ApiError } from '../../app/api';

/** Why the API refused a message, an answer or a forward, in the words of the screen: what to do next. Nothing has left. */
const REFUSALS: Record<string, string> = {
  NO_MAILBOX: 'Votre boîte e-mail OVH n’est pas encore prête : le Directeur la crée dans Paramètres techniques › Boîtes e-mail. Rien n’est parti.',
  QUOTA: 'Quota de votre boîte OVH atteint pour cette heure : réessayez dans l’heure. Rien n’est parti.',
  NOT_A_CONTACT: 'Cette adresse n’est pas un contact enregistré du dossier ou du créancier : choisissez une adresse connue. Rien n’est parti.',
  DEBTOR_ADDRESS: 'Cette adresse est celle d’un débiteur : un message ne lui est jamais transféré. Rien n’est parti.',
  NOT_OUTSIDE: 'Adresse du cabinet : choisissez « Un collègue du cabinet ». Rien n’est parti.',
  NOT_A_COLLEAGUE: 'Ce collègue ne peut plus recevoir ce message : choisissez-en un autre. Rien n’est parti.',
  NO_ADDRESS: 'Aucune adresse e-mail laissée : rien ne peut être répondu d’ici.',
  STATEMENT_UNAVAILABLE: 'Le relevé de compte ne se joint pas à cette réponse : décochez « Joindre le relevé de compte ». Rien n’est parti.',
};
const FORBIDDEN = 'Vous ne pouvez plus agir sur ce message : la page est mise à jour. Rien n’est parti.';
const GONE = 'Ce message n’est plus disponible : la page est mise à jour. Rien n’est parti.';

/** The reason of a known refusal, or null: an unknown failure keeps the generic message of the confirmation. */
export function refusalText(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const code = (error.body as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && REFUSALS[code]) return REFUSALS[code];
  if (error.status === 403) return FORBIDDEN;
  if (error.status === 404) return GONE;
  return null;
}
