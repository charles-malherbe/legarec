import { useId, type ReactNode } from 'react';
import { Badge } from './Badge';
import { Champ, type ChampProps } from './Champ';
import { explained, Information } from './Information';
import { Interrupteur } from './Interrupteur';
import css from './Reglage.module.css';
import type { LayoutProps, Tone } from './types';

export interface ReglageProps extends LayoutProps {
  label: string;
  /** Two short lines at most on the page: longer, it goes behind an « i » beside the label. */
  description?: string;
  kind?: 'switch' | 'value' | 'text' | 'select' | 'custom';
  checked?: boolean;
  locked?: boolean;
  value?: string;
  options?: ChampProps['options'];
  status?: string;
  statusTone?: Tone;
  badge?: string;
  badgeTone?: Tone;
  suffix?: string;
  /** `text`: an example of the value expected, shown while the field is empty. */
  placeholder?: string;
  mono?: boolean;
  /** A short value (« 2 », « 6 mois »): a narrow field instead of a wide one. */
  narrow?: boolean;
  /** `custom`: fields of their own (an address, hours), as wide as a text field may be. */
  wide?: boolean;
  disabled?: boolean;
  first?: boolean;
  fieldId?: string;
  error?: string;
  onToggle?: (next: boolean) => void;
  onChange?: (value: string) => void;
  children?: ReactNode;
}

export function Reglage(props: ReglageProps) {
  const auto = useId();
  const id = props.fieldId ?? auto;
  const { kind = 'switch', label } = props;
  const field = kind === 'text' || kind === 'select';
  const { description, info } = explained(props.description);
  return (
    <div className={css.root} data-first={props.first || undefined} style={props.layout}>
      <div className={css.text}>
        <div className={css.heading}>
          <span className={css.named}>
            {field ? (
              <label htmlFor={id} className={css.label}>
                {label}
              </label>
            ) : (
              <span className={css.label}>{label}</span>
            )}
            {info && <Information title={label}>{info}</Information>}
          </span>
          {props.badge && <Badge label={props.badge} tone={props.badgeTone ?? 'neutral'} />}
          {/* A switch always on says why it cannot be turned off, not only in its tooltip. */}
          {!props.badge && kind === 'switch' && props.locked && props.checked && <Badge label="Obligatoire" tone="neutral" />}
        </div>
        {description && <span className={css.description}>{description}</span>}
      </div>
      <div className={css.control} data-field={field || props.wide || undefined} data-wide={props.wide || undefined} data-narrow={props.narrow || undefined}>
        {kind === 'switch' && (
          <Interrupteur checked={!!props.checked} locked={props.locked} label={label} disabled={props.disabled} onToggle={props.onToggle} />
        )}
        {kind === 'value' && <span className={css.value}>{props.value}</span>}
        {props.status && <Badge label={props.status} tone={props.statusTone ?? 'neutral'} />}
        {field && (
          <Champ
            fieldId={id}
            type={kind === 'select' ? 'select' : 'text'}
            value={props.value ?? ''}
            options={props.options}
            suffix={props.suffix}
            placeholder={props.placeholder}
            mono={props.mono}
            hideLabel
            label={label}
            error={props.error}
            disabled={props.disabled}
            onChange={props.onChange}
            layout={{ flex: 1 }}
          />
        )}
        {props.children}
      </div>
    </div>
  );
}
