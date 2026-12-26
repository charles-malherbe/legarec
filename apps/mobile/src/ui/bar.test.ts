import { expect, it, vi } from 'vitest';
import { barOf } from './bar';

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, useWindowDimensions: () => ({ width: 0, height: 0 }) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));

it('gives the tabs the height of the bar that Android draws for the other pages', () => {
  // A phone, the same laid flat, a tablet both ways.
  expect([barOf(411, 914), barOf(914, 411), barOf(800, 1280), barOf(1280, 800)]).toEqual([56, 48, 64, 64]);
});
