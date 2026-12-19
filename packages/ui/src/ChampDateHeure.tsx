import { Input } from '@mantine/core';
import { DateTimePicker } from '@mantine/dates';
import { fromParisWallTime, parisWallTime } from '@legarec/contracts';
import 'dayjs/locale/fr';
import '@mantine/dates/styles.layer.css';
import { useId } from 'react';
import { Icone } from './Icone';
import css from './Champ.module.css';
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

const wall = (iso: string | undefined) => {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return Number.isNaN(at) ? undefined : parisWallTime(new Date(at));
};

/**
 * A date and a time picked in a calendar (17/12/2026), in French, from Monday, on the clocks of Paris whatever the time
 * zone of the computer: what is shown and picked is the time of Paris, what is given back is an instant. Opened with
 * Entrée or Espace; the days are moved with the arrows, the hours and minutes typed, then « Valider la date et l’heure ».
 */
export function ChampDateHeure(props: ChampDateHeureProps) {
  const auto = useId();
  const id = props.fieldId ?? auto;
  const { label, help, error } = props;
  const describedBy = error ? `${id}-err` : help ? `${id}-help` : undefined;
  const value = wall(props.value) ?? null;
  const min = wall(props.min);
  const max = wall(props.max);
  return (
    <div className={css.root} style={props.layout}>
      {!props.hideLabel && (
        <Input.Label unstyled htmlFor={id} className={css.label}>
          {label}
          {props.required && (
            <span aria-hidden className={css.required}>
              {' '}
              *
            </span>
          )}
        </Input.Label>
      )}
      <div className={css.row}>
        <DateTimePicker
          id={id}
          value={value}
          onChange={(picked) => {
            const at = picked ? fromParisWallTime(picked) : null;
            props.onChange(at ? at.toISOString() : '');
          }}
          disabled={props.disabled}
          required={props.required}
          error={error ? true : undefined}
          aria-label={props.hideLabel ? label : undefined}
          locale="fr"
          firstDayOfWeek={1}
          previousIcon={<Icone icon="chevron-left" size={16} />}
          nextIcon={<Icone icon="chevron-right" size={16} />}
          valueFormat="DD/MM/YYYY à HH:mm"
          placeholder={props.placeholder ?? 'Choisir une date et une heure'}
          minDate={min}
          maxDate={max}
          clearable={!props.required}
          clearButtonProps={{ 'aria-label': `Effacer : ${label}` }}
          nextLabel="Mois suivant"
          previousLabel="Mois précédent"
          ariaLabels={{
            monthLevelControl: 'Choisir le mois',
            yearLevelControl: 'Choisir l’année',
            nextMonth: 'Mois suivant',
            previousMonth: 'Mois précédent',
            nextYear: 'Année suivante',
            previousYear: 'Année précédente',
            nextDecade: 'Décennie suivante',
            previousDecade: 'Décennie précédente',
          }}
          timePickerProps={{ format: '24h', hoursInputLabel: 'Heures', minutesInputLabel: 'Minutes', 'aria-label': `Heure : ${label}` }}
          submitButtonProps={{ children: <Icone icon="check" size={16} />, 'aria-label': 'Valider la date et l’heure' }}
          popoverProps={{
            withinPortal: false,
            floatingStrategy: 'fixed',
            middlewares: { flip: true, shift: true },
            hideDetached: false,
            transitionProps: { duration: 0 },
            classNames: { dropdown: css.calendar },
          }}
          leftSection={<Icone icon="calendar" size={16} />}
          classNames={{ input: `${css.input} ${own.input}`, wrapper: css.wrapper, root: css.wrapper, day: css.day, section: own.section }}
          attributes={{ input: { 'data-invalid': error ? true : undefined, 'aria-describedby': describedBy } as Record<string, unknown> }}
        />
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
