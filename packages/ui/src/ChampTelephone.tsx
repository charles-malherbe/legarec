import { PhoneInput, type PhoneInputCountryData } from '@mantine/core';
import { formatPhone, phoneCountries, phoneE164 } from '@legarec/contracts';
import { useId, useMemo } from 'react';
import { CadreChamp, describedByOf } from './CadreChamp';
import { Champ } from './Champ';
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
  fieldId?: string;
}

const names = new Intl.DisplayNames(['fr'], { type: 'region' });
/** The name of a country in French (« Belgique »), the English one of Mantine when the browser does not know it. */
export const countryName = (country: Pick<PhoneInputCountryData, 'iso2' | 'name'>) => {
  try {
    return names.of(country.iso2.toUpperCase()) ?? country.name;
  } catch {
    return country.name;
  }
};
/** France first, then its French-speaking neighbours: the debtors of the firm, most of the time. */
const PREFERRED = ['fr', 'be', 'ch', 'lu', 'mc'];
const collator = new Intl.Collator('fr');

/** « 06 12 34 56 78 » → « +33612345678 », what PhoneInput holds; a number not complete yet is kept as typed. */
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

/**
 * A phone number with its country (PhoneInput of Mantine, France by default): the country is picked in a list searched in
 * French, the number is written as it is typed, and kept as the contracts expect it, « 06 12 34 56 78 » for France.
 */
export function ChampTelephone(props: ChampTelephoneProps) {
  const auto = useId();
  const id = props.fieldId ?? auto;
  const { label, help, error, size = 'md' } = props;
  const describedBy = describedByOf(id, help, error);
  // Every country, in the order of their French names: the list of Mantine is in English.
  const order = props.countries?.join(' ');
  const sorted = useMemo(() => {
    if (order) return order.split(' ');
    return phoneCountries().sort((first, second) => collator.compare(countryName({ iso2: first, name: first }), countryName({ iso2: second, name: second })));
  }, [order]);
  // France alone: no country to pick, a plain phone field, written as the firm writes it (« 06 12 34 56 78 »).
  if (props.countries?.length === 1 && props.countries[0] === 'fr')
    return (
      <Champ
        label={label}
        type="tel"
        value={props.value}
        onChange={props.onChange}
        onBlur={() => {
          props.onChange(formatPhone(props.value) ?? props.value);
          props.onBlur?.();
        }}
        help={help}
        error={error}
        required={props.required}
        optional={props.optional}
        disabled={props.disabled}
        readOnly={props.readOnly}
        hideLabel={props.hideLabel}
        autoFocus={props.autoFocus}
        autocomplete="tel"
        fieldId={id}
        layout={props.layout}
      />
    );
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
        <PhoneInput
          id={id}
          value={phoneRaw(props.value)}
          onChange={(raw) => props.onChange(phoneValue(raw))}
          onBlur={() => {
            if (props.value && indicativeOnly(props.value)) props.onChange('');
            props.onBlur?.();
          }}
          defaultCountry="fr"
          onlyCountries={sorted}
          preferredCountries={props.countries ? undefined : PREFERRED}
          // The name of the country button holds what it shows, its code, outside parentheses (axe drops them; WCAG 2.5.3): « France, FR, +33 ».
          getCountryLabel={(country) => `${countryName(country)}, ${country.iso2.toUpperCase()}, +${country.dialCode}`}
          renderCountryOption={(country) => (
            <span className={phone.option}>
              <span>{countryName(country)}</span>
              <span className={phone.dial}>+{country.dialCode}</span>
            </span>
          )}
          searchable={!props.countries || props.countries.length > 6}
          searchPlaceholder="Rechercher un pays"
          nothingFoundMessage="Aucun pays ne correspond."
          selectCountryLabel="Choisir le pays"
          autoComplete="tel"
          disabled={props.disabled}
          readOnly={props.readOnly}
          required={props.required}
          autoFocus={props.autoFocus}
          aria-label={props.hideLabel ? label : undefined}
          error={error ? true : undefined}
          comboboxProps={{
            withinPortal: false,
            transitionProps: { duration: 0 },
            classNames: {
              dropdown: `${css.dropdown} ${phone.dropdown}`,
              search: `${css.input} ${phone.search}`,
              option: css.option,
              empty: phone.empty,
            },
          }}
          classNames={{
            root: css.wrapper,
            wrapper: `${css.wrapper} ${phone.wrapper}`,
            input: `${css.input} ${phone.input}`,
            section: phone.section,
            countryButton: phone.country,
            divider: phone.divider,
          }}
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
      </div>
    </CadreChamp>
  );
}
