import { Slider } from './shadcn/slider';

export interface CurseurProps {
  label: string;
  value: number;
  max: number;
  step?: number;
  /** The value as it is said: « 12 s sur 2 min 47 s ». */
  valueText?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

/** A value chosen on a line, from 0 to `max` (26/12/2026): arrows, Origine and Fin with the keyboard. */
export function Curseur({ label, value, max, step = 1, valueText, disabled, onChange }: CurseurProps) {
  return (
    <Slider
      aria-label={label}
      aria-valuetext={valueText}
      min={0}
      max={max}
      step={step}
      value={[value]}
      disabled={disabled}
      onValueChange={([next]) => next !== undefined && onChange(next)}
    />
  );
}
