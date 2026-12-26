import { notificationItem, type NotificationItem } from '@legarec/contracts';
import { Bouton, BoutonLibre, Case, ElementListe, EtatListe, ListeElements, PageHeader, usePages, useToast, type IconName, type Tone } from '@legarec/ui';
import { useState } from 'react';
import { z } from 'zod';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import styles from './Notifications.module.css';

// Each kind: its name, written again under the text, and the icon of its mark, which only repeats the name.
const KIND: Record<NotificationItem['kind'], { label: string; plural: string; icon: IconName; tone: Tone }> = {
  PAYMENT: { label: 'Paiement', plural: 'Paiements', icon: 'euro', tone: 'success' },
  MESSAGE: { label: 'Message', plural: 'Messages', icon: 'mail', tone: 'info' },
  REMINDER: { label: 'Échéance', plural: 'Échéances et relances', icon: 'agenda', tone: 'warning' },
  LITIGATION: { label: 'Contentieux', plural: 'Contentieux', icon: 'gavel', tone: 'danger' },
  CREDITOR: { label: 'Créancier', plural: 'Créanciers', icon: 'building', tone: 'marine' },
  SYSTEM: { label: 'Système', plural: 'Système', icon: 'info', tone: 'neutral' },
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
                <ListeElements framed label={label}>
                  {items.map((item) => (
                    <ElementListe
                      key={item.id}
                      unread={item.unread}
                      icon={KIND[item.kind].icon}
                      tone={KIND[item.kind].tone}
                      title={
                        <>
                          {item.text}
                          {item.unread && <span className={layout.hidden}> (non lue)</span>}
                        </>
                      }
                      description={`${KIND[item.kind].label} · ${item.meta} · ${item.time}`}
                      actions={
                        <>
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
                        </>
                      }
                    />
                  ))}
                </ListeElements>
              </section>
            );
          })}
          {pages.bar}
        </div>
      )}
    </>
  );
}
