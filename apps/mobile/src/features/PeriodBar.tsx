import { Pressable, View } from 'react-native';
import { spanOf, shifted, type Span } from '../lib/days';
import { Button, css, Icon, Txt } from '../ui/kit';

const NAMES: Record<Span, string> = { day: 'Jour', week: 'Semaine', month: 'Mois' };
const AFTER: Record<Span, string> = { day: 'suivant', week: 'suivante', month: 'suivant' };
const BEFORE: Record<Span, string> = { day: 'précédent', week: 'précédente', month: 'précédent' };

/** A period between the one before and the one after; `onToday`: the way back, once another one is shown. */
export function StepBar(props: { label: string; before: string; after: string; onStep: (step: -1 | 1) => void; onToday?: () => void }) {
  const { label, before, after, onStep, onToday } = props;
  return (
    <View style={{ paddingHorizontal: 4 }}>
      <View style={css.between}>
        <Pressable accessibilityRole="button" accessibilityLabel={before} onPress={() => onStep(-1)} style={css.eye}>
          <Icon name="previous" color="marine-text" />
        </Pressable>
        <View accessibilityLiveRegion="polite" style={css.grow}>
          <Txt kind="heading" style={css.center}>
            {label}
          </Txt>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={after} onPress={() => onStep(1)} style={css.eye}>
          <Icon name="next" color="marine-text" />
        </Pressable>
      </View>
      {onToday && <Button look="link" label="Aujourd’hui" onPress={onToday} />}
    </View>
  );
}

/** The period shown, the one before and the one after; « Aujourd’hui » comes back. */
export function PeriodBar({ span, day, today, onChange }: { span: Span; day: string; today: string; onChange: (day: string) => void }) {
  const { from, to, label } = spanOf(span, day);
  return (
    <StepBar
      label={label}
      before={`${NAMES[span]} ${BEFORE[span]}`}
      after={`${NAMES[span]} ${AFTER[span]}`}
      onStep={(step) => onChange(shifted(span, day, step))}
      onToday={today < from || today > to ? () => onChange(today) : undefined}
    />
  );
}
