import { View } from 'react-native';
import { Txt } from './kit';
import { toneColors, useColors, type Tone } from './theme';

/** How far something has gone, from 0 to 100, its words above it: the bar alone says nothing. */
export function Meter({ label, value, percent, detail, tone = 'marine' }: { label: string; value: string; percent: number; detail?: string; tone?: Tone }) {
  const colors = useColors();
  const { fg } = toneColors(tone);
  return (
    <View accessible style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 }}>
        <Txt kind="strong">{label}</Txt>
        <Txt kind="strong" color={fg}>
          {value}
        </Txt>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: colors['surface-3'], overflow: 'hidden' }}>
        <View style={{ width: `${Math.max(0, Math.min(100, percent))}%`, height: 8, borderRadius: 4, backgroundColor: colors[fg] }} />
      </View>
      {!!detail && <Txt kind="small">{detail}</Txt>}
    </View>
  );
}
