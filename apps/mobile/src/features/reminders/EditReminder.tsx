import { companyName, newReminder, type Reminder } from '@legarec/contracts';
import { useState } from 'react';
import { useChange } from '../../lib/data';
import { errorsOf } from '../../lib/errors';
import { failureText, Sheet, useToast } from '../../ui/feedback';
import { Button, Problem } from '../../ui/kit';
import type { Channel } from './agenda';
import { When, type Plan } from './When';

const fields = newReminder.pick({ type: true, date: true, time: true, title: true });

/** A reminder planned by hand and not done: its channel, day, hour and object. The API reads the limits again. */
export function EditReminder({ item, today, onClose }: { item: Reminder; today: string; onClose: () => void }) {
  const change = useChange();
  const toast = useToast();
  const before: Plan = { type: item.type as Channel, date: item.date, time: item.time ?? '', title: item.title };
  const [form, setForm] = useState(before);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const read = fields.safeParse(form);
    if (!read.success) return setErrors(errorsOf(read.error));
    if (read.data.date < today) return setErrors({ date: 'Choisissez aujourd’hui ou une date à venir.' });
    setErrors({});
    setBusy(true);
    const path = `/reminders/${item.id}`;
    try {
      await change(path, { method: 'PUT', body: read.data });
      onClose();
      toast({
        message: 'Relance modifiée.',
        undo: () => void change(path, { method: 'PUT', body: before }).catch((error: unknown) => toast({ tone: 'danger', message: failureText(error) })),
      });
    } catch (error) {
      setErrors({ form: `La relance n’a pas été modifiée. ${failureText(error)}` });
      setBusy(false);
    }
  };
  return (
    <Sheet
      title="Modifier la relance"
      description={companyName(item.debtor)}
      busy={busy}
      onClose={onClose}
      foot={
        <>
          <Button label="Enregistrer" busy={busy} onPress={() => void save()} />
          <Button look="secondary" label="Annuler" disabled={busy} onPress={onClose} />
        </>
      }
    >
      <When form={form} errors={errors} today={today} onChange={(part) => setForm({ ...form, ...part })} />
      {!!errors.form && <Problem text={errors.form} />}
    </Sheet>
  );
}
