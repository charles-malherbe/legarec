import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useEvenCard } from '../ui/even';
import { CARD_PADDING, css } from '../ui/kit';
import { spokenShortcut, SwipeRow, type Shortcut } from '../ui/SwipeRow';
import { useColors } from '../ui/theme';

/** One line of a long list, in its own card: the whole of it is pressed, and read as one. Pulled, it shows its `shortcut`. */
export function Line(props: { label: string; hint?: string; onPress: () => void; shortcut?: Shortcut; children: ReactNode }) {
  const { label, hint, onPress, shortcut, children } = props;
  const colors = useColors();
  const { outer, inner } = useEvenCard(2 * CARD_PADDING);
  const line = (
    <Pressable
      {...spokenShortcut(shortcut)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      android_ripple={{ color: colors['surface-3'] }}
      style={[css.card, { backgroundColor: colors.surface, borderColor: colors.border }, outer]}
    >
      <View {...inner} style={{ gap: 6 }}>
        {children}
      </View>
    </Pressable>
  );
  return shortcut ? <SwipeRow shortcut={shortcut}>{line}</SwipeRow> : line;
}
