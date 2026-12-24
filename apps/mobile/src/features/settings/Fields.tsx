import {
  DEFAULT_CONTACT_HOURS,
  fromParisWallTime,
  MAINTENANCE_MAX_DAYS,
  maintenanceInstant,
  parisWallTime,
  readHours,
  todayInParis,
  daysLater,
  type CONTACT_DAYS,
  type SettingField,
} from '@legarec/contracts';
import { View } from 'react-native';
import { DateField, Select, TimeField, Toggle } from '../../ui/forms';
import { Badge, Button, Card, Field, Problem, Txt } from '../../ui/kit';
import type { Tone } from '../../ui/theme';
import { limitOptions, type Block, type FieldProps, type SectionForm } from './form';

/** An example of the value expected, for the text settings that are empty until the firm types them. */
const PLACEHOLDERS: Record<string, string> = {
  instance: 'https://votre-cabinet.3cx.fr',
  'base-url': 'https://exemple.endpoints.ovh.net/v1',
  fast: 'Nom exact chez le fournisseur',
  advanced: 'Nom exact chez le fournisseur',
  'transcription-model': 'whisper-large-v3',
  'price-input': '0.40',
  'price-output': '1.60',
  'price-transcription': '0.01',
  bucket: 'legarec-documents',
  message: 'Par exemple : mise à jour annuelle, merci de votre patience.',
};
/** What is typed on the keyboard of the figures. */
const NUMBERS = new Set(['price-input', 'price-output', 'price-transcription', 'ecart', 'monthly-goal', 'call-goal']);
/** Gold is for what waits for an action: the application has no such badge. */
export const toneOf = (tone: SettingField['statusTone']): Tone => (tone === 'or' ? 'warning' : tone);

export function SettingRow({ field, form, options }: FieldProps & { options?: { value: string; label: string }[] }) {
  const { id, label, description } = field;
  const error = form.problems[id];
  const disabled = form.disabled || field.locked;
  const status = field.status && <Badge label={field.status} tone={toneOf(field.statusTone)} />;
  if (field.kind === 'value')
    return (
      <View accessible style={{ gap: 2 }}>
        <Txt kind="strong">{label}</Txt>
        {!!description && <Txt kind="small">{description}</Txt>}
        {!!field.value && <Txt selectable>{field.value}</Txt>}
        {status}
      </View>
    );
  if (field.kind === 'switch')
    return (
      <View style={{ gap: 4 }}>
        <Toggle label={label} description={description} value={form.checked(id)} disabled={disabled} onChange={(value) => form.set(id, value)} />
        {field.locked && form.checked(id) && <Badge label="Obligatoire" tone="neutral" />}
        {status}
        {!!error && <Problem text={error} />}
      </View>
    );
  return (
    <View style={{ gap: 6 }}>
      {field.kind === 'select' ? (
        <Select
          label={label}
          help={description}
          value={form.text(id)}
          options={options ?? field.options.map((value) => ({ value, label: value }))}
          disabled={disabled}
          error={error}
          onChange={(value) => form.set(id, value)}
        />
      ) : (
        <Field
          label={label}
          help={description}
          placeholder={PLACEHOLDERS[id]}
          keyboardType={NUMBERS.has(id) ? 'numbers-and-punctuation' : /url|instance/u.test(id) ? 'url' : 'default'}
          autoCapitalize={id === 'message' ? 'sentences' : 'none'}
          autoComplete="off"
          autoCorrect={id === 'message'}
          multiline={id === 'message'}
          value={form.text(id)}
          editable={!disabled}
          error={error}
          onChangeText={(value) => form.set(id, value)}
        />
      )}
      {status}
    </View>
  );
}

/** The settings of a block, as every section shows them. */
export function BlockCard({ block, form, fields = block.fields }: { block: Block; form: SectionForm; fields?: SettingField[] }) {
  return (
    <Card title={block.title}>
      {!!block.description && <Txt kind="small">{block.description}</Txt>}
      {fields.map((field) => (
        <SettingRow key={field.id} field={field} form={form} options={block.id === 'limits' ? limitOptions(field) : undefined} />
      ))}
    </Card>
  );
}

