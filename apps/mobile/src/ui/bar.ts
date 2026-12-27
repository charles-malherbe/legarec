import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { gutterOf } from './gutter';

const isTablet = (width: number, height: number) => Math.min(width, height) >= 600;
/**
 * The blue bar of a page is drawn by Android, that of the tabs by the application, 8 points higher when left alone:
 * « L. » moved from one page to the next. These are Android's own heights (`actionBarSize`): a tablet, a phone laid flat, a phone.
 */
export const barOf = (width: number, height: number) => (isTablet(width, height) ? 64 : width > height ? 48 : 56);
/** With the bar of the phone above it; on iOS, both are already of the same height. */
export function useBarHeight() {
  const { width, height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  return Platform.OS === 'android' ? top + barOf(width, height) : undefined;
}

/** From the side of a tablet to its cards: what the two bars hold stands above and below them. Null on a phone, whose cards fill the width. */
export const cardEdgeOf = (width: number, height: number) => (isTablet(width, height) ? 16 + gutterOf(width) : null);
export function useCardEdge() {
  const { width, height } = useWindowDimensions();
  return cardEdgeOf(width, height);
}

/** The disc behind the icon of a tab, and the 5 points that the navigator keeps on each side of it. */
export const PILL = 60;
const AROUND = 5;
/** The tabs of a tablet: the first disc starts where the cards start, the last one ends where they end, all equally far apart. */
export function tabsOf(width: number, edge: number, tabs: number) {
  const margin = edge - AROUND;
  const item = PILL + 2 * AROUND;
  const step = (width - 2 * margin - item) / (tabs - 1);
  return { margin, inner: step, outer: (step + item) / 2, blank: (step - item) / 2 };
}
