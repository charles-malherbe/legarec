import { View } from 'react-native';
import { Button, css, Txt } from '../ui/kit';
import { useColors } from '../ui/theme';

/** What is chosen, under the list, as long as lines are being chosen. */
export function Chosen(props: { label: string; hint: string; empty: boolean; onAct: () => void; onStop: () => void }) {
  const { label, hint, empty, onAct, onStop } = props;
  const colors = useColors();
  return (
    <View style={{ padding: 12, gap: 8, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
      <Txt kind="strong">{empty ? hint : label}</Txt>
      <View style={css.wrap}>
        <Button label="Actions groupées" disabled={empty} style={css.grow} onPress={onAct} />
        <Button look="secondary" label="Terminer" onPress={onStop} />
      </View>
    </View>
  );
}
