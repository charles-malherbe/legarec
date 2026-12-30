import type { NotificationItem } from '@legarec/contracts';
import type { IconName } from '../ui/icons';
import type { Tone } from '../ui/theme';

/** Each subject: its name, always written, and its icon in its colour, the same as in the web portal and on the computer. */
export const NOTICE_KINDS: Record<NotificationItem['kind'], { label: string; plural: string; icon: IconName; tone: Tone }> = {
  PAYMENT: { label: 'Paiement', plural: 'Paiements', icon: 'euro', tone: 'success' },
  MESSAGE: { label: 'Message', plural: 'Messages', icon: 'mail', tone: 'info' },
  REMINDER: { label: 'Échéance', plural: 'Échéances et relances', icon: 'calendar', tone: 'warning' },
  LITIGATION: { label: 'Contentieux', plural: 'Contentieux', icon: 'scale', tone: 'danger' },
  CREDITOR: { label: 'Créancier', plural: 'Créanciers', icon: 'building', tone: 'marine' },
  SYSTEM: { label: 'Système', plural: 'Système', icon: 'bell', tone: 'neutral' },
};
export type NoticeChoice = NotificationItem['kind'] | 'all';
const DAYS = [
  ['TODAY', 'Aujourd’hui'],
  ['YESTERDAY', 'Hier'],
  ['EARLIER', 'Plus tôt'],
] as const;

/** The subjects there are, each with how many; none when they are all of one subject. */
export function noticeChoices(items: NotificationItem[]): { value: NoticeChoice; label: string }[] {
  const kinds = (Object.keys(NOTICE_KINDS) as NotificationItem['kind'][])
    .map((value) => ({ value, count: items.filter(({ kind }) => kind === value).length }))
    .filter(({ count }) => count > 0);
  if (kinds.length < 2) return [];
  return [
    { value: 'all', label: `Toutes · ${items.length}` },
    ...kinds.map(({ value, count }) => ({ value, label: `${NOTICE_KINDS[value].plural} · ${count}` })),
  ];
}
/** By day, the latest first; a day without any is left out. */
export const noticeDays = (items: NotificationItem[], choice: NoticeChoice) =>
  DAYS.map(([day, title]) => ({ title, items: items.filter((item) => item.day === day && (choice === 'all' || item.kind === choice)) })).filter(
    (group) => group.items.length > 0,
  );
