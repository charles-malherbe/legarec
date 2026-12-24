import { REMINDER_LABELS } from '@legarec/contracts';
import { View } from 'react-native';
import { DateField, Select, TimeField } from '../../ui/forms';
import { Button, Field } from '../../ui/kit';
import { CHANNELS, type Channel } from './agenda';

export interface Plan {
  type: Channel;
  date: string;
  time: string;
  title: string;
}
/** The channel, the day, the hour and the object of a reminder: the same fields planned or changed. */
export function When({
  form,
  errors,
  today,
  onChange,
}: {
  form: Plan;
  errors: Record<string, string>;
  today: string;
  onChange: (part: Partial<Plan>) => void;
}) {
  return (
    <>
      <Select
        label="Canal"
        value={form.type}
        options={CHANNELS.map((value) => ({ value, label: REMINDER_LABELS[value] }))}
        onChange={(type) => onChange({ type })}
      />
      <DateField label="Date" value={form.date} min={today} error={errors.date} onChange={(date) => onChange({ date })} />
      <View>
        <TimeField
          label="Heure (facultatif)"
          value={form.time}
          error={errors.time}
          help="Sans heure : dans la journée"
          onChange={(time) => onChange({ time })}
        />
        {!!form.time && <Button look="link" label="Retirer l’heure" onPress={() => onChange({ time: '' })} />}
      </View>
      <Field label="Objet" value={form.title} error={errors.title} maxLength={200} onChangeText={(title) => onChange({ title })} />
    </>
  );
}
