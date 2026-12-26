import { expect, it, vi } from 'vitest';
import { isHigher, SPARE } from './even';

vi.mock('react-native', () => ({ useWindowDimensions: () => ({ width: 0, fontScale: 1 }), View: 'View' }));

it('follows a higher line, and stops: a content that fills its line never makes the list grow', () => {
  let height = 0;
  const tell = (told: number) => {
    if (isHigher(told, height)) height = told;
  };
  for (const natural of [72, 96, 80]) tell(natural);
  expect(height).toBe(96);
  // Stretched to the height of its line, again and again.
  for (let times = 0; times < 50; times += 1) tell(height + SPARE);
  expect(height).toBe(96);
});
