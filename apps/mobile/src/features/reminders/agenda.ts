import type { Reminder, ReminderType } from '@legarec/contracts';
import { matches } from '../../lib/text';
import type { Tone } from '../../ui/theme';

/** The tones of the web portal; the phone has no teal nor navy badge. */
export const REMINDER_TONE: Record<ReminderType, Tone> = {
  EMAIL: 'info',
  SMS: 'info',
  CALL: 'neutral',
  LETTER: 'warning',
  INSTALLMENT: 'success',
  COURT_DEADLINE: 'danger',
};
export const isLate = (item: Reminder, today: string) => !item.done && !item.automatic && item.date < today;
export const statusOf = (item: Reminder, today: string) =>
  item.done ? (item.type === 'INSTALLMENT' ? 'Payée' : 'Fait') : item.automatic ? 'Envoi automatique' : isLate(item, today) ? 'En retard' : 'À faire';
/** Planned by hand and not done: « Modifier » and « Supprimer »; never an installment nor an automatic sending. */
export const isOwn = (item: Reminder) => !item.automatic && !item.done && item.canAct && item.type !== 'INSTALLMENT' && item.type !== 'COURT_DEADLINE';

/** From the oldest to the furthest, those without an hour first within their day. */
export const chosen = (items: readonly Reminder[], { officer, query }: { officer: string; query: string }) =>
  items
    .filter((item) => (officer === 'all' || item.officerId === officer) && matches(query, `${item.debtor} ${item.creditor} ${item.title}`))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));

/** The channels of a reminder planned by hand. */
export const CHANNELS = ['CALL', 'EMAIL', 'SMS', 'LETTER'] as const;
export type Channel = (typeof CHANNELS)[number];
/** The object proposed for each channel, until something else is typed. */
export const TITLES: Record<Channel, string> = {
  CALL: 'Appel de relance',
  EMAIL: 'E-mail de relance',
  SMS: 'SMS de relance',
  LETTER: 'Courrier de relance',
};
