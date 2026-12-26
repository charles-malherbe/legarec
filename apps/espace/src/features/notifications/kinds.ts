import type { NotificationItem } from '@legarec/contracts';
import type { IconName, Tone } from '@legarec/ui';

/** Each kind: its name, written again under the text, and the icon of its mark, which only repeats the name. */
export const NOTIFICATION_KINDS: Record<NotificationItem['kind'], { label: string; plural: string; icon: IconName; tone: Tone }> = {
  PAYMENT: { label: 'Paiement', plural: 'Paiements', icon: 'euro', tone: 'success' },
  MESSAGE: { label: 'Message', plural: 'Messages', icon: 'mail', tone: 'info' },
  REMINDER: { label: 'Échéance', plural: 'Échéances et relances', icon: 'agenda', tone: 'warning' },
  LITIGATION: { label: 'Contentieux', plural: 'Contentieux', icon: 'gavel', tone: 'danger' },
  CREDITOR: { label: 'Créancier', plural: 'Créanciers', icon: 'building', tone: 'marine' },
  SYSTEM: { label: 'Système', plural: 'Système', icon: 'info', tone: 'neutral' },
};
export const NOTIFICATION_DAYS = [
  ['TODAY', 'Aujourd’hui'],
  ['YESTERDAY', 'Hier'],
  ['EARLIER', 'Plus tôt'],
] as const;
