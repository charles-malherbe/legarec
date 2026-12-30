import { expect, it, vi } from 'vitest';
import { barOf, cardEdgeOf, tabsOf } from './bar';

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, useWindowDimensions: () => ({ width: 0, height: 0 }) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));

it('gives the tabs the height of the bar that Android draws for the other pages', () => {
  // A phone, the same laid flat, a tablet both ways.
  expect([barOf(411, 914), barOf(914, 411), barOf(800, 1280), barOf(1280, 800)]).toEqual([56, 48, 64, 64]);
});
it('puts the bars of a tablet in line with its cards, and leaves those of a phone alone', () => {
  expect([cardEdgeOf(411, 914), cardEdgeOf(914, 411), cardEdgeOf(600, 960), cardEdgeOf(800, 1280), cardEdgeOf(1280, 800)]).toEqual([null, null, 16, 36, 276]);
});
it.each([
  [600, 16],
  [800, 36],
  [1280, 276],
])('spreads the five tabs from one side of the cards to the other, %i points wide', (width, edge) => {
  const { margin, inner, outer, blank } = tabsOf(width, edge, 5);
  expect(2 * margin + 2 * outer + 3 * inner).toBeCloseTo(width);
  const first = margin + (outer - blank) / 2;
  const centres = [first, ...[0.5, 1.5, 2.5].map((steps) => margin + outer + inner * steps), width - margin - (outer - blank) / 2];
  // The disc is 60 points wide.
  expect(centres[0]! - 30).toBeCloseTo(edge);
  expect(centres[4]! + 30).toBeCloseTo(width - edge);
  for (const at of [1, 2, 3, 4]) expect(centres[at]! - centres[at - 1]!).toBeCloseTo(inner);
  expect(blank).toBeGreaterThan(0);
});
it('keeps the tabs of the narrowest tablet apart', () => {
  // 600 points wide: the discs of two neighbours do not touch.
  expect(tabsOf(600, 16, 5).inner).toBeGreaterThan(70);
});
