import { useCallback, useRef, type ComponentRef } from 'react';
import type { LayoutChangeEvent, ScrollView } from 'react-native';

/** The parts of a long page: each says where it stands (`placed`), and the one named in the address (`asked`) comes in sight. */
export function useParts(asked?: string) {
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const places = useRef(new Map<string, number>());
  const goTo = useCallback((part: string) => page.current?.scrollTo({ y: Math.max(0, (places.current.get(part) ?? 0) - 12), animated: true }), []);
  const placed = useCallback(
    (part: string, { nativeEvent }: LayoutChangeEvent) => {
      const first = !places.current.has(part);
      places.current.set(part, nativeEvent.layout.y);
      if (first && asked === part) goTo(part);
    },
    [asked, goTo],
  );
  return { page, goTo, placed };
}
