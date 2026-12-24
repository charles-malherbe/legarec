import type { ReactNode } from 'react';
import { Pressable } from 'react-native';
import { css } from '../ui/kit';
import { useColors } from '../ui/theme';

/** One line of a long list, in its own card: the whole of it is pressed, and read as one. */
export function Line({ label, hint, onPress, children }: { label: string; hint?: string; onPress: () => void; children: ReactNode }) {
  const colors = useColors();
  return (
    <Pressable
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
}
