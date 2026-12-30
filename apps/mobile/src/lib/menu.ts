import { canAccessBilling, directs, type Session, type ShellData } from '@legarec/contracts';
import type { IconName } from '../ui/icons';
import { routeOf } from './cases';

type Actor = Pick<Session, 'userId' | 'role' | 'activeDelegations'>;
export interface MenuItem {
  label: string;
  path: string;
  icon: IconName;
  /** What waits there; none when nothing does. `action`: it waits for the reader, in gold as on the web portal. */
  count?: number;
  countLabel?: string;
  action?: boolean;
  /** Only the web portal has this page so far: it opens in the browser. */
  outside: boolean;
}
export interface MenuGroup {
  title: string;
  items: MenuItem[];
}
const item = (label: string, path: string, icon: IconName, waiting: Pick<MenuItem, 'count' | 'countLabel' | 'action'> = {}): MenuItem => ({
  label,
  path,
  icon,
  ...(waiting.count ? waiting : {}),
  outside: routeOf(path) === null,
});

/** The menu of the web portal (Shell.tsx), same groups, names and order, without the home page nor the debtors. */
export function menuOf(user: Actor, counts?: ShellData['counts']): MenuGroup[] {
  return [
    { title: 'Portefeuille', items: [item('Créanciers', '/creanciers', 'building')] },
    {
      title: 'Recouvrement',
      items: [
        item('Relances', '/relances', 'calendar', { count: counts?.remindersToday, countLabel: 'relances aujourd’hui', action: true }),
        item('Appels', '/appels', 'phone', { count: counts?.callQueue, countLabel: 'appels en file' }),
        item('Échéanciers', '/echeanciers', 'euro'),
        item('Contentieux', '/contentieux', 'scale', { count: counts?.litigationUrgent, countLabel: 'accords de créancier attendus', action: true }),
      ],
    },
    {
      title: 'Communication',
      items: [
        item('E-mails', '/e-mails', 'mail', { count: counts?.unreadEmails, countLabel: 'e-mails non lus' }),
        item('Conversations SMS', '/sms', 'message', { count: counts?.unreadSms, countLabel: 'SMS non lus' }),
        item('Suivi des courriers', '/documents/courriers', 'send'),
        item('Tous les documents', '/documents', 'file'),
      ],
    },
    ...(canAccessBilling(user)
      ? [{ title: 'Finances', items: [item('Facturation', '/facturation', 'wallet'), item('Trésorerie', '/tresorerie', 'bank')] }]
      : []),
    { title: 'Cabinet', items: [item('Rapports', '/rapports', 'chart'), item('Paramètres', '/parametres', 'settings'), item('Aide', '/aide', 'help')] },
  ];
}

/** What the bar at the bottom opens by itself (27/12/2026): « Relances », and the two boxes of « Messages ». */
const IN_BAR = new Set(['/relances', '/e-mails', '/sms']);
/** The page « Menu »: what the bar does not already open. */
export const beyondBar = (groups: MenuGroup[]): MenuGroup[] =>
  groups.map(({ title, items }) => ({ title, items: items.filter((entry) => !IN_BAR.has(entry.path)) })).filter(({ items }) => items.length > 0);

/** « Créer » of the web portal: what the role may open. */
export function creationsOf(user: Actor): MenuItem[] {
  const opens = directs(user.role) || user.role === 'COLLECTION_MANAGER';
  return [
    ...(opens ? [item('Débiteur', '/debiteurs/nouveau', 'users'), item('Créancier', '/creanciers/nouveau', 'building')] : []),
    ...(directs(user.role) ? [item('Import de factures', '/debiteurs/import', 'upload')] : []),
    item('Courrier', '/documents/rediger', 'edit'),
  ];
}
/** True when something waits for the reader: the gold dot of « Menu ». */
export const hasActions = (groups: MenuGroup[]) => groups.some(({ items }) => items.some((entry) => entry.action && entry.count));
export const shownCount = (value: number) => (value > 99 ? '99+' : String(value));
export const spoken = ({ label, count, countLabel, outside }: MenuItem) =>
  [label, count && `${count} ${countLabel}`, outside && 'ouvre l’application web'].filter(Boolean).join(', ');
