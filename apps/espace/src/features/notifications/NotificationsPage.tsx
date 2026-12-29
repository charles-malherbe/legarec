import { notificationItem, type NotificationItem } from '@legarec/contracts';
import {
  AffichageCompact,
  Bouton,
  BoutonLibre,
  Case,
  ElementListe,
  EtatListe,
  Icone,
  ListeElements,
  PageHeader,
  usePages,
  useToast,
  VoletSections,
} from '@legarec/ui';
import { use, useState } from 'react';
import { z } from 'zod';
import { useApi, useChange } from '../../app/data';
import layout from '@legarec/ui/layout.module.css';
import { NOTIFICATION_DAYS, NOTIFICATION_KINDS } from './kinds';
import styles from './Notifications.module.css';

export function NotificationsPage() {
  const compact = use(AffichageCompact);
  const change = useChange();
  const toast = useToast();
  const { data = [], isPending, error, refetch } = useApi(z.array(notificationItem), '/notifications');
  const [kind, setKind] = useState<NotificationItem['kind'] | 'all'>('all');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const unread = data.filter((item) => item.unread);
  const rows = data.filter((item) => (kind === 'all' || item.kind === kind) && (!onlyUnread || item.unread));
  // By pages, as Débiteurs (11/12/2026): the days of the page shown, in their order.
  const pages = usePages(
    NOTIFICATION_DAYS.flatMap(([id]) => rows.filter((item) => item.day === id)),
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
      {id !== 'all' && (
        <span aria-hidden className={styles.kind} data-tone={NOTIFICATION_KINDS[id].tone}>
          <Icone icon={NOTIFICATION_KINDS[id].icon} size={14} />
        </span>
      )}
      {label} <span className={`${layout.num} ${styles.count}`}>{count}</span>
    </BoutonLibre>
  );
  const kinds = Object.keys(NOTIFICATION_KINDS) as NotificationItem['kind'][];
  const list =
    isPending || error || rows.length === 0 ? (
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
        {NOTIFICATION_DAYS.map(([id, label]) => {
          const items = pages.shown.filter((item) => item.day === id);
          return items.length === 0 ? null : (
            <section key={id} className={styles.day}>
              <h2 className={styles.dayTitle}>{label}</h2>
              <ListeElements framed label={label}>
                {items.map((item) => (
                  <ElementListe
                    key={item.id}
                    unread={item.unread}
                    icon={NOTIFICATION_KINDS[item.kind].icon}
                    tone={NOTIFICATION_KINDS[item.kind].tone}
                    title={
                      <>
                        {item.text}
                        {item.unread && <span className={layout.hidden}> (non lue)</span>}
                      </>
                    }
                    description={`${NOTIFICATION_KINDS[item.kind].label} · ${item.meta} · ${item.time}`}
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
    );
  const only = <Case label="Non lues uniquement" checked={onlyUnread} onToggle={setOnlyUnread} />;
  return (
    <>
      <PageHeader
        title="Centre de notifications"
        description={isPending ? ' ' : `${unread.length} non lue${unread.length > 1 ? 's' : ''} · ${data.length} notifications sur 7 jours`}
        actions={[
          { label: 'Préférences de notification', icon: 'sliders', small: true, href: '/compte?onglet=notifications' },
          { label: 'Tout marquer comme lu', primary: true, kbd: 'N', disabled: unread.length === 0, onPress: () => void readAll() },
        ]}
      />
      {compact ? (
        <VoletSections
          label="Catégories"
          shown={`${kind}|${onlyUnread}`}
          top={only}
          groups={[
            {
              items: [
                { label: 'Toutes', icon: 'bell', count: data.length, current: kind === 'all', onPress: () => setKind('all') },
                ...kinds.map((id) => ({
                  label: NOTIFICATION_KINDS[id].plural,
                  icon: NOTIFICATION_KINDS[id].icon,
                  count: data.filter((item) => item.kind === id).length,
                  current: kind === id,
                  onPress: () => setKind(id),
                })),
              ],
            },
          ]}
        >
          {list}
        </VoletSections>
      ) : (
        <>
          <div className={layout.between}>
            <div role="group" aria-label="Catégories" className={layout.chips}>
              {chip('all', 'Toutes', data.length)}
              {kinds.map((id) => chip(id, NOTIFICATION_KINDS[id].plural, data.filter((item) => item.kind === id).length))}
            </div>
            {only}
          </div>
          {list}
        </>
      )}
    </>
  );
}
