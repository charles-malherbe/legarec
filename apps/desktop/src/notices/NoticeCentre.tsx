import { notificationItem, type NotificationItem } from '@legarec/contracts';
import { useApi, useChange } from '@legarec/espace/src/app/data';
import { NOTIFICATION_DAYS, NOTIFICATION_KINDS } from '@legarec/espace/src/features/notifications/kinds';
import { Bouton, BoutonLibre, EtatListe, Icone, NonLus, TexteIdentifiants, type CentreProps } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import tones from '@legarec/ui/tones.module.css';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { usePreferences } from '../frame/about';
import { native } from '../native/bridge';
import { quietChoices, quietText } from './kinds';
import css from './Notices.module.css';

/**
 * The notification centre of the application: a pane on the right of the window, as that of the system, in place of the
 * small list under the bell. A click opens and marks as read; « Ne pas déranger » is chosen here.
 */
export function NoticeCentre({ onClose }: CentreProps) {
  const change = useChange();
  const { data = [], isPending, error, refetch } = useApi(z.array(notificationItem), '/notifications');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  const unread = data.filter((item) => item.unread);
  const rows = onlyUnread ? unread : data;
  const mark = (ids: string[], value: boolean) => void change('/notifications', { method: 'PUT', body: { ids, unread: value } });
  return (
    <section aria-label="Notifications" className={css.centre}>
      <div className={css.head}>
        <h2 ref={title} tabIndex={-1}>
          Notifications
        </h2>
        <Bouton
          variant="link"
          size="sm"
          label="Tout marquer comme lu"
          disabled={unread.length === 0}
          onPress={() =>
            mark(
              unread.map((item) => item.id),
              false,
            )
          }
        />
        <BoutonLibre className={css.close} aria-label="Fermer" title="Fermer" onClick={onClose}>
          <Icone icon="x" size={16} />
        </BoutonLibre>
      </div>
      <Quiet />
      <div role="group" aria-label="Filtrer" className={css.tabs}>
        <BoutonLibre aria-pressed={!onlyUnread} onClick={() => setOnlyUnread(false)}>
          Toutes
        </BoutonLibre>
        <BoutonLibre aria-pressed={onlyUnread} onClick={() => setOnlyUnread(true)}>
          Non lues <NonLus count={unread.length} tone="alert" />
        </BoutonLibre>
      </div>
      <div className={css.list}>
        {isPending || error || rows.length === 0 ? (
          <EtatListe
            kind={isPending ? 'loading' : error ? 'error' : 'empty'}
            count={6}
            title={isPending || error ? undefined : onlyUnread ? 'Tout est lu' : 'Aucune notification'}
            text={isPending || error ? undefined : 'Les paiements, les réponses et les échéances de vos dossiers arrivent ici.'}
            onAction={error ? () => void refetch() : undefined}
          />
        ) : (
          NOTIFICATION_DAYS.map(([day, label]) => {
            const items = rows.filter((item) => item.day === day);
            return items.length === 0 ? null : (
              <section key={day} aria-label={label}>
                <h3>{label}</h3>
                <ul>
                  {items.map((item) => (
                    <Row key={item.id} item={item} onMark={mark} onClose={onClose} />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
      <footer className={css.foot}>
        <Link to="/notifications" onClick={onClose}>
          Toutes les notifications
        </Link>
        <Link to="/compte?onglet=notifications" onClick={onClose}>
          Réglages
        </Link>
      </footer>
    </section>
  );
}

function Row({ item, onMark, onClose }: { item: NotificationItem; onMark: (ids: string[], unread: boolean) => void; onClose: () => void }) {
  const kind = NOTIFICATION_KINDS[item.kind];
  const turn = item.unread ? 'Marquer comme lue' : 'Marquer comme non lue';
  return (
    <li className={`${tones.tone} ${css.row}`} data-tone={kind.tone} data-unread={item.unread || undefined}>
      <Link
        to={item.href}
        onClick={() => {
          if (item.unread) onMark([item.id], false);
          onClose();
        }}
      >
        <span aria-hidden className={`${tones.tone} ${css.mark}`} data-tone={kind.tone}>
          <Icone icon={kind.icon} size={16} />
        </span>
        <span className={css.words}>
          <span className={css.text}>
            <TexteIdentifiants text={item.text} />
            {item.unread && <span className={layout.hidden}> (non lue)</span>}
          </span>
          <span className={css.body}>
            {item.time} · {item.meta}
          </span>
        </span>
      </Link>
      <BoutonLibre className={css.turn} aria-label={`${turn} : ${item.text}`} title={turn} onClick={() => onMark([item.id], !item.unread)}>
        <Icone icon={item.unread ? 'check' : 'mail'} size={16} />
      </BoutonLibre>
    </li>
  );
}

/** « Ne pas déranger »: for how long, then until when. */
export function Quiet() {
  const { doNotDisturb, quietUntil } = usePreferences();
  return (
    <div className={css.quiet} data-on={doNotDisturb || undefined}>
      <Icone icon={doNotDisturb ? 'bell-off' : 'bell'} size={16} />
      <span role="status">{doNotDisturb ? quietText(quietUntil) : 'Ne pas déranger'}</span>
      <span className={css.lengths}>
        {doNotDisturb ? (
          <BoutonLibre onClick={() => native.quiet(false, null)}>Reprendre</BoutonLibre>
        ) : (
          quietChoices().map(({ label, until }) => (
            <BoutonLibre key={label} aria-label={`Ne pas déranger : ${label.toLowerCase()}`} onClick={() => native.quiet(true, until)}>
              {label}
            </BoutonLibre>
          ))
        )}
      </span>
    </div>
  );
}
