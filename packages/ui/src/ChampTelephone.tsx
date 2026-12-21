import { checkedPhone, formatPhone, phoneCountries, phoneE164 } from '@legarec/contracts';
import { AsYouType, getCountryCallingCode, type CountryCode } from 'libphonenumber-js/min';
import { Popover } from 'radix-ui';
import { Fragment, useId, useMemo, useRef, useState } from 'react';
import { CadreChamp, describedByOf } from './CadreChamp';
import { Champ } from './Champ';
import { filtrerChoix } from './ChampChoix';
import { useListe } from './liste';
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
/** The country of a number complete and valid (« +32 2 123 45 67 » → « be »), else null. */
const countryOf = (value: string) => checkedPhone(value)?.country.toLowerCase() || null;

/**
 * A phone number with its country (19/12/2026: our own field and a Radix popover, in place of Mantine's PhoneInput),
 * France by default: the country is picked in a list searched in French, or found from an indicative typed whole; the
 * number is kept as the contracts expect it, « 06 12 34 56 78 » for France.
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
  const [country, setCountry] = useState(() => countryOf(props.value) ?? props.countries?.[0] ?? 'fr');
  const [search, setSearch] = useState('');
  const anchor = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const choices = filtrerChoix(
    sorted.map((iso2) => ({ value: iso2, label: countryName({ iso2, name: iso2 }), hint: `+${dialOf(iso2)}` })),
    search,
  );
  const choose = (index: number) => {
    const picked = choices[index];
    if (picked) {
      setCountry(picked.value);
    }
    liste.close();
    setSearch('');
    input.current?.focus();
  };
  const liste = useListe({ count: choices.length, onPick: choose, current: choices.findIndex((choice) => choice.value === country) });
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
  const dial = dialOf(country);
  const type = (text: string) => {
    const trimmed = text.trim();
    // An indicative typed: the number as it is, its country once it is complete; else, the digits in the country chosen.
    const international = trimmed.startsWith('+') || trimmed.startsWith('00');
    const digits = trimmed.replace(/\D/gu, '');
    const raw = !trimmed ? '' : international ? `+${trimmed.startsWith('00') ? digits.slice(2) : digits}` : `+${dial}${digits.replace(/^0/u, '')}`;
    const found = international ? countryOf(raw) : null;
    if (found && found !== country && sorted.includes(found)) setCountry(found);
    props.onChange(phoneValue(raw));
  };
  const searchable = !props.countries || props.countries.length > 6;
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
        <Popover.Root open={liste.open} onOpenChange={(next) => (next ? liste.show() : (liste.close(), setSearch('')))}>
          <Popover.Anchor asChild>
            <div ref={anchor} className={`${css.wrapper} ${phone.wrapper}`}>
              <div className={phone.section}>
                <Popover.Trigger
                  type="button"
                  className={phone.country}
                  disabled={props.disabled || props.readOnly}
                  // Holds what it shows, its code, outside parentheses (axe drops them; WCAG 2.5.3): « France, FR, +33 ».
                  aria-label={`${countryName({ iso2: country, name: country })}, ${country.toUpperCase()}, +${dial}`}
                  title="Choisir le pays"
                >
                  {country.toUpperCase()}
                </Popover.Trigger>
              </div>
              <input
                ref={input}
                id={id}
                className={`${css.input} ${phone.input}`}
                type="tel"
                // Written as it is typed, with its indicative (« +33 6 12 34 56 78 »), as the field always showed it.
                value={new AsYouType().input(phoneRaw(props.value))}
                onChange={(event) => type(event.currentTarget.value)}
                onBlur={() => {
                  if (props.value && indicativeOnly(props.value)) props.onChange('');
                  props.onBlur?.();
                }}
                autoComplete="tel"
                disabled={props.disabled}
                readOnly={props.readOnly}
                required={props.required}
                autoFocus={props.autoFocus}
                aria-label={props.hideLabel ? label : undefined}
                aria-invalid={error ? true : undefined}
                aria-describedby={describedBy}
                data-invalid={error ? true : undefined}
                data-size={size}
                data-readonly={props.readOnly || undefined}
              />
            </div>
          </Popover.Anchor>
          <Popover.Content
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
              <input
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
                        <span>{choice.label}</span>
                        <span className={phone.dial}>{choice.hint}</span>
                      </span>
                    </div>
                  </Fragment>
                ))}
              </div>
            )}
          </Popover.Content>
        </Popover.Root>
      </div>
    </CadreChamp>
  );
}
