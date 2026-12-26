import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { shownCount, spoken, type MenuItem } from '../lib/menu';
import { open } from '../lib/open';
import type { Color } from './colors';
import type { IconName } from './icons';
import { css, Icon, Txt } from './kit';
import { toneColors, useBigText, useColors, type Tone } from './theme';

/** An icon on a soft disc: the mark of a line or of a tile. */
export function Disc({ icon, tone = 'marine', size = 40 }: { icon: IconName; tone?: Tone; size?: number }) {
  const colors = useColors();
  const { bg, fg } = toneColors(tone);
  return (
    <View style={[local.disc, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors[bg] }]}>
      <Icon name={icon} size={size * 0.52} color={fg} />
    </View>
  );
}

/** Gold for what waits for an action, never for the text itself. */
export function Counter({ value, action = false }: { value: number; action?: boolean }) {
  const colors = useColors();
  return (
    <View style={[local.counter, { backgroundColor: action ? colors.or : colors['surface-3'] }]}>
      <Txt kind="label" style={action ? { color: '#001B4D' } : undefined}>
        {shownCount(value)}
      </Txt>
    </View>
  );
}

export function Initials({ name, size = 52, bg = 'marine' }: { name: string; size?: number; bg?: Color }) {
  const colors = useColors();
  const letters = name
    .split(/[\s-]+/u)
    .map((word) => word[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <View
      style={[local.disc, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors[bg] }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Txt kind="heading" color="on-primary">
        {letters}
      </Txt>
    </View>
  );
}

/** Two to a row, one when the text is enlarged. */
export const Tiles = ({ items, compact = false }: { items: MenuItem[]; compact?: boolean }) => (
  <View style={local.tiles}>
    {items.map((item) => (
      <Tile key={item.path} item={item} compact={compact} />
    ))}
  </View>
);

/** « Contentieux » with its icon and its count: narrower, a tile takes the whole row rather than cut a word. */
const LONGEST_WORD = 163;
function Tile({ item, compact }: { item: MenuItem; compact: boolean }) {
  const { fontScale } = useWindowDimensions();
  const big = useBigText();
  const colors = useColors();
  const mark = item.count ? <Counter value={item.count} action={item.action} /> : item.outside && <Icon name="external" size={16} color="text-3" />;
  return (
    <View
      style={[local.tile, compact ? { minWidth: LONGEST_WORD * fontScale } : big && css.whole, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={spoken(item)}
        onPress={() => open(item.path)}
        android_ripple={{ color: colors['surface-3'] }}
        style={compact ? local.line : local.press}
      >
        {compact ? (
          <>
            <Icon name={item.icon} size={20} color="marine-text" />
            <Txt kind="strong" style={css.grow}>
              {item.label}
            </Txt>
            {mark}
          </>
        ) : (
          <>
            <View style={css.between}>
              <Disc icon={item.icon} />
              {mark}
            </View>
            <Txt kind="strong">{item.label}</Txt>
          </>
        )}
      </Pressable>
    </View>
  );
}

const local = StyleSheet.create({
  disc: { alignItems: 'center', justifyContent: 'center' },
  counter: { minWidth: 26, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, alignItems: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '45%', borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, overflow: 'hidden' },
  line: { flexGrow: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 10 },
  press: { flexGrow: 1, minHeight: 96, justifyContent: 'space-between', gap: 10, padding: 14 },
});
