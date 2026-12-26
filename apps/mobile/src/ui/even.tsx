import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Every line of a list as high as its highest one (request of the user, 26/12/2026): nothing is cut to get there.
 * A line says how high its content is, before it is painted; its list answers with the height of all.
 */
interface List {
  height: number;
  tell: (height: number) => void;
}
const Lines = createContext<List | null>(null);
const Cards = createContext<List | null>(null);

/**
 * A line is a point higher than what was told, for the thin line under each but the last (`SPARE`). A content that fills
 * its line says that point again: it is not a higher one, or the list would grow for ever.
 */
export const SPARE = 1;
export const isHigher = (told: number, known: number) => told > known + SPARE;

function useList(): List {
  const { width, fontScale } = useWindowDimensions();
  // Turned, or its letters enlarged, the phone starts again.
  const size = `${width}:${fontScale}`;
  const [known, setKnown] = useState({ size, height: 0 });
  const tell = useCallback((height: number) => setKnown((was) => (was.size === size && !isHigher(height, was.height) ? was : { size, height })), [size]);
  const height = known.size === size ? known.height : 0;
  return useMemo(() => ({ height, tell }), [height, tell]);
}
/** The lines of a card or of a window are one list. */
export const EvenLines = ({ children }: { children: ReactNode }) => (
  <Cards.Provider value={null}>
    <Lines.Provider value={useList()}>{children}</Lines.Provider>
  </Cards.Provider>
);
/** A list whose lines are cards. */
export const useCards = useList;
export const CardOf = ({ list, children }: { list: List; children: ReactNode }) => <Cards.Provider value={list}>{children}</Cards.Provider>;
export const EvenCards = ({ children }: { children: ReactNode }) => <CardOf list={useList()}>{children}</CardOf>;

/** For a line: `around` is what it adds above and below its content. Give `outer` to the line, `inner` to its content. */
function useEven(list: List | null, around: number) {
  const content = useRef<ComponentRef<typeof View>>(null);
  const tell = list?.tell;
  const say = (height: number) => {
    if (height > 0) tell?.(Math.ceil(height + around));
  };
  const first = useRef(say);
  useLayoutEffect(() => {
    first.current = say;
  });
  useLayoutEffect(() => {
    if (tell) first.current(content.current?.getBoundingClientRect().height ?? 0);
  }, [tell]);
  return {
    outer: list && list.height > 0 ? { minHeight: list.height + SPARE } : undefined,
    inner: { ref: content, onLayout: tell && ((event: { nativeEvent: { layout: { height: number } } }) => say(event.nativeEvent.layout.height)) },
  };
}
export const useEvenLine = (around: number, alone = false) => {
  const list = useContext(Lines);
  return useEven(alone ? null : list, around);
};
export const useEvenCard = (around: number) => useEven(useContext(Cards), around);

/** A line made of several things, such as a text and its buttons: what is inside is no longer a line of the list. */
export function Even({ children, style, accessible }: { children: ReactNode; style?: StyleProp<ViewStyle>; accessible?: boolean }) {
  const { outer, inner } = useEvenLine(0);
  return (
    <View accessible={accessible} style={outer}>
      <View {...inner} style={style}>
        <Lines.Provider value={null}>{children}</Lines.Provider>
      </View>
    </View>
  );
}
