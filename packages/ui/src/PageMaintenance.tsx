import { maintenanceEndsAt, onMaintenance, toTelHref, underMaintenance } from '@legarec/platform';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import page from './PageConnexion.module.css';
import css from './PageLegale.module.css';
import own from './PageMaintenance.module.css';
import { PiedDePage } from './PiedDePage';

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
  const when = `${sameDay ? 'aujourd’hui' : `le ${day.format(end)}`} vers ${time.format(end).replace(':', ' h ')}`;
  if (over)
    return (
      <div className={own.countdown}>
        <p className={own.label} role="status">
          Le retour prévu {when} prend un peu plus de temps. Merci de votre patience.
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
      <p className={own.label}>Retour prévu {when}</p>
      {/* Read once, not every second: the figures are hidden from screen readers, the sentence above says it all. */}
      <ul className={own.units} aria-hidden="true">
        {units.map(([value, name]) => (
          <li key={name} className={own.unit}>
            <span className={own.value}>{String(value).padStart(2, '0')}</span>
            <span className={own.name}>{name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Mode maintenance (12/12/2026): what the three portals show while the API answers only the Directors and the Developers.
 * With « Retour prévu », a countdown (13/12/2026); « Réessayer » loads the page again, nothing typed was lost since
 * nothing could be sent; the firm stays reachable by phone and e-mail.
 */
export function PageMaintenance({ onRetry, endsAt = null }: { onRetry: () => void; endsAt?: string | null }) {
  return (
    <div data-brand className={css.root}>
      <main className={css.main}>
        <div className={page.step}>
          <div className={page.heading}>
            <h1>Legarec est en maintenance</h1>
            <p>Nous améliorons le service. Vos dossiers et vos paiements sont en sécurité, et rien de ce que vous avez saisi n’est perdu.</p>
          </div>
          {endsAt && <CompteARebours endsAt={endsAt} onRetry={onRetry} />}
          <Bouton icon="refresh" label="Réessayer" onPress={onRetry} layout={{ alignSelf: 'flex-start' }} />
          <div className={css.contact}>
            <p className={own.label}>Une question urgente ? Le cabinet reste joignable.</p>
            <div className={own.actions}>
              <Bouton variant="secondary" icon="phone" label={`Appeler le ${PHONE}`} href={toTelHref(PHONE)} />
              <Bouton
                variant="secondary"
                icon="mail"
                label="Écrire au support"
                href={`mailto:${SUPPORT}?subject=${encodeURIComponent('Legarec en maintenance')}`}
              />
            </div>
          </div>
        </div>
      </main>
      <PiedDePage />
    </div>
  );
}

/** The portal as it is, or its maintenance page while the API says so. */
export function SaufMaintenance({ children }: { children: ReactNode }) {
  const closed = useSyncExternalStore(onMaintenance, underMaintenance);
  const endsAt = useSyncExternalStore(onMaintenance, maintenanceEndsAt);
  return closed ? <PageMaintenance endsAt={endsAt} onRetry={reload} /> : children;
}

const reload = () => window.location.reload();
