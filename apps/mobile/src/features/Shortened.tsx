import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Button } from '../ui/kit';

const STEP = 25;
/** A list inside a page: its first lines, then the next ones when asked. */
export function Shortened<T>({ items, row }: { items: readonly T[]; row: (item: T, last: boolean) => ReactNode }) {
  const [limit, setLimit] = useState(STEP);
  const shown = items.slice(0, limit);
  return (
    <>
      <View>{shown.map((item, index) => row(item, index === shown.length - 1))}</View>
      {items.length > limit && <Button look="secondary" label={`Voir la suite (${items.length - limit})`} onPress={() => setLimit(limit + STEP)} />}
    </>
  );
}
