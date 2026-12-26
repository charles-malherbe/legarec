import { fromParisWallTime, parisWallTime } from '@legarec/contracts';
import { Popover, PopoverContent, PopoverTrigger } from './shadcn/popover';
import { Input } from './shadcn/input';
import { Button } from './shadcn/button';
import { useId, useRef, useState } from 'react';
import { DayPicker, type Matcher } from 'react-day-picker';
import { fr } from 'react-day-picker/locale';
import { Icone } from './Icone';
import css from './Champ.module.css';
import calendar from './ChampDate.module.css';
import own from './ChampDateHeure.module.css';
import type { LayoutProps } from './types';

export interface ChampDateHeureProps extends LayoutProps {
  label: string;
  /** An instant in ISO 8601, or empty. */
  value: string;
  /** The instant picked, in ISO 8601, or empty once cleared. */
  onChange: (value: string) => void;
  help?: string;
  error?: string;
  disabled?: boolean;
  required?: boolean;
  hideLabel?: boolean;
  fieldId?: string;
  /** The first and the last instants that can be picked (ISO 8601). */
  min?: string;
  max?: string;
  placeholder?: string;
}

/** An instant → « 2026-12-18 22:00:00 » on the clocks of Paris. */
const wall = (iso: string | undefined) => {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(at) ? undefined : parisWallTime(new Date(at));
};
/** « 2026-12-18 » → the local day the calendar counts in, and back. */
const toDate = (day: string) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const toDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const spoken = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
/** « 2026-12-18 22:00:00 » → « 18/12/2026 à 22:00 ». */
const shown = (text: string) => `${text.slice(8, 10)}/${text.slice(5, 7)}/${text.slice(0, 4)} à ${text.slice(11, 16)}`;
const two = (typed: string) => typed.replace(/\D/gu, '').slice(-2);

/**
 * A date and a time picked in a calendar (17/12/2026; react-day-picker in a Radix popover since 19/12/2026, in place of
 * Mantine's DateTimePicker), in French, from Monday, on the clocks of Paris whatever the time zone of the computer: what is
 * shown and picked is the time of Paris, what is given back is an instant. Opened with Entrée or Espace; the days are
 * moved with the arrows, the hours and minutes typed, then « Valider la date et l’heure ».
 */
