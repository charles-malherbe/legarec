import { measureSms, PLACEHOLDER, type SmsThread } from '@legarec/contracts';
import type { Tone } from '../../ui/theme';

/** Straight apostrophes and no « ê » or « ç »: the message keeps 160 characters per SMS. */
export const QUICK = [
  ['RIB / espace de paiement', 'Bonjour, voici le lien de votre espace : RIB, consignes et messages. Merci.'],
  ['Confirmer une promesse', 'Merci, nous notons votre règlement prévu le [DATE]. Bonne journée.'],
  ['Proposer un échéancier', 'Nous pouvons vous proposer un paiement en plusieurs fois. Souhaitez-vous un rappel ?'],
  ['Demander un rappel', 'Pouvez-vous nous rappeler au 01 87 88 02 98 (lun-ven 9h-19h) ? Merci.'],
] as const;
export const STATUS: Record<NonNullable<SmsThread['status']>, [string, Tone]> = {
  OVERDUE: ['En retard', 'danger'],
  PROMISE: ['Promesse', 'warning'],
  REMINDER: ['En relance', 'info'],
  SETTLED: ['Réglé', 'success'],
};
export const FILTERS = {
  all: { label: 'Toutes', test: (item: SmsThread) => item.linked },
  unread: { label: 'Non lues', test: (item: SmsThread) => item.linked && item.unread > 0 },
  todo: {
    label: 'À traiter',
    test: (item: SmsThread) => item.linked && item.status !== 'SETTLED' && (item.unread > 0 || item.messages.some((message) => message.failed)),
  },
  unlinked: { label: 'Non rattachés', test: (item: SmsThread) => !item.linked },
} as const;
export type Filter = keyof typeof FILTERS;

/** The SMS exactly as it leaves, what it costs, and the value still to fill in (« [DATE] »), which holds it back. */
export function composed(draft: string, link: string | null, stopNotice: string) {
  const text = draft.trim() && [draft.trim(), link, stopNotice].filter(Boolean).join(' ');
  return { text, blank: PLACEHOLDER.exec(draft)?.[0], ...measureSms(text) };
}
