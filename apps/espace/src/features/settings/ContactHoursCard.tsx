import { DEFAULT_CONTACT_HOURS, readHours, type CONTACT_DAYS, type SettingsSection } from '@legarec/contracts';
import { Carte, Champ, Interrupteur } from '@legarec/ui';
import css from './ContactHoursCard.module.css';

type Block = SettingsSection['blocks'][number];
type Field = Block['fields'][number];
export interface ContactHoursCardProps {
  calls: Block;
  sends: Block;
  valueOf: (fieldId: string, saved: string) => string;
  problems: Record<string, string>;
  disabled: boolean;
  onChange: (fieldId: string, value: string) => void;
}

/** What a closed day says, by column. */
const CLOSED: Record<string, string> = { 'call-hours': 'Aucun appel', 'send-hours': 'Aucun envoi' };

/**
 * The hours of calls and of e-mails and SMS, day by day, side by side (03/12/2026): a switch opens or closes the day, then
 * a start and an end are picked as times. What is saved stays « 09:00–19:00 », or empty for a day without contact, with
 * the same checks (`settingProblems`). A value written otherwise before stays a text field until it is corrected.
 */
export function ContactHoursCard({ calls, sends, valueOf, problems, disabled, onChange }: ContactHoursCardProps) {
  const columns = [calls, sends];
  const cell = (column: Block, field: Field, day: string) => {
    const current = valueOf(field.id, field.value);
    const name = `${column.title}, ${day}`;
    const error = problems[field.id];
    const read = readHours(current);
    // Unreadable: typed as before, to be corrected by hand.
    if (read === null && !/^([01]\d|2[0-3]):[0-5]\d\s*[–-]\s*([01]\d|2[0-3]):[0-5]\d$/u.test(current.trim()))
      return (
        <Champ
          fieldId={field.id}
          label={name}
          hideLabel
          mono
          placeholder="Aucun"
          value={current}
          error={error}
          disabled={disabled}
          onChange={(value) => onChange(field.id, value)}
        />
      );
    const [start, end] = read === 'NONE' ? ['', ''] : (read ?? current.split(/\s*[–-]\s*/u));
    const open = read !== 'NONE';
    const key = field.id.slice(field.id.indexOf('-') + 1) as (typeof CONTACT_DAYS)[number][0];
    const channel = field.id.startsWith('call-') ? 'call' : 'send';
    const set = (from: string, to: string) => onChange(field.id, `${from}–${to}`);
    return (
      <div className={css.hours}>
        <Interrupteur
          checked={open}
          label={`${name} : ouvert`}
          size="sm"
          disabled={disabled}
          onToggle={(next) => onChange(field.id, next ? (DEFAULT_CONTACT_HOURS[channel][key] ?? '09:00–19:00') : '')}
        />
        {open ? (
          <>
            <Champ
              label={`Début, ${name}`}
              hideLabel
              type="time"
              value={start ?? ''}
              disabled={disabled}
              onChange={(time) => time && set(time, end ?? '')}
            />
            <span aria-hidden="true" className={css.dash}>
              –
            </span>
            <Champ
              label={`Fin, ${name}`}
              hideLabel
              type="time"
              value={end ?? ''}
              error={error}
              disabled={disabled}
              onChange={(time) => time && set(start ?? '', time)}
            />
          </>
        ) : (
          <span className={css.closed}>{CLOSED[column.id] ?? 'Aucun'}</span>
        )}
      </div>
    );
  };
  return (
    <Carte
      title="Plages horaires"
      description="Activez un jour, puis choisissez l’heure de début et de fin. Jamais le dimanche ni un jour férié."
      padding="none"
    >
      <div className={css.frame}>
        <div className={css.grid} role="table" aria-label="Plages horaires par jour">
          <div role="row" className={css.head}>
            <span role="columnheader">Jour</span>
            {columns.map((column) => (
              <span key={column.id} role="columnheader">
                {column.title}
              </span>
            ))}
          </div>
          {calls.fields.map((day, index) => (
            <div role="row" key={day.id} className={css.row}>
              <span role="rowheader" className={css.day}>
                {day.label}
              </span>
              {columns.map((column) => {
                const field = column.fields[index];
                if (!field) return null;
                return (
                  <span role="cell" key={field.id} className={css.cell}>
                    {/* Shown when the columns go one under the other. */}
                    <span aria-hidden="true" className={css.cellTitle}>
                      {column.title}
                    </span>
                    {cell(column, field, day.label)}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </Carte>
  );
}
