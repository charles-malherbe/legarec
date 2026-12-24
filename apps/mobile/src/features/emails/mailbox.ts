import { companyName, emailText, fullName, type EmailThread, type mailboxData } from '@legarec/contracts';
import type { z } from 'zod';
import { ApiError } from '../../lib/client';
import { RefusedError } from '../../lib/refusals';
import type { Tone } from '../../ui/theme';

export type Mailbox = z.infer<typeof mailboxData>;
export type Sender = Mailbox['sender'];
export type AutomaticEmail = Mailbox['automatic'][number];

export const TONE: Record<EmailThread['category'], Tone> = {
  PAYMENT_PLAN: 'warning',
  DISPUTE: 'violet',
  PAYMENT: 'success',
  PROMISE: 'warning',
  BOUNCE: 'danger',
  OTHER: 'neutral',
};
/** « À traiter »: a payment plan asked, a dispute or a bounce. */
const TODO: EmailThread['category'][] = ['PAYMENT_PLAN', 'DISPUTE', 'BOUNCE'];
export const FILTERS = {
  all: { label: 'Tous', test: () => true },
  unread: { label: 'Non lus', test: (item: EmailThread) => item.unread },
  todo: { label: 'À traiter', test: (item: EmailThread) => TODO.includes(item.category) },
  portal: { label: 'Espace paiement', test: (item: EmailThread) => item.source === 'DEBTOR_PORTAL' },
} as const;
export type Filter = keyof typeof FILTERS;

/** The folders that hold conversations; the drafts and the automatic e-mails list their own lines. */
export const THREAD_FOLDERS = {
  inbox: { label: 'Boîte de réception', test: (item: EmailThread) => !item.archived },
  sent: { label: 'Envoyés', test: (item: EmailThread) => item.replies.length > 0 },
  archive: { label: 'Archivés', test: (item: EmailThread) => item.archived },
} as const;
export type Folder = keyof typeof THREAD_FOLDERS | 'drafts' | 'auto';

/** Delivered only once Resend says so: neither opening nor clicks are followed. */
export const AUTO_STATUS: Record<AutomaticEmail['status'], readonly [string, Tone]> = {
  PENDING: ['En attente', 'neutral'],
  SENT: ['Envoyé', 'info'],
  DELIVERED: ['Distribué', 'success'],
  UNCERTAIN: ['Incertain', 'warning'],
  FAILED: ['Rejeté', 'danger'],
};
/** The longest answer the space of the debtor takes. */
export const PORTAL_TEXT = 5000;

/** Where an answer goes: the space of the debtor for a message written with the access code, else an e-mail; or why nowhere. */
export function answerOf(mail: EmailThread): 'space' | 'email' | 'bounce' | 'unreachable' | 'locked' {
  const portal = mail.source === 'DEBTOR_PORTAL';
  if (mail.canAct === false) return 'locked';
  if (mail.category === 'BOUNCE') return 'bounce';
  if (portal && mail.verified) return 'space';
  return portal && !mail.email ? 'unreachable' : 'email';
}
export const senderText = (sender: Sender) => `${fullName(sender.name)} <${emailText(sender.address)}>`;
export const caseText = (mail: EmailThread) => (mail.caseId ? `${companyName(mail.debtor)} · ${mail.reference}` : null);
/** Blocks separated by a blank line, as the API takes them. */
export const paragraphsOf = (text: string) =>
  text
    .split(/\n\s*\n/u)
    .map((item) => item.trim())
    .filter(Boolean);

/** What the hour still allows from the mailbox of the author, once it is nearly reached. */
export function quotaOf(sender: Sender): { left: number; text: string | null } {
  const left = sender.hourlyQuota - sender.sentThisHour;
  if (left > 20) return { left, text: null };
  return {
    left,
    text:
      left <= 0
        ? `Quota OVH atteint (${sender.hourlyQuota} e-mails par heure). Réessayez dans l’heure ; votre texte reste à l’écran.`
        : `Encore ${left} envois possibles cette heure depuis votre boîte.`,
  };
}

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
/** Waits for a sending; a refusal is told in the words of the mailbox, anything else stays as it was. */
export async function sent<T>(change: Promise<T>): Promise<T> {
  try {
    return await change;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    const text =
      REFUSALS[error.code ?? ''] ??
      (error.status === 403 ? 'Vous ne pouvez plus agir sur ce message. Rien n’est parti.' : null) ??
      (error.status === 404 ? 'Ce message n’est plus disponible. Rien n’est parti.' : null);
    throw text ? new RefusedError(text) : error;
  }
}
