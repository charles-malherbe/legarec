import { useId, useState } from 'react';
import champ from './Champ.module.css';
import css from './ChampCouleur.module.css';

/** « #002B74 »; a colour picker always gives this form. */
export const isHexColour = (value: string) => /^#[\da-f]{6}$/iu.test(value);
/** « 002b74 » or « #002b74 » → « #002B74 ». */
const written = (value: string) =>
  `#${value
    .replace(/[^\da-f]/giu, '')
    .slice(0, 6)
    .toUpperCase()}`;

/** A colour chosen in the picker of the system, or typed as the charter of a company gives it (26/12/2026). */
export function ChampCouleur({ label, value, help, onChange }: { label: string; value: string; help?: string; onChange: (value: string) => void }) {
  const id = useId();
  /** While it is not a colour yet, only this field knows it. */
  const [typing, setTyping] = useState<string | null>(null);
  return (
    <div className={champ.root}>
      <label className={champ.label} htmlFor={id}>
        {label}
      </label>
      <div className={css.row}>
        <input
          type="color"
          className={css.swatch}
          aria-label={`${label} : choisir dans la palette`}
          value={value}
          onChange={(event) => {
            setTyping(null);
            onChange(written(event.currentTarget.value));
          }}
        />
        <input
          id={id}
          className={champ.input}
          value={typing ?? value}
          maxLength={7}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={help ? `${id}-help` : undefined}
          onChange={(event) => {
            const next = written(event.currentTarget.value);
            setTyping(next);
            if (isHexColour(next)) onChange(next);
          }}
          onBlur={() => setTyping(null)}
        />
      </div>
      {help && (
        <span id={`${id}-help`} className={champ.help}>
          {help}
        </span>
      )}
    </div>
  );
}
