import { formatPhone } from '@legarec/contracts';
import { useId, useState, type ChangeEvent, type HTMLInputAutoCompleteAttribute, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { ChampDate } from './ChampDate';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
import { Information } from './Information';
import { useListe } from './liste';
import css from './Champ.module.css';
import selection from './Selection.module.css';
import { Input, NativeSelect, Textarea } from './shadcn/input';
import { Label } from './shadcn/label';
import type { LayoutProps } from './types';

export { parseDate } from './ChampDate';

type Option = string | { value: string; label: string };
/** A proposal under the field: picked with the arrows and Entrée, or with a click. */
export interface Suggestion {
  value: string;
  label: string;
  hint?: string;
}
/**
 * The formats an identifier is typed in: the groups are written while typing, a paste with or without its spaces fills
 * the field, and what `onChange` gives is the text shown, spaces included, as a person would have typed it.
 */
export type MasqueChamp = 'siret' | 'siren' | 'iban' | 'postalCode' | 'vat' | 'bic';
/** 9: a digit; a: a letter; *: either; ?: what follows may be left out; anything else is written between the groups. */
const MASKS: Record<MasqueChamp, { mask: string; upper?: boolean }> = {
  siret: { mask: '999 999 999 99999' },
  siren: { mask: '999 999 999' },
  // Groups of four; 15 characters at least (Norway), 34 at most; a French IBAN has 27.
  iban: { mask: 'aa99 **** **** ***?* **** **** **** **** **', upper: true },
  postalCode: { mask: '99999' },
  // « FR 12 512 384 920 » (20/12/2026): FR, its key of two characters, then the SIREN by groups of three.
  vat: { mask: 'aa ** 999 999 999', upper: true },
  // « BNPAFRPPXXX »: 4 letters of the bank, 2 of the country, 2 of the place, then 3 of the branch, or none.
  bic: { mask: 'aaaaaa**?***', upper: true },
};
const SLOTS: Record<string, RegExp> = { '9': /\d/u, a: /[a-z]/iu, '*': /[a-z\d]/iu };
/** « 51238492000027 » or « 512 384 920 00027 » → « 512 384 920 00027 »: a value written in the groups of its format. */
export function masked(value: string, mask: MasqueChamp): string {
  const { mask: pattern, upper } = MASKS[mask];
  const typed = [...(upper ? value.toUpperCase() : value)].filter((char) => /[a-z\d]/iu.test(char));
  let out = '';
  let next = 0;
  for (const slot of pattern.replace('?', '')) {
    if (next >= typed.length) break;
    const kind = SLOTS[slot];
    if (!kind) {
      out += slot;
      continue;
    }
    // A character that does not fit its place is left out, as a letter in a SIRET.
    while (next < typed.length && !kind.test(typed[next]!)) next += 1;
    if (next >= typed.length) break;
    out += typed[next];
    next += 1;
  }
  return out.trimEnd();
}
export interface ChampProps extends LayoutProps {
  label: string;
  type?: 'text' | 'email' | 'tel' | 'password' | 'number' | 'search' | 'date' | 'time' | 'url' | 'select' | 'textarea';
  value: string;
  placeholder?: string;
  help?: string;
  /** Why it is asked or who sees it, behind an « i » beside the label. What must be typed stays in `help`. */
  info?: string;
  error?: string;
  options?: Option[];
  required?: boolean;
  optional?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  mono?: boolean;
  size?: 'md' | 'lg';
  prefix?: string;
  suffix?: string;
  /** Control drawn inside the field, at its end: the button that shows a password. */
  action?: ReactNode;
  rows?: number;
  hideLabel?: boolean;
  fieldId?: string;
  autocomplete?: HTMLInputAutoCompleteAttribute;
  inputMode?: InputHTMLAttributes<HTMLInputElement>['inputMode'];
  maxLength?: number;
  spellCheck?: boolean;
  autoFocus?: boolean;
  /** Says « Majuscules activées » while Caps Lock is on; by default for a password, even while it is shown. */
  capsLockWarning?: boolean;
  /** An identifier typed in its groups: SIRET, SIREN, IBAN, postal code. */
  mask?: MasqueChamp;
  /** Proposals while typing (an address of the Base Adresse Nationale…); typing anything else stays possible. */
  suggestions?: { items: Suggestion[]; label: string; onPick: (value: string) => void };
  onChange?: (value: string) => void;
  onBlur?: () => void;
}

export function Champ(props: ChampProps) {
  const auto = useId();
  const id = props.fieldId ?? auto;
  const { label, type = 'text', value, help, error, prefix, suffix, size = 'md' } = props;
  const [capsLock, setCapsLock] = useState(false);
  const proposals = props.suggestions?.items ?? [];
  const pick = (index: number) => {
    const item = proposals[index];
    if (item) props.suggestions?.onPick(item.value);
    liste.close();
  };
  const liste = useListe({ count: proposals.length, onPick: pick });
  const watchCaps = props.capsLockWarning ?? type === 'password';
  const describedBy =
    [error ? `${id}-err` : help ? `${id}-help` : undefined, watchCaps && capsLock ? `${id}-caps` : undefined].filter(Boolean).join(' ') || undefined;
  // Read on every key, Caps Lock included: no event says it changed while the field had no focus.
  const readCaps = (event: KeyboardEvent<HTMLInputElement>) => setCapsLock(event.getModifierState('CapsLock'));
  const blur = () => {
    setCapsLock(false);
    // A phone number is written the way of the firm once typed: « +33 6 12 34 56 78 » becomes « 06 12 34 56 78 ».
    if (type === 'tel' && !props.readOnly && value.trim()) {
      const written = formatPhone(value.trim());
      if (written !== value) props.onChange?.(written);
    }
    props.onBlur?.();
  };
  // What every kind of field shares: its name, its state, what describes it (19/12/2026: native fields, shadcn/ui's way).
  const shared = {
    id,
    value,
    className: css.input,
    disabled: props.disabled,
    required: props.required,
    'aria-label': props.hideLabel ? label : undefined,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    'data-invalid': error ? true : undefined,
    'data-autofocus': props.autoFocus || undefined,
    // An IBAN, a SIRET: figures in the typeface of the application. A code or a password shown: each sign told from the others.
    'data-mono': (props.mono && !props.mask) || undefined,
    'data-size': size,
    'data-readonly': props.readOnly || undefined,
    'data-action': props.action ? true : undefined,
    onBlur: blur,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => props.onChange?.(event.currentTarget.value),
  };
  const field =
    type === 'select' ? (
      <NativeSelect {...shared} className={`${css.input} ${selection.selection}`}>
        {(props.options ?? []).map((option) => {
          const { value: key, label: text } = typeof option === 'string' ? { value: option, label: option } : option;
          return (
            <option key={key} value={key}>
              {text}
            </option>
          );
        })}
      </NativeSelect>
    ) : type === 'textarea' ? (
      <Textarea
        {...shared}
        rows={props.rows ?? 4}
        placeholder={props.placeholder}
        readOnly={props.readOnly}
        maxLength={props.maxLength}
        spellCheck={props.spellCheck}
        data-area
      />
    ) : type === 'date' ? (
      <ChampDate
        id={id}
        value={value}
        onChange={props.onChange}
        onBlur={blur}
        placeholder={props.placeholder}
        disabled={props.disabled}
        required={props.required}
        readOnly={props.readOnly}
        invalid={!!error}
        ariaLabel={shared['aria-label']}
        describedBy={describedBy}
        size={size}
      />
    ) : props.mask ? (
      <Input
        {...shared}
        value={masked(value, props.mask)}
        onChange={(event) => props.onChange?.(masked(event.currentTarget.value, props.mask!))}
        type="text"
        placeholder={props.placeholder}
        readOnly={props.readOnly}
        autoComplete={props.autocomplete ?? 'off'}
        inputMode={props.mask === 'iban' || props.mask === 'vat' || props.mask === 'bic' ? 'text' : 'numeric'}
        spellCheck={false}
      />
    ) : props.suggestions ? (
      <>
        <Input
          {...shared}
          {...liste.fieldProps()}
          type={type}
          placeholder={props.placeholder}
          readOnly={props.readOnly}
          maxLength={props.maxLength}
          // The browser would cover the proposals with its own.
          autoComplete="off"
          inputMode={props.inputMode}
          spellCheck={props.spellCheck}
          onChange={(event) => {
            props.onChange?.(event.currentTarget.value);
            liste.show();
          }}
          onFocus={liste.show}
          onBlur={() => {
            liste.close();
            props.onBlur?.();
          }}
        />
        {liste.open && proposals.length > 0 && (
          <div className={`${css.dropdown} ${css.below}`}>
            <div role="listbox" id={liste.listId} aria-label={props.suggestions.label}>
              {proposals.map((item, index) => (
                <div key={item.value} {...liste.optionProps(index)} className={css.option}>
                  <span>
                    <TexteIdentifiants text={item.label} />
                  </span>
                  {item.hint && (
                    <span className={css.optionHint}>
                      {' '}
                      <TexteIdentifiants text={item.hint} />
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </>
    ) : (
      <Input
        {...shared}
        type={type}
        placeholder={props.placeholder}
        readOnly={props.readOnly}
        maxLength={props.maxLength}
        autoComplete={props.autocomplete}
        inputMode={props.inputMode}
        spellCheck={props.spellCheck}
        onKeyDown={watchCaps ? readCaps : undefined}
        onKeyUp={watchCaps ? readCaps : undefined}
      />
    );
  return (
    <div className={css.root} style={props.layout}>
      {!props.hideLabel && (
        <span className={css.labelRow}>
          <Label htmlFor={id} className={css.label}>
            {label}
            {props.required && (
              <span aria-hidden className={css.required}>
                {' '}
                *
              </span>
            )}
            {props.optional && !props.required && <span className={css.optional}> (facultatif)</span>}
          </Label>
          {props.info && <Information title={label}>{props.info}</Information>}
        </span>
      )}
      <div className={css.row}>
        {prefix && <span className={css.affix}>{prefix}</span>}
        {type === 'date' ? field : <div className={css.wrapper}>{field}</div>}
        {props.action && <span className={css.action}>{props.action}</span>}
        {suffix && <span className={css.affix}>{suffix}</span>}
      </div>
      {watchCaps && (
        // Present but empty while Caps Lock is off: a live region is announced only if it exists before its text changes.
        <span id={`${id}-caps`} aria-live="polite" className={css.caps}>
          {capsLock && (
            <>
              <Icone icon="alert" size={14} />
              Majuscules activées
            </>
          )}
        </span>
      )}
      {help && !error && (
        <span id={`${id}-help`} className={css.help}>
          <TexteIdentifiants text={help} />
        </span>
      )}
      {error && (
        <span id={`${id}-err`} role="alert" className={css.error}>
          <Icone icon="alert" size={14} />
          {error}
        </span>
      )}
    </div>
  );
}
