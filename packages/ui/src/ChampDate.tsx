import { holidaysOf } from '@legarec/platform';
import { Popover, PopoverAnchor, PopoverContent } from './shadcn/popover';
import { useRef, useState, type CSSProperties } from 'react';
import { DayPicker, type Matcher } from 'react-day-picker';
import { fr } from 'react-day-picker/locale';
import { Icone } from './Icone';
import champ from './Champ.module.css';
import { Input } from './shadcn/input';
import css from './ChampDate.module.css';

/** « 05/12/2026 », « 5/12/2026 » or « 2026-12-05 » → 2026-12-05; anything else, or a day that does not exist → null. */
export function parseDate(text: string): string | null {
  const trimmed = text.trim();
  const french = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/u.exec(trimmed);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(trimmed);
  const [year, month, day] = french ? [french[3], french[2], french[1]] : iso ? [iso[1], iso[2], iso[3]] : [];
  if (!year || !month || !day) return null;
  const value = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}
const spoken = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
/** 2026-12-05 → « 05/12/2026 ». */
const french = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
/** The calendar counts in local days; the field in ISO days. */
const toDate = (day: string) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const toDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const WEEKEND: Matcher = { dayOfWeek: [0, 6] };

/**
 * The public holidays of the State, asked when the calendar shows a year (API Jours fériés: only the year leaves).
 */
function useHolidays() {
  const [known, setKnown] = useState<Record<string, string>>({});
  const asked = useRef(new Set<number>());
  const ask = (day: string | undefined) => {
    const year = Number((day ?? new Date().toISOString()).slice(0, 4));
    if (asked.current.has(year)) return;
    asked.current.add(year);
    void holidaysOf(year).then((found) => setKnown((all) => ({ ...all, ...found })));
  };
  return { known, ask };
}

export interface ChampDateProps {
  id: string;
  value: string;
  onChange?: (value: string) => void;
  onBlur: () => void;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  readOnly?: boolean;
  invalid: boolean;
  ariaLabel?: string;
  describedBy?: string;
  size: 'md' | 'lg';
}

/**
 * A day, typed the French way (or as ISO) or picked in a calendar (19/12/2026: react-day-picker in a Radix popover, as
 * shadcn/ui's date picker, in place of Mantine's DateInput): in French, from Monday, weekends set apart and the public
 * holidays of the State named. A day that does not exist is not taken; the field shows the day kept when it is left.
 */
export function ChampDate(props: ChampDateProps) {
  const { value } = props;
  const holidays = useHolidays();
  // Null while nothing is being typed: the field then shows the day kept.
  const [typed, setTyped] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const editable = !props.disabled && !props.readOnly;
  const show = () => {
    if (!editable || open) return;
    holidays.ask(value || undefined);
    setOpen(true);
  };
  const holidayDays = Object.keys(holidays.known).map(toDate);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div ref={anchor} className={champ.wrapper}>
          <Input
            id={props.id}
            className={champ.input}
            value={typed ?? (value ? french(value) : '')}
            placeholder={props.placeholder ?? 'jj/mm/aaaa'}
            disabled={props.disabled}
            required={props.required}
            readOnly={props.readOnly}
            inputMode="numeric"
            autoComplete="off"
            aria-label={props.ariaLabel}
            aria-invalid={props.invalid || undefined}
            aria-describedby={props.describedBy}
            data-invalid={props.invalid || undefined}
            data-size={props.size}
            data-readonly={props.readOnly || undefined}
            onFocus={show}
            onClick={show}
            onChange={(event) => {
              const text = event.currentTarget.value;
              setTyped(text);
              if (!text.trim()) props.onChange?.('');
              else {
                const day = parseDate(text);
                if (day) props.onChange?.(day);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setOpen(false);
            }}
            onBlur={() => {
              // A day that does not exist is forgotten: the field shows the day kept.
              setTyped(null);
              props.onBlur();
            }}
          />
        </div>
      </PopoverAnchor>
      {/* Not in a portal, and fixed: kept on the screen, never cut by a card that hides what overflows it (17/12/2026). */}
      <PopoverContent
        portal={false}
        className={css.calendar}
        aria-label="Calendrier"
        align="start"
        sideOffset={4}
        collisionPadding={8}
        // The focus stays in the field: one types, or picks with the mouse; Tab reaches the calendar.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (anchor.current?.contains(event.target as Node)) event.preventDefault();
        }}
        style={{ zIndex: 450 } as CSSProperties}
      >
        <DayPicker
          mode="single"
          locale={fr}
          weekStartsOn={1}
          selected={value ? toDate(value) : undefined}
          defaultMonth={value ? toDate(value) : undefined}
          onSelect={(date) => {
            props.onChange?.(date ? toDay(date) : '');
            setTyped(null);
            setOpen(false);
          }}
          onMonthChange={(month) => holidays.ask(toDay(month))}
          modifiers={{ weekend: WEEKEND, holiday: holidayDays }}
          modifiersClassNames={{ weekend: css.weekend!, holiday: css.holiday! }}
          labels={{
            labelDayButton: (date) => {
              const day = toDay(date);
              const said = spoken.format(new Date(`${day}T00:00:00Z`));
              const holiday = holidays.known[day];
              return holiday ? `${said}, ${holiday}, jour férié` : said;
            },
          }}
          components={{ Chevron: ({ orientation }) => <Icone icon={orientation === 'left' ? 'chevron-left' : 'chevron-right'} size={16} /> }}
          classNames={{
            root: css.root!,
            months: css.months!,
            month: css.month!,
            nav: css.nav!,
            button_previous: css.navButton!,
            button_next: css.navButton!,
            month_caption: css.caption!,
            caption_label: css.captionLabel!,
            month_grid: css.grid!,
            weekdays: css.weekdays!,
            weekday: css.weekday!,
            week: css.week!,
            day: css.day!,
            day_button: css.dayButton!,
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
