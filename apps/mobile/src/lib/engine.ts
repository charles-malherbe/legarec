/** What the engine of the phone (Hermes) lacks of ES2023, which the shared packages may use: loaded before every screen. */
if (typeof Array.prototype.toSorted !== 'function')
  Object.defineProperty(Array.prototype, 'toSorted', {
    configurable: true,
    writable: true,
    value<T>(this: T[], compare?: (a: T, b: T) => number): T[] {
      return [...this].sort(compare);
    },
  });
export {};
