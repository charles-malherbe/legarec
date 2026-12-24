import { expect, it, vi } from 'vitest';

it('gives the engine of the phone what it lacks', async () => {
  const known = Object.getOwnPropertyDescriptor(Array.prototype, 'toSorted')!;
  Reflect.deleteProperty(Array.prototype, 'toSorted');
  try {
    vi.resetModules();
    await import('./engine');
    const list = [3, 1, 2];
    expect(list.toSorted((a, b) => a - b)).toEqual([1, 2, 3]);
    expect(list).toEqual([3, 1, 2]);
    expect(Object.keys(list)).toEqual(['0', '1', '2']);
  } finally {
    Object.defineProperty(Array.prototype, 'toSorted', known);
  }
});
