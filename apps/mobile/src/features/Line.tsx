import type { ReactNode } from 'react';
import { Pressable } from 'react-native';
import { css } from '../ui/kit';
import { spokenShortcut, SwipeRow, type Shortcut } from '../ui/SwipeRow';
import { useColors } from '../ui/theme';

/** One line of a long list, in its own card: the whole of it is pressed, and read as one. Pulled, it shows its `shortcut`. */
export function Line(props: { label: string; hint?: string; onPress: () => void; shortcut?: Shortcut; children: ReactNode }) {
  const { label, hint, onPress, shortcut, children } = props;
  const colors = useColors();
  const line = (
    <Pressable
      {...spokenShortcut(shortcut)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      android_ripple={{ color: colors['surface-3'] }}
      style={[css.card, { gap: 6, backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      {children}
    </Pressable>
  );
  return shortcut ? <SwipeRow shortcut={shortcut}>{line}</SwipeRow> : line;
}
