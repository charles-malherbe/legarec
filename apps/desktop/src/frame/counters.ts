import type { ShellData } from '@legarec/contracts';
import type { IconName, Tone } from '@legarec/ui';

export type CounterKey = Exclude<keyof ShellData['counts'], 'teamOnline'>;
/** What there is to do, as the widget and the lock screen count it: the icons of the menu, each in the colour its subject has in
 * the notifications. */
export const COUNTERS: { key: CounterKey; label: string; page: string; icon: IconName; tone: Tone }[] = [
  { key: 'remindersToday', label: 'Relances du jour', page: '/relances', icon: 'agenda', tone: 'warning' },
  { key: 'callQueue', label: 'Appels en file', page: '/appels', icon: 'phone', tone: 'teal' },
  { key: 'unreadEmails', label: 'E-mails non lus', page: '/e-mails', icon: 'mail', tone: 'info' },
  { key: 'unreadSms', label: 'SMS non lus', page: '/sms', icon: 'sms', tone: 'violet' },
  { key: 'litigationUrgent', label: 'Contentieux', page: '/contentieux', icon: 'gavel', tone: 'danger' },
];
