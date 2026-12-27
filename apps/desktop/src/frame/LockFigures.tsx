import { Icone, timeText } from '@legarec/ui';
import { useEffect, useState } from 'react';
import { native, type LockedDay } from '../native/bridge';
import { COUNTERS } from './counters';
import css from './LockFigures.module.css';

/**
 * What waits behind the lock screen (27/12/2026, request of the user): five numbers, neither a name nor an amount. The API answers
 * nothing more once locked: they are those of the last reading, which the native side alone keeps, with its time.
 */
export function LockFigures() {
  const [day, setDay] = useState<LockedDay | null>(null);
  useEffect(() => {
    let there = true;
    void native.lockedDay().then(
      (found) => there && setDay(found),
      () => undefined,
    );
    return () => {
      there = false;
    };
  }, []);
  if (!day) return null;
  const at = new Date(day.at * 1000).toISOString();
  return (
    <section aria-label="À traiter à votre retour" data-dark className={css.root}>
      <ul className={css.list}>
        {COUNTERS.map(({ key, label, icon }) => (
          <li key={key} data-none={day[key] === 0 || undefined}>
            <span className={css.count}>
              <Icone icon={icon} size={16} />
              <strong>{day[key].toLocaleString('fr-FR')}</strong>
            </span>
            <span className={css.label}>{label}</span>
          </li>
        ))}
      </ul>
      <p className={css.when}>
        Relevé à <time dateTime={at}>{timeText(at)}</time>
      </p>
    </section>
  );
}
