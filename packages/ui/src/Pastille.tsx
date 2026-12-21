import { DropdownMenu } from 'radix-ui';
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
  /** What a screen reader hears, before the current status: « Statut de la facture F-2026-0712 ». */
  label: string;
  value: T;
  options: { value: T; label: string; tone: Tone }[];
  onChange: (value: T) => void;
}

/**
 * The pill of the current status, which opens the others (17/12/2026). A menu of Radix since 20/12/2026 (« Améliorer
 * sélecteurs statut »): each status in its colour, the current one ticked; arrows, Entrée and Échap as in « Plus d’actions »,
 * the focus back on the pill. Not modal, so that a table drawing its cells again never traps the page.
 */
export function ChoixPastille<T extends string>({ label, value, options, onChange }: ChoixPastilleProps<T>) {
  const current = options.find((option) => option.value === value) ?? options[0]!;
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        className={`${tones.tone} ${css.root} ${css.button} ${css.choice}`}
        data-tone={current.tone}
        aria-label={`${label} : ${current.label}`}
      >
        <span className={css.label}>{current.label}</span>
        <Icone icon="chevron-down" size={14} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content className={css.menu} align="start" sideOffset={4} collisionPadding={8} style={{ zIndex: 300 }}>
        <DropdownMenu.RadioGroup value={value} onValueChange={(next) => next !== value && onChange(next as T)}>
          {options.map((option) => (
            <DropdownMenu.RadioItem key={option.value} value={option.value} className={css.item}>
              <span aria-hidden className={`${tones.tone} ${css.dot}`} data-tone={option.tone} />
              <span className={css.itemLabel}>{option.label}</span>
              <DropdownMenu.ItemIndicator className={css.tick}>
                <Icone icon="check" size={16} />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.RadioItem>
          ))}
        </DropdownMenu.RadioGroup>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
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
