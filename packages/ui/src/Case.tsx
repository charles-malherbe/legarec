import css from './Case.module.css';
import { TexteIdentifiants } from './Identifiant';
import { Checkbox } from './shadcn/checkbox';
import type { LayoutProps } from './types';

export interface CaseProps extends LayoutProps {
  checked: boolean;
  label: string;
  description?: string;
  disabled?: boolean;
  hideLabel?: boolean;
  indeterminate?: boolean;
  onToggle?: (next: boolean) => void;
  /** Numbers written in `label` whatever their shape (invoice numbers of digits alone): kept from the click-to-call extension. */
  identifiers?: string[];
}

/** A box to tick: the checkbox of shadcn/ui (26/12/2026) in the blue of Legarec. */
/** The box alone, inside a `<label>` whose words the screen draws. */
export function CaseSeule({ checked, onToggle }: { checked: boolean; onToggle: (next: boolean) => void }) {
  return <Checkbox className={css.input} checked={checked} onCheckedChange={(next) => onToggle(next === true)} />;
}

export function Case({ checked, label, description, disabled, hideLabel, indeterminate, onToggle, identifiers, layout }: CaseProps) {
  return (
    <label className={css.root} data-alone={hideLabel || undefined} style={layout}>
      <Checkbox
        className={css.input}
        checked={indeterminate ? 'indeterminate' : checked}
        disabled={disabled}
        aria-label={hideLabel ? label : undefined}
        // Some ticked, some not: a click ticks them all.
        onCheckedChange={(next) => onToggle?.(next === true)}
      />
      {!hideLabel && (
        <span className={css.text}>
          <span className={css.label}>
            <TexteIdentifiants text={label} values={identifiers} />
          </span>
          {description && (
            <span className={css.description}>
              <TexteIdentifiants text={description} />
            </span>
          )}
        </span>
      )}
    </label>
  );
}
