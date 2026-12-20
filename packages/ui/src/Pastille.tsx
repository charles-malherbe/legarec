import { UnstyledButton } from './shadcn/unstyled-button';
import { Icone } from './Icone';
import css from './Pastille.module.css';
import tones from './tones.module.css';
import type { Tone } from './types';

export interface PastilleProps {
  label: string;
  tone?: Tone;
}

/** A status as a coloured pill (17/12/2026; no longer Mantine's Pill, 19/12/2026): one colour per kind, from the tones of the theme. */
export function Pastille({ label, tone = 'neutral' }: PastilleProps) {
  return (
    <span className={`${tones.tone} ${css.root}`} data-tone={tone}>
      <span className={css.label}>{label}</span>
    </span>
  );
}

export interface ChoixPastilleProps<T extends string> {
  /** What a screen reader hears on the list: « Statut de la facture F-2026-0712 ». */
  label: string;
  value: T;
  options: { value: T; label: string; tone: Tone }[];
  onChange: (value: T) => void;
}

/**
 * The pill of the current status, which is also the list of the others (17/12/2026): a list of the system drawn as the
 * pill, in the colour of the status chosen. Keyboard, screen readers and phones get the list they know; nothing closes
 * when a table draws its cells again.
 */
export function ChoixPastille<T extends string>({ label, value, options, onChange }: ChoixPastilleProps<T>) {
  const current = options.find((option) => option.value === value) ?? options[0]!;
  return (
    <span className={`${tones.tone} ${css.root} ${css.button} ${css.choice}`} data-tone={current.tone}>
      <select
        aria-label={label}
        className={css.select}
        value={value}
        onChange={(event) => onChange(options.find((option) => option.value === event.target.value)!.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <Icone icon="chevron-down" size={14} />
    </span>
  );
}

export interface FiltrePastillesProps<T extends string> {
  /** The name of the group: « Statut des factures ». */
  label: string;
  /** « Tous les statuts », the first choice, shown with no colour. */
  allLabel: string;
  value: T | null;
  options: { value: T; label: string; tone: Tone }[];
  onChange: (value: T | null) => void;
}

/** A filter made of pills (17/12/2026): one pressed at a time, « Tous » first; the colours match the list. */
export function FiltrePastilles<T extends string>({ label, allLabel, value, options, onChange }: FiltrePastillesProps<T>) {
  return (
    <div role="group" aria-label={label} className={css.filter}>
      <UnstyledButton className={`${tones.tone} ${css.root} ${css.button}`} data-tone="neutral" aria-pressed={value === null} onClick={() => onChange(null)}>
        <span className={css.label}>{allLabel}</span>
      </UnstyledButton>
      {options.map((option) => (
        <UnstyledButton
          key={option.value}
          className={`${tones.tone} ${css.root} ${css.button}`}
          data-tone={option.tone}
          aria-pressed={value === option.value}
          onClick={() => onChange(value === option.value ? null : option.value)}
        >
          <span className={css.label}>{option.label}</span>
        </UnstyledButton>
      ))}
    </div>
  );
}
