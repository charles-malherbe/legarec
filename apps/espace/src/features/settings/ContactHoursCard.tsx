import type { SettingsSection } from '@legarec/contracts';
import { Carte, Champ } from '@legarec/ui';
import css from './ContactHoursCard.module.css';

type Block = SettingsSection['blocks'][number];
export interface ContactHoursCardProps {
  calls: Block;
  sends: Block;
  valueOf: (fieldId: string, saved: string) => string;
  problems: Record<string, string>;
  disabled: boolean;
  onChange: (fieldId: string, value: string) => void;
}

/**
 * The hours of calls and of e-mails and SMS, day by day, side by side: one row per day instead of twelve settings one
 * under the other. Same fields, same checks (`settingProblems`).
 */
export function ContactHoursCard({ calls, sends, valueOf, problems, disabled, onChange }: ContactHoursCardProps) {
  const columns = [calls, sends];
  return (
    <Carte
      title="Plages horaires"
      description="Heure de début et de fin, par exemple 09:00–19:00 ; vide : aucun appel ou aucun envoi ce jour-là. Jamais le dimanche ni un jour férié."
      padding="none"
    >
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
                  <Champ
                    fieldId={field.id}
                    label={`${column.title}, ${field.label}`}
                    hideLabel
                    mono
                    placeholder="Aucun"
                    value={valueOf(field.id, field.value)}
                    error={problems[field.id]}
                    disabled={disabled}
                    onChange={(value) => onChange(field.id, value)}
                  />
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </Carte>
  );
}
