import { checkedPhone, formatPhone, phoneCountries, phoneE164 } from '@legarec/contracts';
import { AsYouType, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from './shadcn/popover';
import { Fragment, useId, useMemo, useRef, useState, type CSSProperties, type HTMLInputAutoCompleteAttribute } from 'react';
import { CadreChamp, describedByOf } from './CadreChamp';
import { filtrerChoix } from './ChampChoix';
import { Drapeau } from './Drapeau';
import { Icone } from './Icone';
import { useListe } from './liste';
import { Input } from './shadcn/input';
import css from './Champ.module.css';
import phone from './ChampTelephone.module.css';
import type { LayoutProps } from './types';

export interface ChampTelephoneProps extends LayoutProps {
  label: string;
  /** The number as the contracts hold it: « 06 12 34 56 78 » in France, « +32 2 123 45 67 » abroad (`formatPhone`). */
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  help?: string;
  /** Who sees the number, behind an « i » beside the label. */
  info?: string;
  error?: string;
  required?: boolean;
  optional?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  hideLabel?: boolean;
  size?: 'md' | 'lg';
  autoFocus?: boolean;
  /** Countries offered, ISO codes (« fr »): France alone where the contract takes only a number of France. */
  countries?: string[];
  /** Any number, typed whole: no country to pick, the flag follows the number (the keypad of Appels). */
  free?: boolean;
  autocomplete?: HTMLInputAutoCompleteAttribute;
  fieldId?: string;
}

const names = new Intl.DisplayNames(['fr'], { type: 'region' });
/** The name of a country in French (« Belgique »), its code when the browser does not know it. */
export const countryName = (country: { iso2: string; name: string }) => {
  try {
    return names.of(country.iso2.toUpperCase()) ?? country.name;
  } catch {
    return country.name;
  }
};
/** France first, then its French-speaking neighbours: the debtors of the firm, most of the time. */
const PREFERRED = ['fr', 'be', 'ch', 'lu', 'mc'];
const collator = new Intl.Collator('fr');

/** « 06 12 34 56 78 » → « +33612345678 », the number with its indicative; a number not complete yet is kept as typed. */
export function phoneRaw(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const e164 = phoneE164(trimmed);
  if (e164) return e164;
  const digits = trimmed.replace(/[^\d+]/gu, '');
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('00')) return `+${digits.slice(2)}`;
  return digits.startsWith('0') ? `+33${digits.slice(1)}` : digits ? `+33${digits}` : '';
}
/**
 * « +33612345678 » → « 06 12 34 56 78 » as the firm writes it; a number not complete yet (« + », « +35 ») is kept as typed,
 * so that an indicative can be typed whole.
 */
export function phoneValue(raw: string): string {
  return phoneE164(raw) ? formatPhone(raw) : raw;
}
/** An indicative alone, left when the field is left (« +33 », « + »): an empty field. */
const indicativeOnly = (value: string) => /^\+\d{0,3}$/u.test(value.trim());
/** « be » → « 32 ». */
const dialOf = (iso2: string) => {
  try {
    return getCountryCallingCode(iso2.toUpperCase() as CountryCode);
  } catch {
    return '';
  }
};
const codeOf = (iso2: string) => iso2.toUpperCase() as CountryCode;
const isInternational = (text: string) => /^\s*(\+|00)/u.test(text);
/** The country of a number complete and valid (« +32 2 123 45 67 » → « be »), else null. */
const countryOf = (value: string) => checkedPhone(value)?.country.toLowerCase() || null;
/** The number as its country writes it at home, beside its indicative (« +32 2 123 45 67 » → « 02 123 45 67 »). */
const nationalText = (value: string) => {
  const number = parsePhoneNumberFromString(value.replace(/\(0\)/u, ''), 'FR');
  return number?.isValid() ? number.formatNational() : value;
};
/** The number typed in a country, « +32… »; null when its numbering plan does not know it. */
const e164In = (text: string, country: string) => {
  const number = parsePhoneNumberFromString(text, codeOf(country));
  return number?.isValid() ? number.number : null;
};

