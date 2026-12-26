import css from './Case.module.css';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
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

/** A box to tick, drawn as the checkbox of shadcn/ui in the blue of Legarec (20/12/2026), over the box of the browser. */
export function Case({ checked, label, description, disabled, hideLabel, indeterminate, onToggle, identifiers, layout }: CaseProps) {
  return (
    <label className={css.root} data-alone={hideLabel || undefined} style={layout}>
      <input
        type="checkbox"
        className={css.input}
        checked={checked}
        disabled={disabled}
        aria-label={hideLabel ? label : undefined}
        ref={(node) => {
          if (node) node.indeterminate = !!indeterminate;
        }}
        onChange={(event) => onToggle?.(event.currentTarget.checked)}
      />
      {(checked || indeterminate) && (
        <span className={css.mark}>
          <Icone icon={indeterminate ? 'minus' : 'check'} size={14} stroke={3} />
        </span>
      )}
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
