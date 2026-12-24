import { View } from 'react-native';
import type { Color } from './colors';
import { css, Txt } from './kit';
import { useColors } from './theme';

/** How far something has come: `value` from 0 to 100. The figure is always written beside it. */
export function Progress({ value, color = 'marine' }: { value: number; color?: Color }) {
  const colors = useColors();
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colors['surface-3'] }}
    >
      <View style={{ height: 8, borderRadius: 4, width: `${Math.min(100, Math.max(0, value))}%`, backgroundColor: colors[color] }} />
    </View>
  );
}

export interface Series {
  name: string;
  color: Color;
}
export interface BarRow {
  label: string;
  /** One value a series, in the same order; `texts`: as they are written. */
  values: number[];
  texts: string[];
  sub?: string;
}
/** Bars side by side on one scale, each with its figure: a chart that is read without its drawing. `max`: the end of the scale. */
export function Bars({ rows, series, max }: { rows: BarRow[]; series: Series[]; max?: number }) {
  const colors = useColors();
  const highest = max ?? Math.max(1, ...rows.flatMap((row) => row.values));
  return (
    <View style={{ gap: 14 }}>
      {series.length > 1 && (
        <View style={[css.wrap, { columnGap: 16 }]}>
          {series.map((item) => (
            <View key={item.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: colors[item.color] }} />
              <Txt kind="small">{item.name}</Txt>
            </View>
          ))}
        </View>
      )}
      {rows.map((row) => (
        <View
          key={row.label}
          accessible
          accessibilityLabel={[
            row.label,
            ...series.map((item, index) => (series.length > 1 ? `${item.name} ${row.texts[index] ?? ''}` : row.texts[index])),
            row.sub,
          ]
            .filter(Boolean)
            .join(', ')}
          style={{ gap: 4 }}
        >
          <View style={[css.wrap, { justifyContent: 'space-between' }]}>
            <Txt kind="label">{row.label}</Txt>
            {!!row.sub && <Txt kind="small">{row.sub}</Txt>}
          </View>
          {series.map((item, index) => (
            <View key={item.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={css.grow}>
                <Progress value={(100 * Math.max(0, row.values[index] ?? 0)) / highest} color={item.color} />
              </View>
              <Txt kind="small" color="text-2" style={{ minWidth: 88, textAlign: 'right', fontVariant: ['tabular-nums'] }}>
                {row.texts[index]}
              </Txt>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