export function ChampDateHeure(props: ChampDateHeureProps) {
  const auto = useId();
  const id = props.fieldId ?? auto;
  const { label, help, error } = props;
  const describedBy = error ? `${id}-err` : help ? `${id}-help` : undefined;
  const value = wall(props.value);
  const min = wall(props.min);
  const max = wall(props.max);
  const [open, setOpen] = useState(false);
  // What is being picked: the day, then its hours and minutes.
  const [day, setDay] = useState<string | null>(null);
  const [hours, setHours] = useState('');
  const [minutes, setMinutes] = useState('');
  const hoursRef = useRef<HTMLInputElement>(null);
  const minutesRef = useRef<HTMLInputElement>(null);
  const start = (next: boolean) => {
    setOpen(next);
    if (!next) return;
    setDay(value?.slice(0, 10) ?? null);
    setHours(value?.slice(11, 13) ?? '');
    setMinutes(value?.slice(14, 16) ?? '');
  };
  const disabled: Matcher[] = [...(min ? [{ before: toDate(min.slice(0, 10)) }] : []), ...(max ? [{ after: toDate(max.slice(0, 10)) }] : [])];
  const ready = day !== null && hours.length === 2 && minutes.length === 2 && Number(hours) < 24 && Number(minutes) < 60;
  const validate = () => {
    if (!ready) return;
    const at = fromParisWallTime(`${day} ${hours}:${minutes}`);
    props.onChange(at ? at.toISOString() : '');
    setOpen(false);
  };
  return (
    <div className={css.root} style={props.layout}>
      {!props.hideLabel && (
        <label htmlFor={id} className={css.label}>
          {label}
          {props.required && (
            <span aria-hidden className={css.required}>
              {' '}
              *
            </span>
          )}
        </label>
      )}
      <div className={css.row}>
        <div className={`${css.wrapper} ${own.wrapper}`}>
          <Popover open={open} onOpenChange={start}>
            <span aria-hidden className={own.section}>
              <Icone icon="calendar" size={16} />
            </span>
            <PopoverTrigger
              id={id}
              type="button"
              className={`${css.input} ${own.input}`}
              disabled={props.disabled}
              aria-label={props.hideLabel ? label : undefined}
              aria-describedby={describedBy}
              aria-invalid={error ? true : undefined}
              data-invalid={error ? true : undefined}
            >
              {value ? shown(value) : <span className={own.placeholder}>{props.placeholder ?? 'Choisir une date et une heure'}</span>}
            </PopoverTrigger>
            {/* Next to its field, not in a portal: Tab goes from the field into the calendar. */}
            <PopoverContent
              portal={false}
              className={calendar.calendar}
              aria-label={label}
              align="start"
              sideOffset={4}
              collisionPadding={8}
              style={{ zIndex: 450 }}
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <DayPicker
                mode="single"
                // The day already picked, picked again, stays picked: the hours follow.
                required
                locale={fr}
                weekStartsOn={1}
                selected={day ? toDate(day) : undefined}
                defaultMonth={day ? toDate(day) : min ? toDate(min.slice(0, 10)) : undefined}
                startMonth={min ? toDate(min.slice(0, 10)) : undefined}
                endMonth={max ? toDate(max.slice(0, 10)) : undefined}
                disabled={disabled}
                onSelect={(date) => {
                  if (!date) return;
                  setDay(toDay(date));
                  // The day picked, the hours come next by themselves.
                  hoursRef.current?.focus();
                }}
                labels={{
                  labelDayButton: (date) => spoken.format(date),
                  labelNext: () => 'Mois suivant',
                  labelPrevious: () => 'Mois précédent',
                }}
                components={{ Chevron: ({ orientation }) => <Icone icon={orientation === 'left' ? 'chevron-left' : 'chevron-right'} size={16} /> }}
                classNames={{
                  root: calendar.root!,
                  months: calendar.months!,
                  month: calendar.month!,
                  nav: calendar.nav!,
                  button_previous: calendar.navButton!,
                  button_next: calendar.navButton!,
                  month_caption: calendar.caption!,
                  caption_label: calendar.captionLabel!,
                  month_grid: calendar.grid!,
                  weekdays: calendar.weekdays!,
                  weekday: calendar.weekday!,
                  week: calendar.week!,
                  day: calendar.day!,
                  day_button: calendar.dayButton!,
                }}
              />
              <div className={own.time}>
                <span className={own.timeLabel}>Heure</span>
                <Input
                  bare
                  ref={hoursRef}
                  role="spinbutton"
                  aria-label="Heures"
                  aria-valuemin={0}
                  aria-valuemax={23}
                  aria-valuenow={hours ? Number(hours) : undefined}
                  className={`${css.input} ${own.part}`}
                  inputMode="numeric"
                  placeholder="hh"
                  value={hours}
                  // What is typed replaces the hours shown.
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => {
                    const next = two(event.currentTarget.value);
                    setHours(next);
                    if (next.length === 2) minutesRef.current?.focus();
                  }}
                />
                <span aria-hidden>:</span>
                <Input
                  bare
                  ref={minutesRef}
                  role="spinbutton"
                  aria-label="Minutes"
                  aria-valuemin={0}
                  aria-valuemax={59}
                  aria-valuenow={minutes ? Number(minutes) : undefined}
                  className={`${css.input} ${own.part}`}
                  inputMode="numeric"
                  placeholder="mm"
                  value={minutes}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => setMinutes(two(event.currentTarget.value))}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') validate();
                  }}
                />
                <Button variant="bare" className={own.submit} aria-label="Valider la date et l’heure" disabled={!ready} onClick={validate}>
                  <Icone icon="check" size={16} />
                </Button>
              </div>
            </PopoverContent>
          </Popover>
          {value && !props.required && !props.disabled && (
            <Button variant="bare" className={own.clear} aria-label={`Effacer : ${label}`} onClick={() => props.onChange('')}>
              <Icone icon="x" size={14} />
            </Button>
          )}
        </div>
      </div>
      {help && !error && (
        <span id={`${id}-help`} className={css.help}>
          {help}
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
