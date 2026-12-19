import { NumberInput } from '@mantine/core';
import { centsMark } from '@legarec/contracts';
import { useId } from 'react';
import { CadreChamp, describedByOf } from './CadreChamp';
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
   * `digits`: a number that names something (a cheque, an extension of 3CX, 19/12/2026): digits only, no grouping, no
   * decimal, no sign, the leading zeros kept, `maxLength` digits at most.
   */
  kind?: 'amount' | 'number' | 'digits';
  /** Digits at most, for `digits`. */
  maxLength?: number;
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

/** « 1 250,50 € » → « 1250.50 », the numeric text NumberInput reads; anything that is not a number is kept for it to refuse. */
export function numericText(value: string): string {
  return value.replace(/[\s\u00a0\u202f€%]/gu, '').replace(',', '.');
}

/**
 * A number typed in French (NumberInput of Mantine, drawn as `Champ`): the thousands grouped by a narrow no-break space
 * while typing, the decimal mark of the firm for an amount, the comma for anything else; the arrows of the keyboard add or
 * take away `step`, within `min` and `max`.
 */
export function ChampNombre(props: ChampNombreProps) {
  const auto = useId();
  const id = props.fieldId ?? auto;
  const { label, help, error, kind = 'number', size = 'md' } = props;
  const mark = kind === 'amount' ? centsMark() : ',';
  const digits = kind === 'digits';
  const allowDecimal = !digits && (props.allowDecimal ?? kind === 'amount');
  const describedBy = describedByOf(id, help, error);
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
        <NumberInput
          id={id}
          unstyled
          value={digits ? props.value.replace(/\D/gu, '') : numericText(props.value)}
          valueIsNumericString
          onChange={(next) => props.onChange(next === '' ? '' : digits ? String(next) : String(next).replace('.', mark))}
          onBlur={() => {
            // An amount with cents keeps both once typed: « 1250.5 » becomes « 1250.50 ». Given even when unchanged: Mantine
            // has just trimmed the trailing zero of « 1250.50 », and the last value given wins.
            const typed = numericText(props.value);
            const cents = /^(-?\d+)\.(\d{1,2})$/u.exec(typed);
            if (kind === 'amount' && cents) props.onChange(`${cents[1]}${mark}${cents[2]!.padEnd(2, '0')}`);
            props.onBlur?.();
          }}
          min={props.min}
          max={props.max}
          step={props.step}
          allowDecimal={allowDecimal}
          decimalScale={props.decimalScale ?? (kind === 'amount' ? 2 : undefined)}
          decimalSeparator={mark}
          allowedDecimalSeparators={['.', ',']}
          thousandSeparator={' '}
          allowNegative={props.allowNegative ?? (props.min === undefined || props.min < 0)}
          // Nothing typed is changed behind the person's back: `min` and `max` bound the arrows, the checks of the form say the rest.
          clampBehavior="none"
          hideControls
          placeholder={props.placeholder}
          disabled={props.disabled}
          readOnly={props.readOnly}
          required={props.required}
          autoFocus={props.autoFocus}
          inputMode={allowDecimal ? 'decimal' : 'numeric'}
          autoComplete="off"
          aria-label={props.hideLabel ? label : undefined}
          error={error ? true : undefined}
          classNames={{ input: css.input, wrapper: css.wrapper, root: css.wrapper }}
          // Through `attributes`: Mantine writes its own `aria-describedby` over a prop of the same name.
          attributes={{
            input: {
              'aria-describedby': describedBy,
              'data-invalid': error ? true : undefined,
              'data-size': size,
              'data-readonly': props.readOnly || undefined,
            },
          }}
        />
        {props.suffix && <span className={css.affix}>{props.suffix}</span>}
      </div>
    </CadreChamp>
  );
}
