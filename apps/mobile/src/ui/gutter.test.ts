import { expect, it, vi } from 'vitest';
import { gutterOf } from './gutter';

vi.mock('react-native', () => ({ useWindowDimensions: () => ({ width: 0 }) }));

it('keeps a page to the middle of a tablet only', () => {
  expect([gutterOf(390), gutterOf(760), gutterOf(1280)]).toEqual([0, 0, 260]);
});
