import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { formatDate } from '@legarec/contracts';
import { useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IconName } from './icons';
import { css, Icon, Problem, Txt } from './kit';
import { useColors, useMode } from './theme';

export interface Option<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

/** What opens a choice or a calendar: read as « Canal, E-mail », as wide as a field. */
function Opener(props: {
  label: string;
  value: string;
  empty: boolean;
  icon: IconName;
  onPress: () => void;
  error?: string;
  help?: string;
  disabled?: boolean;
}) {
  const { label, value, empty, icon, onPress, error, help, disabled = false } = props;
  const colors = useColors();
  return (
    <View style={css.field}>
      <Txt kind="label" color="text-2">
        {label}
      </Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${value}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        android_ripple={{ color: colors['surface-3'] }}
        style={[
          css.input,
          forms.opener,
          { backgroundColor: colors[disabled ? 'surface-3' : 'surface'], borderColor: error ? colors['danger-fg'] : colors['border-strong'] },
        ]}
      >
        <Txt style={css.grow} color={empty ? 'text-3' : 'text'}>
          {value}
        </Txt>
        <Icon name={icon} size={20} color="text-3" />
      </Pressable>
      {!!help && !error && <Txt kind="small">{help}</Txt>}
      {!!error && <Problem text={error} />}
    </View>
  );
}

/** One of a list, in the hand of the thumb. */
export function Select<T extends string>(props: {
  label: string;
  value: T | '';
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  error?: string;
  help?: string;
  disabled?: boolean;
}) {
  const { label, value, options, onChange, placeholder = 'Choisir', error, help, disabled } = props;
  const [open, setOpen] = useState(false);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const current = options.find((option) => option.value === value);
  return (
    <>
      <Opener
        label={label}
        value={current?.label ?? placeholder}
        empty={!current}
        icon="down"
        error={error}
        help={help}
        disabled={disabled}
        onPress={() => setOpen(true)}
      />
      {open && (
        <Modal transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setOpen(false)}>
          <View style={forms.over}>
            <Pressable accessibilityRole="button" accessibilityLabel="Fermer" style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
            <View accessibilityViewIsModal style={[forms.list, { backgroundColor: colors.surface, paddingBottom: insets.bottom + 8 }]}>
              <Txt kind="heading" style={forms.title}>
                {label}
              </Txt>
              <ScrollView>
                {options.map((option) => {
                  const selected = option.value === value;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      android_ripple={{ color: colors['surface-3'] }}
                      onPress={() => {
                        setOpen(false);
                        onChange(option.value);
                      }}
                      style={[css.row, forms.option]}
                    >
                      <View style={css.grow}>
                        <Txt kind={selected ? 'strong' : 'body'}>{option.label}</Txt>
                        {!!option.hint && <Txt kind="small">{option.hint}</Txt>}
                      </View>
                      {selected && <Icon name="check" color="marine-text" />}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </>
  );
}

/** A box to tick; the whole line is pressed. */
export function Toggle(props: { label: string; description?: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  const { label, description, value, onChange, disabled = false } = props;
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={css.row}
    >
      <View style={css.grow}>
        <Txt kind="strong">{label}</Txt>
        {!!description && <Txt kind="small">{description}</Txt>}
      </View>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {/* On Android the button is wider than its track: white, it was lost on the white of the card. */}
        {Platform.OS === 'android' ? (
          <Switch
            value={value}
            disabled={disabled}
            trackColor={{ true: `${colors['marine-text']}66`, false: colors.border }}
            thumbColor={colors[value ? 'marine-text' : 'border-strong']}
          />
        ) : (
          <Switch value={value} disabled={disabled} trackColor={{ true: colors.marine, false: colors['border-strong'] }} />
        )}
      </View>
    </Pressable>
  );
}

const pad = (value: number) => String(value).padStart(2, '0');
/** « 2026-12-24 » and « 14:30 » are days and hours of the calendar: read and written without any time zone. */
const toDate = (day: string, time = '12:00') => new Date(`${day}T${time}:00`);
const toDay = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const toTime = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

interface MomentProps {
  label: string;
  /** « 2026-12-24 » or « 14:30 »; empty when nothing is chosen. */
  value: string;
  onChange: (value: string) => void;
  error?: string;
  help?: string;
  disabled?: boolean;
}
/** The calendar of the phone. */
export const DateField = ({ min, max, ...props }: MomentProps & { min?: string; max?: string }) => <Moment {...props} mode="date" min={min} max={max} />;
/** The clock of the phone. */
export const TimeField = (props: MomentProps) => <Moment {...props} mode="time" />;
function Moment({ label, value, onChange, mode, min, max, error, help, disabled }: MomentProps & { mode: 'date' | 'time'; min?: string; max?: string }) {
  const theme = useMode();
  const day = mode === 'date';
  const current = day ? (value ? toDate(value) : new Date()) : toDate(toDay(new Date()), value || '09:00');
  const picked = (date: Date) => onChange(day ? toDay(date) : toTime(date));
  const limits = { minimumDate: min ? toDate(min) : undefined, maximumDate: max ? toDate(max) : undefined };
  if (Platform.OS === 'ios')
    return (
      <View style={css.field}>
        <Txt kind="label" color="text-2">
          {label}
        </Txt>
        <DateTimePicker
          accessibilityLabel={label}
          value={current}
          mode={mode}
          locale="fr-FR"
          themeVariant={theme}
          disabled={disabled}
          {...limits}
          onValueChange={(_, date) => picked(date)}
          style={{ alignSelf: 'flex-start' }}
        />
        {!!help && <Txt kind="small">{help}</Txt>}
        {!!error && <Problem text={error} />}
      </View>
    );
  return (
    <Opener
      label={label}
      value={value ? (day ? formatDate(value) : value) : day ? 'Choisir une date' : 'Choisir une heure'}
      empty={!value}
      icon={day ? 'calendar' : 'clock'}
      error={error}
      help={help}
      disabled={disabled}
      onPress={() => DateTimePickerAndroid.open({ value: current, mode, is24Hour: true, ...limits, onValueChange: (_, date) => picked(date) })}
    />
  );
}

const forms = StyleSheet.create({
  opener: { paddingHorizontal: 12, gap: 8 },
  over: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,27,77,0.5)' },
  list: { maxHeight: '75%', borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingTop: 16 },
  title: { paddingHorizontal: 16, paddingBottom: 8 },
  option: { paddingHorizontal: 16 },
});
