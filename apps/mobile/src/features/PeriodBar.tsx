import { Pressable, View } from 'react-native';
import { spanOf, shifted, type Span } from '../lib/days';
import { Button, css, Icon, Txt } from '../ui/kit';

const NAMES: Record<Span, string> = { day: 'Jour', week: 'Semaine', month: 'Mois' };
const AFTER: Record<Span, string> = { day: 'suivant', week: 'suivante', month: 'suivant' };
const BEFORE: Record<Span, string> = { day: 'précédent', week: 'précédente', month: 'précédent' };

/** The period shown, the one before and the one after; « Aujourd’hui » comes back. */
export function PeriodBar({ span, day, today, onChange }: { span: Span; day: string; today: string; onChange: (day: string) => void }) {
  const { from, to, label } = spanOf(span, day);
  return (
    <View style={{ paddingHorizontal: 4 }}>
      <View style={css.between}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${NAMES[span]} ${BEFORE[span]}`}
          onPress={() => onChange(shifted(span, day, -1))}
          style={css.eye}
        >
          <Icon name="previous" color="marine-text" />
        </Pressable>
        <View accessibilityLiveRegion="polite" style={css.grow}>
          <Txt kind="heading" style={css.center}>
            {label}
          </Txt>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${NAMES[span]} ${AFTER[span]}`}
          onPress={() => onChange(shifted(span, day, 1))}
          style={css.eye}
        >
          <Icon name="next" color="marine-text" />
        </Pressable>
      </View>
      {(today < from || today > to) && <Button look="link" label="Aujourd’hui" onPress={() => onChange(today)} />}
    </View>
  );
}
