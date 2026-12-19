import { describe, expect, it } from 'vitest';
import { KeyedSemaphore, Semaphore } from './limits';

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('the places', () => {
  it('are never one too many, even for a newcomer at the moment a place is freed', async () => {
    const places = new Semaphore(1);
    let [inside, most] = [0, 0];
    const task = async () => {
      most = Math.max(most, (inside += 1));
      await Promise.resolve();
      inside -= 1;
    };
    const first = places.run(task).then(() => places.run(task));
    await Promise.all([first, ...Array.from({ length: 50 }, (_item, index) => Promise.resolve(index).then(() => places.run(task)))]);
    expect(most).toBe(1);
  });

  it('go on after a task that fails', async () => {
    const places = new KeyedSemaphore(1);
    await expect(places.run('a', () => Promise.reject(new Error('no')))).rejects.toThrow('no');
    let done = false;
    void places.run('a', async () => void (done = true));
    await tick();
    expect(done).toBe(true);
  });
});
