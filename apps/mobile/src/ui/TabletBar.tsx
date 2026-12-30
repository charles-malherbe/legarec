import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useBarHeight } from './bar';
import { Icon } from './kit';
import { Mark } from './Mark';
import { useColors, useFamily } from './theme';

interface Props {
  title: string;
  /** From the side of the screen to the cards. */
  edge: number;
  onBack?: () => void;
  end?: ReactNode;
  /** The home page goes on in blue below its bar: no shadow between the two. */
  flat?: boolean;
}
/** The blue bar of a tablet, across the whole screen, with what it holds in line with the cards below (request of the user, 26/12/2026). */
export function TabletBar({ title, edge, onBack, end = <Mark />, flat }: Props) {
  const colors = useColors();
  const fontFamily = useFamily();
  return (
    <View style={[style.bar, { height: useBarHeight() ?? BAR, paddingHorizontal: edge, backgroundColor: colors.nuit, elevation: flat ? 0 : 4 }]}>
      {onBack && (
        <Pressable accessibilityRole="button" accessibilityLabel="Retour" onPress={onBack} style={style.back}>
          <Icon name="back" size={24} color="on-primary" />
        </Pressable>
      )}
      <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.3} style={[style.title, { color: colors['on-primary'], fontFamily }]}>
        {title}
      </Text>
      <View style={style.end}>{end}</View>
    </View>
  );
}
const BAR = 64;
const style = StyleSheet.create({
  // Its content is in the middle of the last 64 points, below the clock of the tablet.
  bar: { flexDirection: 'row', alignItems: 'flex-end' },
  // The arrow itself starts with the cards: the room around it, for the finger, goes beyond them.
  back: { width: 48, height: BAR, marginLeft: -12, marginRight: 8, alignItems: 'center', justifyContent: 'center' },
  end: { height: BAR, justifyContent: 'center' },
  title: { flex: 1, height: BAR, lineHeight: BAR, fontSize: 20, fontWeight: '700', textAlignVertical: 'center' },
});
