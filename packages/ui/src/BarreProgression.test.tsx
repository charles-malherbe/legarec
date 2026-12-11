import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BarreProgression, ChargementDePage, PROGRESSION_DELAY } from './BarreProgression';
import { axeViolations, renderUi } from './testing';

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  delete document.documentElement.dataset.motion;
});
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const shown = () => document.querySelector('[data-mounted]') !== null;
function Reads({ answer, initial }: { answer: Promise<string>; initial?: string }) {
  useQuery({ queryKey: ['x'], queryFn: () => answer, ...(initial ? { initialData: initial } : {}) });
  return null;
}
const start = (children: React.ReactNode) =>
  renderUi(
    <QueryClientProvider client={new QueryClient()}>
      <BarreProgression />
      {children}
    </QueryClientProvider>,
  );

it('shows once a first load lasts, and leaves with its answer', async () => {
  let arrive = (_text: string) => {};
  start(<Reads answer={new Promise((resolve) => (arrive = resolve))} />);
  await wait(PROGRESSION_DELAY - 100);
  expect(shown()).toBe(false);
  await wait(200);
  expect(shown()).toBe(true);
  vi.useRealTimers();
  expect(await axeViolations(document.body)).toEqual([]);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await act(async () => arrive('ok'));
  await vi.waitFor(() => expect(shown()).toBe(false));
});
it('shows while the code of a page is loaded', async () => {
  start(<ChargementDePage />);
  await wait(PROGRESSION_DELAY + 50);
  expect(shown()).toBe(true);
});
it('says nothing of what is read again behind what is shown', async () => {
  start(<Reads answer={new Promise(() => {})} initial="déjà là" />);
  await wait(PROGRESSION_DELAY * 2);
  expect(shown()).toBe(false);
});
it('never moves when the animations are reduced', async () => {
  document.documentElement.dataset.motion = 'reduced';
  start(<ChargementDePage />);
  await wait(PROGRESSION_DELAY * 2);
  expect(shown()).toBe(false);
});
