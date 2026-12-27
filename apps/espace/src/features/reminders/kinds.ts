import type { Reminder, ReminderType } from '@legarec/contracts';
import type { Tone } from '@legarec/ui';

export const TONE: Record<ReminderType, Tone> = {
  EMAIL: 'info',
  SMS: 'teal',
  CALL: 'marine',
  LETTER: 'warning',
  INSTALLMENT: 'success',
  COURT_DEADLINE: 'danger',
};
export const statusOf = (item: Reminder, today: string) =>
  item.done ? (item.type === 'INSTALLMENT' ? 'Payée' : 'Fait') : item.automatic ? 'Envoi automatique' : item.date < today ? 'En retard' : 'À faire';
export const ctaOf = (item: Reminder) =>
  ({ CALL: 'Appeler', INSTALLMENT: 'Pointer', COURT_DEADLINE: 'Ouvrir', EMAIL: 'Envoyer', SMS: 'Envoyer', LETTER: 'Rédiger' })[item.type];
/** Written and sent elsewhere, so noted as done by hand (27/12/2026): the agenda itself sends nothing. */
export const notedByHand = (item: Reminder) => item.type === 'EMAIL' || item.type === 'SMS' || item.type === 'LETTER';
/** Planned by hand and not done: « Modifier » and « Supprimer » (19/12/2026); never an installment nor an automatic send. */
export const ownedBy = (item: Reminder) => !item.automatic && !item.done && item.canAct && item.type !== 'INSTALLMENT' && item.type !== 'COURT_DEADLINE';