/** « Début programmé » and « Retour prévu »: a day then an hour on the clocks of Paris, wherever the phone is. */
export function MomentRow({ field, form }: FieldProps) {
  const { id, label, description } = field;
  const at = maintenanceInstant(form.text(id));
  const [day = '', time = ''] = at ? parisWallTime(at).split(' ') : [];
  const today = todayInParis();
  const start = id === 'endsAt' ? maintenanceInstant(form.text('startsAt')) : null;
  const from = start ? parisWallTime(start).slice(0, 10) : today;
  const set = (nextDay: string, nextTime: string) => form.set(id, fromParisWallTime(`${nextDay} ${nextTime.slice(0, 5) || '22:00'}`)?.toISOString() ?? '');
  return (
    <View style={{ gap: 8 }}>
      <DateField
        label={label}
        value={day}
        min={today}
        max={daysLater(from, MAINTENANCE_MAX_DAYS)}
        help={description}
        disabled={form.disabled}
        onChange={(next) => set(next, time)}
      />
      {!!day && (
        <TimeField
          label={`Heure, ${label.toLowerCase()}`}
          help="Heure de Paris"
          value={time.slice(0, 5)}
          disabled={form.disabled}
          onChange={(next) => set(day, next)}
        />
      )}
      {!!form.problems[id] && <Problem text={form.problems[id]} />}
      {!!day && !form.disabled && <Button look="link" icon="close" label="Effacer" spoken={`Effacer : ${label}`} onPress={() => form.set(id, '')} />}
    </View>
  );
}

const CLOSED: Record<string, string> = { 'call-hours': 'Aucun appel', 'send-hours': 'Aucun envoi' };
const RANGE = /^\d{2}:\d{2}\s*[–-]\s*\d{2}:\d{2}$/u;
/**
 * The hours of calls, then of e-mails and SMS, day by day (03/12/2026): a switch opens the day, then a start and an end. What
 * is saved stays « 09:00–19:00 », or empty. A value written otherwise stays a text until it is corrected.
 */
export function HoursCard({ block, form }: { block: Block; form: SectionForm }) {
  return (
    <Card title={block.title}>
      <Txt kind="small">Activez un jour, puis choisissez l’heure de début et de fin. Jamais le dimanche ni un jour férié.</Txt>
      {block.fields.map((field) => {
        const current = form.text(field.id);
        const read = readHours(current);
        if (read === null && !RANGE.test(current.trim())) return <SettingRow key={field.id} field={field} form={form} />;
        const open = read !== 'NONE';
        const [start = '', end = ''] = open ? (read ?? current.split(/\s*[–-]\s*/u)) : [];
        const [channel, day] = field.id.split('-') as ['call' | 'send', (typeof CONTACT_DAYS)[number][0]];
        const name = `${block.title}, ${field.label}`;
        return (
          <View key={field.id} style={{ gap: 8 }}>
            <Toggle
              label={field.label}
              description={open ? undefined : CLOSED[block.id]}
              value={open}
              disabled={form.disabled}
              onChange={(next) => form.set(field.id, next ? (DEFAULT_CONTACT_HOURS[channel][day] ?? '09:00–19:00') : '')}
            />
            {open && (
              <View style={{ flexDirection: 'row', gap: 12 }} accessibilityLabel={name}>
                <View style={{ flex: 1 }}>
                  <TimeField label="Début" value={start} disabled={form.disabled} onChange={(time) => form.set(field.id, `${time}–${end}`)} />
                </View>
                <View style={{ flex: 1 }}>
                  <TimeField label="Fin" value={end} disabled={form.disabled} onChange={(time) => form.set(field.id, `${start}–${time}`)} />
                </View>
              </View>
            )}
            {!!form.problems[field.id] && <Problem text={form.problems[field.id]!} />}
          </View>
        );
      })}
    </Card>
  );
}
