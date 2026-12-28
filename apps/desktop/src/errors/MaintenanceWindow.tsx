import { maintenanceMoment } from '@legarec/contracts';
import { toTelHref } from '@legarec/platform';
import { Bouton, CadreMarine, Icone, titreDePage, type PageMaintenanceProps } from '@legarec/ui';
import { useEffect, useId, useRef, useState } from 'react';
import css from './Failure.module.css';

const PHONE = '01 87 88 02 98';
const SUPPORT = 'support@legarec.fr';
const TITLE = 'Legarec est en maintenance';

/** « dans 2 h 05 », « dans 25 min », « dans moins d’une minute »: what is left, as a software says it, without a ticking clock. */
export function leftText(end: number, now: number): string {
  const minutes = Math.ceil((end - now) / 60_000);
  if (minutes <= 1) return 'dans moins d’une minute';
  if (minutes < 60) return `dans ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 48) return `dans ${Math.floor(hours / 24)} jours`;
  return `dans ${hours} h ${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * The maintenance of the service, in the window of the application (28/12/2026): on the navy of the sign-in, with what the
 * firm wrote and when the service comes back. At the time said, the application asks once by itself; « Réessayer » asks at
 * once. Nothing typed is lost, since nothing could be sent.
 */
export function MaintenanceWindow({ onRetry, endsAt = null, startsAt = null, message = null }: PageMaintenanceProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const end = endsAt ? Date.parse(endsAt) : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    document.title = titreDePage(TITLE);
  }, []);
  useEffect(() => {
    if (end === null) return;
    const tick = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(tick);
  }, [end]);
  const over = end !== null && now >= end;
  useEffect(() => {
    if (over) onRetry();
  }, [over, onRetry]);
  return (
    <CadreMarine>
      <main className={css.card}>
        <section className={css.block} aria-labelledby={id} data-failure="maintenance">
          <span aria-hidden className={css.icon} data-tone="warning">
            <Icone icon="tool" size={24} stroke={1.8} />
          </span>
          <h1 ref={heading} id={id} tabIndex={-1} className={css.title}>
            {TITLE}
          </h1>
          <p className={css.text}>Le service est en cours d’amélioration. Vos dossiers sont en sécurité, et rien de ce que vous avez saisi n’est perdu.</p>
          {message && (
            <div className={css.message}>
              <span>Message du cabinet</span>
              <p>{message}</p>
            </div>
          )}
          {endsAt &&
            end !== null &&
            (over ? (
              <p className={css.back} role="status">
                Le retour prévu {maintenanceMoment(endsAt, now)} prend un peu plus de temps.
              </p>
            ) : (
              <p className={css.back}>
                <Icone icon="clock" size={16} />
                Retour prévu {maintenanceMoment(endsAt, now)}
                <span>{leftText(end, now)}</span>
              </p>
            ))}
          {startsAt && <p className={css.since}>Maintenance commencée {maintenanceMoment(startsAt, now)}.</p>}
          <div className={css.actions}>
            <Bouton icon="refresh" label="Réessayer" onPress={onRetry} />
          </div>
          <div className={css.foot}>
            <p>Une question urgente ? Le cabinet reste joignable.</p>
            <div className={css.links}>
              <Bouton variant="link" size="sm" icon="phone" label={`Appeler le ${PHONE}`} href={toTelHref(PHONE)} />
              <Bouton
                variant="link"
                size="sm"
                icon="mail"
                label="Écrire au support"
                href={`mailto:${SUPPORT}?subject=${encodeURIComponent('Legarec en maintenance')}`}
              />
            </div>
          </div>
        </section>
      </main>
    </CadreMarine>
  );
}
