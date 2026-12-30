import { centsMark } from '@legarec/contracts';
import { useId } from 'react';
import { CadreChamp, describedByOf } from './CadreChamp';
import { Input } from './shadcn/input';
import css from './Champ.module.css';
import type { LayoutProps } from './types';

export interface ChampNombreProps extends LayoutProps {
  label: string;
  /**
   * The number as the screen holds it, a text: « 1250.50 », « 1 250,50 » or « 2,15 » are all read; « » is an empty field.
   * What `onChange` gives back is written with the decimal mark of `kind`, so that `parseCents` and the like read it as before.
   */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  /**
   * `amount`: euros, two decimals at most, the decimal mark chosen by the firm (`centsMark`, a point by default).
   * `number`: a rate, a count of days or months, a quantity: the comma of fr-FR.
   */
  kind?: 'amount' | 'number';
  min?: number;
  max?: number;
  step?: number;
  /** Written after the number, outside the field: « € », « % », « jours ». */
  suffix?: string;
  prefix?: string;
  /** Decimals accepted; for an amount, the default. */
  allowDecimal?: boolean;
  /** Decimals at most: 2 for an amount. */
  decimalScale?: number;
  allowNegative?: boolean;
  help?: string;
  error?: string;
  placeholder?: string;
  required?: boolean;
  optional?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  hideLabel?: boolean;
  autoFocus?: boolean;
  size?: 'md' | 'lg';
  fieldId?: string;
}

/** « 1 250,50 € » → « 1250.50 », the numeric text the field reads; anything that is not a number is kept for it to refuse. */
export function numericText(value: string): string {
  return value.replace(/[\s\u00a0\u202f€%]/gu, '').replace(',', '.');
}

const THIN = '\u202f';
/** What may be typed: digits, one decimal mark (a point or a comma), a minus first; the rest is left out. */
function cleaned(typed: string, { decimals, scale, negative }: { decimals: boolean; scale?: number; negative: boolean }): string {
  const text = typed.replace(/[\s\u00a0\u202f]/gu, '').replace(',', '.');
  const minus = negative && text.startsWith('-') ? '-' : '';
  const [whole = '', ...rest] = text.replace(/[^\d.]/gu, '').split('.');
  if (!decimals || rest.length === 0) return `${minus}${whole}`;
  const fraction = rest.join('');
  return `${minus}${whole}.${scale === undefined ? fraction : fraction.slice(0, scale)}`;
}
/** « 1250.5 » → « 1 250,5 »: the thousands grouped by a narrow no-break space, the decimal mark given. */
function grouped(numeric: string, mark: string): string {
  const match = /^(-?)(\d*)(\.?)(\d*)$/u.exec(numeric);
  if (!match) return numeric;
  const [, minus, whole, point, fraction] = match;
  return `${minus}${whole!.replace(/\B(?=(\d{3})+(?!\d))/gu, THIN)}${point ? mark : ''}${fraction}`;
}

/**
 * A number typed in French (19/12/2026: our own field, drawn as `Champ`, in place of Mantine's NumberInput): the
 * thousands grouped by a narrow no-break space while typing, the decimal mark of the firm for an amount, the comma for
 * anything else; the arrows of the keyboard add or take away `step`, within `min` and `max`. Nothing typed is changed
 * behind the person's back: `min` and `max` bound the arrows, the checks of the form say the rest.
 */
export function ChampNombre(props: ChampNombreProps) {
  const auto = useId();
  const id = props.fieldId ?? auto;
  const { label, help, error, kind = 'number', size = 'md' } = props;
  const mark = kind === 'amount' ? centsMark() : ',';
  const allowDecimal = props.allowDecimal ?? kind === 'amount';
  const rules = {
    decimals: allowDecimal,
    scale: props.decimalScale ?? (kind === 'amount' ? 2 : undefined),
    negative: props.allowNegative ?? (props.min === undefined || props.min < 0),
  };
  const describedBy = describedByOf(id, help, error);
  const numeric = cleaned(numericText(props.value), rules);
  const give = (next: string) => props.onChange(next === '' || next === '-' ? next : next.replace('.', mark));
  const step = (by: number) => {
    const now = Number(numeric) || 0;
    let next = now + by * (props.step ?? 1);
    if (props.min !== undefined) next = Math.max(props.min, next);
    if (props.max !== undefined) next = Math.min(props.max, next);
    give(String(Number(next.toFixed(10))));
  };
  return (
    <CadreChamp
      id={id}
      label={label}
      hideLabel={props.hideLabel}
      required={props.required}
      optional={props.optional}
      help={help}
      error={error}
      layout={props.layout}
    >
      <div className={css.row}>
        {props.prefix && <span className={css.affix}>{props.prefix}</span>}
        <div className={css.wrapper}>
          <Input
            id={id}
            className={css.input}
            type="text"
            value={grouped(numeric, mark)}
            onChange={(event) => give(cleaned(event.currentTarget.value, rules))}
            onKeyDown={(event) => {
              if (props.readOnly || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
              event.preventDefault();
              step(event.key === 'ArrowUp' ? 1 : -1);
            }}
            onBlur={() => {
              // An amount with cents keeps both once typed: « 1250.5 » becomes « 1250.50 ».
              const cents = /^(-?\d+)\.(\d{1,2})$/u.exec(numeric);
              if (kind === 'amount' && cents) props.onChange(`${cents[1]}${mark}${cents[2]!.padEnd(2, '0')}`);
              props.onBlur?.();
            }}
            placeholder={props.placeholder}
            disabled={props.disabled}
            readOnly={props.readOnly}
            required={props.required}
            autoFocus={props.autoFocus}
            inputMode={allowDecimal ? 'decimal' : 'numeric'}
            autoComplete="off"
            aria-label={props.hideLabel ? label : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            data-invalid={error ? true : undefined}
            data-size={size}
            data-readonly={props.readOnly || undefined}
          />
        </div>
        {props.suffix && <span className={css.affix}>{props.suffix}</span>}
      </div>
    </CadreChamp>
  );
}
