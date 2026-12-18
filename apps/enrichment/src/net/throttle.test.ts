import { describe, expect, it } from 'vitest';
import { Throttle } from './throttle';

function clock() {
  let time = 0;
  const left: number[] = [];
  const sleepers: { at: number; wake: () => void }[] = [];
  const throttle = new Throttle(
    5,
    () => time,
    (ms) => new Promise<void>((wake) => void sleepers.push({ at: time + ms, wake })),
  );
  return {
    throttle,
    left,
    go: () => throttle.turn().then(() => void left.push(time)),
    async until(end: number) {
      for (;;) {
        await new Promise((resolve) => setImmediate(resolve));
        const next = sleepers.toSorted((a, b) => a.at - b.at)[0];
        if (!next || next.at > end) break;
        time = Math.max(time, next.at);
        sleepers.splice(sleepers.indexOf(next), 1);
        next.wake();
      }
      time = end;
    },
  };
}

describe('Throttle', () => {
  it('spaces the requests evenly', async () => {
    const { go, left, until } = clock();
    for (let index = 0; index < 4; index += 1) void go();
    await until(1_000);
    expect(left).toEqual([0, 200, 400, 600]);
  });

  it('when asked to hold back, lets nothing go before, then spaces again those already waiting', async () => {
    const { go, left, until, throttle } = clock();
    for (let index = 0; index < 4; index += 1) void go();
    await until(100);
    throttle.hold(3_000);
    await until(10_000);
    expect(left[0]).toBe(0);
    expect(left).toHaveLength(4);
    for (const [index, at] of left.slice(1).entries()) expect(at).toBeGreaterThanOrEqual(3_100 + index * 200);
  });

  it('gives up with its caller', async () => {
    const throttle = new Throttle(1);
    await throttle.turn();
    const controller = new AbortController();
    const waiting = throttle.turn(controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  });
});
