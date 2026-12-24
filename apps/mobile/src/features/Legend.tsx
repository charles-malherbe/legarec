import { Txt } from '../ui/kit';
import { View } from 'react-native';

/** How to read the figures above: a line a notion (Legende of the web portal). */
export const Legend = ({ title, items, note }: { title: string; items: { term: string; text: string }[]; note?: string }) => (
  <View style={{ gap: 4 }}>
    <Txt kind="label">{title}</Txt>
    {items.map(({ term, text }) => (
      <Txt key={term} kind="small">
        <Txt kind="label" color="text-2">
          {term}
        </Txt>
        {` : ${text}`}
      </Txt>
    ))}
    {!!note && <Txt kind="small">{note}</Txt>}
  </View>
);
