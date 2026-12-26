import { notificationItem, type NotificationItem } from '@legarec/contracts';
import { Bouton, Case, EtatListe, Icone, PageHeader, usePages, useToast, type IconName, BoutonLibre } from '@legarec/ui';
import { useState } from 'react';
import { z } from 'zod';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import styles from './Notifications.module.css';

// Each kind as the mockup draws it: its name, written again under the text, and the icon of its round mark (colours in
// Notifications.module.css). The mark only repeats the name, so screen readers skip it.
const KIND: Record<NotificationItem['kind'], { label: string; plural: string; icon: IconName }> = {
  PAYMENT: { label: 'Paiement', plural: 'Paiements', icon: 'euro' },
  MESSAGE: { label: 'Message', plural: 'Messages', icon: 'mail' },
  REMINDER: { label: 'Échéance', plural: 'Échéances et relances', icon: 'agenda' },
  LITIGATION: { label: 'Contentieux', plural: 'Contentieux', icon: 'gavel' },
  CREDITOR: { label: 'Créancier', plural: 'Créanciers', icon: 'building' },
  SYSTEM: { label: 'Système', plural: 'Système', icon: 'info' },
};
const DAYS = [
  ['TODAY', 'Aujourd’hui'],
  ['YESTERDAY', 'Hier'],
  ['EARLIER', 'Plus tôt'],
] as const;

export function NotificationsPage() {
  const change = useChange();
  const toast = useToast();
  const { data = [], isPending, error, refetch } = useApi(z.array(notificationItem), '/notifications');
  const [kind, setKind] = useState<NotificationItem['kind'] | 'all'>('all');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const unread = data.filter((item) => item.unread);
  const rows = data.filter((item) => (kind === 'all' || item.kind === kind) && (!onlyUnread || item.unread));
  // By pages, as Débiteurs (11/12/2026): the days of the page shown, in their order.
  const pages = usePages(
    DAYS.flatMap(([id]) => rows.filter((item) => item.day === id)),
    'notifications',
    'Pagination des notifications',
    `${kind}|${onlyUnread}`,
  );
  const set = (ids: string[], value: boolean) => change('/notifications', { method: 'PUT', body: { ids, unread: value } });
  const readAll = async () => {
    const ids = unread.map((item) => item.id);
    await set(ids, false);
    toast({ message: 'Toutes les notifications sont lues.', undo: () => void set(ids, true) });
  };
  const chip = (id: typeof kind, label: string, count: number) => (
    <BoutonLibre key={id} className={`${layout.chip} ${styles.chip}`} aria-pressed={kind === id} onClick={() => setKind(id)}>
      {label} <span className={`${layout.num} ${styles.count}`}>{count}</span>
    </BoutonLibre>
  );
  return (
    <>
      <PageHeader
        title="Centre de notifications"
        description={isPending ? ' ' : `${unread.length} non lue${unread.length > 1 ? 's' : ''} · ${data.length} notifications sur 7 jours`}
        actions={[
          { label: 'Préférences de notification', href: '/compte?onglet=notifications' },
          { label: 'Tout marquer comme lu', primary: true, kbd: 'N', disabled: unread.length === 0, onPress: () => void readAll() },
        ]}
      />
      <div className={layout.between}>
        <div role="group" aria-label="Catégories" className={layout.chips}>
          {chip('all', 'Toutes', data.length)}
          {(Object.keys(KIND) as NotificationItem['kind'][]).map((id) => chip(id, KIND[id].plural, data.filter((item) => item.kind === id).length))}
        </div>
        <Case label="Non lues uniquement" checked={onlyUnread} onToggle={setOnlyUnread} />
      </div>
      {isPending || error || rows.length === 0 ? (
        <div className={layout.card}>
          <EtatListe
            kind={isPending ? 'loading' : error ? 'error' : 'empty'}
            count={5}
            title={!isPending && !error ? 'Aucune notification dans cette catégorie.' : undefined}
            text={!isPending && !error ? 'Changez de catégorie ou affichez aussi les notifications lues.' : undefined}
            onAction={error ? () => void refetch() : undefined}
          />
        </div>
      ) : (
        <div className={styles.days}>
          {DAYS.map(([id, label]) => {
            const items = pages.shown.filter((item) => item.day === id);
            return items.length === 0 ? null : (
              <section key={id} className={styles.day}>
                <h2 className={styles.dayTitle}>{label}</h2>
                <ul className={styles.items}>
                  {items.map((item) => (
                    <li key={item.id} data-unread={item.unread || undefined}>
                      <span className={styles.mark} data-kind={item.kind} aria-hidden="true">
                        <Icone icon={KIND[item.kind].icon} size={16} />
                      </span>
                      <span className={styles.text}>
                        <span className={styles.title}>
                          {item.text}
                          {item.unread && <span className={layout.hidden}> (non lue)</span>}
                        </span>
                        <span className={styles.meta}>
                          {KIND[item.kind].label} · {item.meta} · {item.time}
                        </span>
                      </span>
                      <span className={layout.inline}>
                        <Bouton
                          variant="secondary"
                          size="sm"
                          label={item.cta}
                          ariaLabel={`${item.cta} : ${item.text}`}
                          href={item.href}
                          onPress={() => void set([item.id], false)}
                        />
                        <Bouton
                          variant="link"
                          size="sm"
                          label={item.unread ? 'Marquer comme lue' : 'Marquer comme non lue'}
                          ariaLabel={`${item.unread ? 'Marquer comme lue' : 'Marquer comme non lue'} : ${item.text}`}
                          onPress={() => void set([item.id], !item.unread)}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {pages.bar}
        </div>
      )}
    </>
  );
}
