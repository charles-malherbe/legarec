import { maintenanceMoment } from '@legarec/contracts';
import { maintenanceEndsAt, maintenanceMessage, maintenanceStartsAt, onMaintenance, toTelHref, underMaintenance } from '@legarec/platform';
import { useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { EcranDeMarque } from './PageErreur';
import own from './PageMaintenance.module.css';

const PHONE = '01 87 88 02 98';
const SUPPORT = 'support@legarec.fr';
const time = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });

/** Days, hours, minutes and seconds left until `end`, never below zero. */
function left(end: number, now: number) {
  const seconds = Math.max(0, Math.floor((end - now) / 1000));
  return {
    days: Math.floor(seconds / 86_400),
    hours: Math.floor((seconds % 86_400) / 3600),
    minutes: Math.floor((seconds % 3600) / 60),
    seconds: seconds % 60,
  };
}

/**
 * « Retour prévu », said first and in full (14/12/2026), then the time left counted down beside it. The figures are
 * hidden from screen readers, which would read them every second: the sentence says it all.
 */
function CompteARebours({ endsAt, onRetry }: { endsAt: string; onRetry: () => void }) {
  const end = Date.parse(endsAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);
  const over = now >= end;
  // At the time said, the page asks once whether the service is back.
  useEffect(() => {
    if (over) onRetry();
  }, [over, onRetry]);
  const sameDay = day.format(end) === day.format(now);
  const when = `${sameDay ? 'aujourd’hui' : `le ${day.format(end)}`} vers ${time.format(end).replace(':', '\u00a0h\u00a0')}`;
  if (over)
    return (
      <div className={own.countdown}>
        <p className={own.when} role="status">
          <Icone icon="clock" size={20} />
          <span>Le retour prévu {when} prend un peu plus de temps. Merci de votre patience.</span>
        </p>
      </div>
    );
  const { days, hours, minutes, seconds } = left(end, now);
  const units = [
    ...(days > 0 ? [[days, days > 1 ? 'jours' : 'jour']] : []),
    [hours, hours > 1 ? 'heures' : 'heure'],
    [minutes, minutes > 1 ? 'minutes' : 'minute'],
    [seconds, seconds > 1 ? 'secondes' : 'seconde'],
  ] as const;
  return (
    <div className={own.countdown}>
      <p className={own.when}>
        <Icone icon="clock" size={20} />
        <span>Retour prévu {when}</span>
      </p>
      <div aria-hidden="true" className={own.left}>
        <span className={own.leftLabel}>Temps restant</span>
        <ul className={own.units}>
          {units.map(([value, name]) => (
            <li key={name} className={own.unit}>
              <span className={own.value}>{String(value).padStart(2, '0')}</span>
              <span className={own.name}>{name}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * Mode maintenance (12/12/2026): what the three portals show while the API answers only the Directors and the Developers,
 * in the frame of the error pages (14/12/2026). With « Retour prévu », a countdown (13/12/2026); « Réessayer » loads the
 * page again, nothing typed was lost since nothing could be sent; the firm stays reachable by phone and e-mail. With a
 * scheduled maintenance (17/12/2026), when it started, and « Message affiché » of the firm, as plain text.
 */
export interface PageMaintenanceProps {
  onRetry: () => void;
  /** « Retour prévu », an instant in ISO 8601: counted down to. */
  endsAt?: string | null;
  /** When a scheduled maintenance started (17/12/2026). */
  startsAt?: string | null;
  /** « Message affiché » (17/12/2026): plain text, written as it is, never as HTML. */
  message?: string | null;
}

export function PageMaintenance({ onRetry, endsAt = null, startsAt = null, message = null }: PageMaintenanceProps) {
  return (
    <EcranDeMarque
      icon="tool"
      tone="warning"
      title="Legarec est en maintenance"
      text="Nous améliorons le service. Vos dossiers et vos paiements sont en sécurité, et rien de ce que vous avez saisi n’est perdu."
      actions={<Bouton size="lg" icon="refresh" label="Réessayer" onPress={onRetry} />}
      contact={
        <>
          <p>Une question urgente ? Le cabinet reste joignable.</p>
          <div className={own.reach}>
            <Bouton variant="secondary" icon="phone" label={`Appeler le ${PHONE}`} href={toTelHref(PHONE)} />
            <Bouton
              variant="secondary"
              icon="mail"
              label="Écrire au support"
              href={`mailto:${SUPPORT}?subject=${encodeURIComponent('Legarec en maintenance')}`}
            />
          </div>
        </>
      }
    >
      {message && (
        <div className={own.message}>
          <span className={own.messageLabel}>Message du cabinet</span>
          <p>{message}</p>
        </div>
      )}
      {startsAt && <p className={own.since}>Maintenance commencée {maintenanceMoment(startsAt)}.</p>}
      {endsAt && <CompteARebours endsAt={endsAt} onRetry={onRetry} />}
    </EcranDeMarque>
  );
}

/** The portal as it is, or its maintenance page while the API says so; `page`: the one of the desktop application, in its window. */
export function SaufMaintenance({ children, page: Page = PageMaintenance }: { children: ReactNode; page?: ComponentType<PageMaintenanceProps> }) {
  const closed = useSyncExternalStore(onMaintenance, underMaintenance);
  const endsAt = useSyncExternalStore(onMaintenance, maintenanceEndsAt);
  const startsAt = useSyncExternalStore(onMaintenance, maintenanceStartsAt);
  const message = useSyncExternalStore(onMaintenance, maintenanceMessage);
  return closed ? <Page endsAt={endsAt} startsAt={startsAt} message={message} onRetry={reload} /> : children;
}

const reload = () => window.location.reload();
