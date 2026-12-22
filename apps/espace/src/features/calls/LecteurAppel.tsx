import { Bouton } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { clock } from './callMachine';
import css from './LecteurAppel.module.css';

export const SPEEDS = [1, 1.25, 1.5, 2] as const;
const STEP = 10;
const spoken = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return minutes ? `${minutes} min ${rest} s` : `${rest} s`;
};

export interface LecteurAppelProps {
  /** Which call, for screen readers: « appel de 14:32, Bâtiplus SAS ». */
  name: string;
  /** Writes the name above the track: for a player set apart from its call. */
  caption?: boolean;
  playing: boolean;
  position: number;
  seconds: number;
  rate: number;
  onToggle: () => void;
  onSeek: (position: number) => void;
  onRate: (rate: number) => void;
  onClose?: () => void;
}

/**
 * The player of a call recorded (22/12/2026): play, pause where it was, move in the recording, ten seconds back or on, and
 * its speed. It draws only: what plays is `useRecording`, or the clock of the demonstration.
 */
export function LecteurAppel({ name, caption, playing, position, seconds, rate, onToggle, onSeek, onRate, onClose }: LecteurAppelProps) {
  const at = Math.min(position, seconds);
  const move = (by: number) => onSeek(Math.max(0, Math.min(seconds, at + by)));
  const next = SPEEDS[(SPEEDS.indexOf(rate as (typeof SPEEDS)[number]) + 1) % SPEEDS.length]!;
  return (
    <div role="group" aria-label={`Lecteur : ${name}`} className={css.root}>
      <Bouton variant="primary" icon={playing ? 'pause' : 'play'} iconOnly label={playing ? 'Mettre en pause' : 'Lire l’enregistrement'} onPress={onToggle} />
      <div className={css.track}>
        {caption && <strong className={css.caption}>{name.charAt(0).toLocaleUpperCase('fr-FR') + name.slice(1)}</strong>}
        <input
          type="range"
          className={css.range}
          aria-label="Position dans l’enregistrement"
          aria-valuetext={`${spoken(at)} sur ${spoken(seconds)}`}
          min={0}
          max={Math.max(1, Math.floor(seconds))}
          step={1}
          value={Math.floor(at)}
          disabled={!seconds}
          onChange={(event) => onSeek(Number(event.target.value))}
        />
        <span className={`${layout.hint} ${css.time}`}>
          {clock(Math.floor(at))} / {clock(Math.floor(seconds))}
        </span>
      </div>
      <div className={css.tools}>
        <Bouton variant="ghost" size="xs" label="Reculer 10 s" ariaLabel="Reculer de 10 secondes" disabled={at <= 0} onPress={() => move(-STEP)} />
        <Bouton variant="ghost" size="xs" label="Avancer 10 s" ariaLabel="Avancer de 10 secondes" disabled={at >= seconds} onPress={() => move(STEP)} />
        <Bouton
          variant="ghost"
          size="xs"
          label={`${rate.toLocaleString('fr-FR')} ×`}
          ariaLabel={`Vitesse ${rate.toLocaleString('fr-FR')} ×, passer à ${next.toLocaleString('fr-FR')} ×`}
          onPress={() => onRate(next)}
        />
        {onClose && <Bouton variant="ghost" size="xs" label="Fermer" ariaLabel="Fermer le lecteur" onPress={onClose} />}
      </div>
    </div>
  );
}
