import { companyName, newReminder, REMINDER_LABELS, type Reminder } from '@legarec/contracts';
import { Alerte, Bouton, Carte, Champ, FenetreModale, useToast } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useState } from 'react';
import { useChange } from '../../app/data';
import css from './Reminders.module.css';

const TYPES = ['CALL', 'EMAIL', 'SMS', 'LETTER'] as const;
type Type = (typeof TYPES)[number];
const fields = newReminder.pick({ type: true, date: true, time: true, title: true });

/**
 * « Modifier » a reminder planned by hand and not done (19/12/2026): its channel, day, hour and object. The caps and the
 * hours are read again by the API, and a warning comes back in the message. `inPage`: beside the calendar, not in a window.
 */
export function EditReminder({ item, today, inPage, onClose }: { item: Reminder; today: string; inPage?: boolean; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const [form, setForm] = useState({ type: item.type as Type, date: item.date, time: item.time ?? '', title: item.title });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    const parsed = fields.safeParse(form);
    if (!parsed.success) return setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
    if (parsed.data.date < today) return setErrors({ date: 'Choisissez aujourd’hui ou une date à venir.' });
    setErrors({});
    setSaving(true);
    const before = { type: item.type, date: item.date, time: item.time ?? '', title: item.title };
    try {
      await change(`/reminders/${item.id}`, { method: 'PUT', body: parsed.data });
      toast({ message: 'Relance modifiée.', undo: () => void change(`/reminders/${item.id}`, { method: 'PUT', body: before }) });
      onClose();
    } catch {
      setErrors({ form: 'La relance n’a pas été modifiée. Réessayez.' });
    } finally {
      setSaving(false);
    }
  };
  const content = (
    <form
      className={layout.stack}
      aria-label="Modifier la relance"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {errors.form && <Alerte tone="danger" text={errors.form} />}
      <fieldset className={css.choice}>
        <legend className={css.choiceLegend}>Canal</legend>
        <div className={css.choiceButtons}>
          {TYPES.map((type) => (
            <Bouton
              key={type}
              variant={form.type === type ? 'primary' : 'secondary'}
              size="sm"
              label={REMINDER_LABELS[type]}
              pressed={form.type === type}
              onPress={() => setForm({ ...form, type })}
            />
          ))}
        </div>
      </fieldset>
      <div className={inPage ? css.pair : layout.form}>
        <Champ label="Date" type="date" value={form.date} error={errors.date} onChange={(date) => setForm({ ...form, date })} />
        <Champ
          label="Heure"
          type="time"
          optional
          value={form.time}
          error={errors.time}
          help="Sans heure : dans la journée"
          onChange={(time) => setForm({ ...form, time })}
        />
      </div>
      <Champ label="Objet" value={form.title} error={errors.title} maxLength={200} onChange={(title) => setForm({ ...form, title })} />
      <div className={inPage ? css.foot : layout.end}>
        <Bouton variant="secondary" label="Annuler" onPress={onClose} />
        <Bouton type="submit" label="Enregistrer" loading={saving} />
      </div>
    </form>
  );
  if (inPage)
    return (
      <Carte title="Modifier la relance" description={companyName(item.debtor)}>
        {content}
      </Carte>
    );
  return (
    <FenetreModale open title="Modifier la relance" description={item.debtor} size="compact" onClose={onClose}>
      {content}
    </FenetreModale>
  );
}
