import type { ReactNode } from 'react';
import css from './BoutonRadio.module.css';
import { RadioGroup, RadioGroupIndicator, RadioGroupItem } from './shadcn/radio-group';

export interface GroupeRadioProps<T extends string> {
  /** What is chosen: « Type de débiteur ». */
  label: string;
  value: T | '';
  disabled?: boolean;
  /** Without it, the choices stay in the layout of what is around the group. */
  className?: string;
  onChange: (value: T) => void;
  children: ReactNode;
}

/** One choice among several (26/12/2026, the radio group of shadcn/ui in place of the browser's circles). The arrows go from one to the next. */
export function GroupeRadio<T extends string>({ label, value, disabled, className = 'contents', onChange, children }: GroupeRadioProps<T>) {
  return (
    <RadioGroup aria-label={label} value={value} disabled={disabled} className={className} onValueChange={(next) => onChange(next as T)}>
      {children}
    </RadioGroup>
  );
}

/** The circle of a choice, inside the `<label>` that says it. */
export function BoutonRadio({ value, className, describedBy }: { value: string; className?: string; describedBy?: string }) {
  return (
    <RadioGroupItem value={value} aria-describedby={describedBy} className={`${css.radio} ${className ?? ''}`}>
      <RadioGroupIndicator className={css.dot} />
    </RadioGroupItem>
  );
}