/**
 * A phone number after the flag and the indicative of its country (24/12/2026), France by default: the country is picked in
 * a list searched in French, or found from an indicative typed whole. The number is typed as it is said at home, and kept
 * as the contracts expect it: « 06 12 34 56 78 » for France, « +32 2 123 45 67 » abroad.
 */
export function ChampTelephone(props: ChampTelephoneProps) {
  const auto = useId();
  const id = props.fieldId ?? auto;
  const { label, help, error, size = 'md' } = props;
  const describedBy = describedByOf(id, help, error);
  // Every country, in the order of their French names; France and its French-speaking neighbours first.
  const order = props.countries?.join(' ');
  const sorted = useMemo(() => {
    if (order) return order.split(' ');
    const all = phoneCountries().sort((first, second) =>
      collator.compare(countryName({ iso2: first, name: first }), countryName({ iso2: second, name: second })),
    );
    return [...PREFERRED, ...all.filter((country) => !PREFERRED.includes(country))];
  }, [order]);
  // One country, or any number typed whole: nothing to pick, and the value is the text as it is typed.
  const plain = props.free || props.countries?.length === 1;
  const first = props.countries?.[0] ?? 'fr';
  const [picked, setCountry] = useState(() => countryOf(props.value) ?? first);
  const [text, setText] = useState(() => nationalText(props.value));
  // The last number given to the page: another one coming back (a file opened, a form emptied) replaces the text.
  const [given, setGiven] = useState(props.value);
  if (!plain && phoneRaw(props.value) !== phoneRaw(given)) {
    setGiven(props.value);
    setText(nationalText(props.value));
    setCountry(countryOf(props.value) ?? picked);
  }
  const typedCountry = props.free && isInternational(props.value) ? (countryOf(props.value) ?? '') : first;
  const country = plain ? typedCountry : picked;
  const dial = dialOf(country);
  const [search, setSearch] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const give = (value: string) => {
    setGiven(value);
    props.onChange(value);
  };
  /** The text typed in a country; written in its groups while the caret is at its end, so that it never jumps. */
  const type = (typed: string, inCountry: string, atEnd: boolean) => {
    if (isInternational(typed)) {
      // An indicative typed, or a number pasted with it: the number as it is, then its country once it is complete.
      const digits = typed.replace(/\D/gu, '');
      const raw = `+${typed.trim().startsWith('00') ? digits.slice(2) : digits}`;
      const found = countryOf(raw);
      const known = found !== null && sorted.includes(found);
      if (known) setCountry(found);
      setText(known ? nationalText(raw) : typed);
      give(phoneValue(raw));
      return;
    }
    const digits = typed.replace(/\D/gu, '');
    setText(atEnd ? new AsYouType(codeOf(inCountry)).input(typed) : typed);
    const local = digits.replace(/^0/u, '');
    give(phoneValue(e164In(typed, inCountry) ?? (local ? `+${dialOf(inCountry)}${local}` : '')));
  };
  const choices = filtrerChoix(
    sorted.map((iso2) => ({ value: iso2, label: countryName({ iso2, name: iso2 }), hint: `+${dialOf(iso2)}` })),
    search,
  );
  const choose = (index: number) => {
    const next = choices[index];
    if (next && next.value !== country) {
      setCountry(next.value);
      // The indicative shown is that of the number kept: the digits already typed follow the country.
      if (text && !isInternational(text)) type(text, next.value, true);
    }
    liste.close();
    setSearch('');
    input.current?.focus();
  };
  const liste = useListe({ count: choices.length, onPick: choose, current: choices.findIndex((choice) => choice.value === country) });
  const blur = () => {
    if (plain) {
      const written = formatPhone(props.value.trim());
      if (props.value.trim() && !props.readOnly && written !== props.value) props.onChange(written);
    } else if (props.value && indicativeOnly(props.value)) {
      setText('');
      give('');
    } else if (phoneE164(props.value)) setText(nationalText(props.value));
    props.onBlur?.();
  };
  const searchable = !props.countries || props.countries.length > 6;
  // The indicative, unless the number typed already begins with one.
  const indicative = props.free && isInternational(props.value) ? '' : `+${dial}`;
  const field = (
    <Input
      ref={input}
      id={id}
      className={`${css.input} ${phone.input}`}
      type="tel"
      value={plain ? props.value : text}
      onChange={(event) => {
        const { value, selectionStart } = event.currentTarget;
        if (plain) props.onChange(value);
        else type(value, country, selectionStart === null || selectionStart === value.length);
      }}
      onBlur={blur}
      autoComplete={props.autocomplete ?? 'tel'}
      disabled={props.disabled}
      readOnly={props.readOnly}
      required={props.required}
      autoFocus={props.autoFocus}
      aria-label={props.hideLabel ? label : undefined}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy}
      data-autofocus={props.autoFocus || undefined}
      data-invalid={error ? true : undefined}
      data-size={size}
      data-readonly={props.readOnly || undefined}
    />
  );
  // Room for the flag and the indicative, as many characters as it has (« +33 », « +353 »).
  const room = { '--indicative': indicative.length } as CSSProperties;
  if (plain)
    return (
      <CadreChamp
        id={id}
        label={label}
        hideLabel={props.hideLabel}
        required={props.required}
        optional={props.optional}
        help={help}
        info={props.info}
        error={error}
        layout={props.layout}
      >
        <div className={css.row}>
          <div className={`${css.wrapper} ${phone.wrapper}`} style={room}>
            {/* Said by nobody else: the field takes the number whole, with or without its indicative. */}
            <span aria-hidden className={`${phone.section} ${phone.fixed}`}>
              <Drapeau country={country} />
              {indicative}
            </span>
            {field}
          </div>
        </div>
      </CadreChamp>
    );
  return (
    <CadreChamp
      id={id}
      label={label}
      hideLabel={props.hideLabel}
      required={props.required}
      optional={props.optional}
      help={help}
      info={props.info}
      error={error}
      layout={props.layout}
    >
      <div className={css.row}>
        <Popover open={liste.open} onOpenChange={(next) => (next ? liste.show() : (liste.close(), setSearch('')))}>
          <PopoverAnchor asChild>
            <div className={`${css.wrapper} ${phone.wrapper} ${phone.choice}`} style={room}>
              <div className={phone.section}>
                <PopoverTrigger
                  type="button"
                  className={phone.country}
                  disabled={props.disabled || props.readOnly}
                  // Holds what it shows, its indicative, outside parentheses (axe drops them; WCAG 2.5.3): « France, +33 ».
                  aria-label={`${countryName({ iso2: country, name: country })}, ${indicative}`}
                  title="Choisir le pays"
                >
                  <Drapeau country={country} />
                  {indicative}
                  <Icone icon="chevron-down" size={14} />
                </PopoverTrigger>
              </div>
              {field}
            </div>
          </PopoverAnchor>
          <PopoverContent
            portal={false}
            className={`${css.dropdown} ${phone.dropdown}`}
            aria-label="Choisir le pays"
            align="start"
            sideOffset={4}
            collisionPadding={8}
            style={{ zIndex: 450 }}
            onOpenAutoFocus={(event) => {
              if (!searchable) event.preventDefault();
            }}
          >
            {searchable && (
              <Input
                className={`${css.input} ${phone.search}`}
                {...liste.fieldProps('combobox')}
                aria-label="Rechercher un pays"
                placeholder="Rechercher un pays"
                value={search}
                autoComplete="off"
                onChange={(event) => {
                  setSearch(event.currentTarget.value);
                  liste.choose(0);
                }}
              />
            )}
            {choices.length === 0 ? (
              <div className={phone.empty}>Aucun pays ne correspond.</div>
            ) : (
              <div role="listbox" id={liste.listId} aria-label="Pays">
                {choices.map((choice, index) => (
                  <Fragment key={choice.value}>
                    {!search && !props.countries && index === PREFERRED.length && <div aria-hidden className={phone.divider} />}
                    <div {...liste.optionProps(index)} aria-selected={choice.value === country} className={css.option}>
                      <span className={phone.option}>
                        <span className={phone.name}>
                          <Drapeau country={choice.value} />
                          {choice.label}
                        </span>
                        <span className={phone.dial}>{choice.hint}</span>
                      </span>
                    </div>
                  </Fragment>
                ))}
              </div>
            )}
          </PopoverContent>
        </Popover>
      </div>
    </CadreChamp>
  );
}
