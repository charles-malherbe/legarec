import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { callState, resetCalls } from '../../mocks/routes/calls';
import { mockApi, openAs } from '../../testing';
import { INCOMING_POLL_MS } from './IncomingCall';

// A call that rings after the page has opened is asked for every 5 seconds, not read once.
vi.mock('@legarec/platform', async (original) => ({ ...(await original<object>()), startCall: vi.fn(), openExternal: vi.fn() }));
mockApi();
beforeEach(() => {
  resetCalls();
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
});
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('opens the window of a call that rings after the page, within 5 seconds, and not again once declined', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  openAs('cl', '/');
  await screen.findByRole('heading', { level: 1 });
  expect(screen.queryByRole('button', { name: /Décrocher/u })).toBeNull();
  callState.incoming = true;
  await wait(INCOMING_POLL_MS);
  expect(await screen.findByRole('button', { name: /Décrocher/u })).toBeVisible();
  expect(screen.getByText('Julien FERRAND')).toBeVisible();
  await user.click(screen.getByRole('button', { name: /Refuser/u }));
  expect(screen.queryByRole('button', { name: /Décrocher/u })).toBeNull();
  await wait(INCOMING_POLL_MS * 2);
  expect(screen.queryByRole('button', { name: /Décrocher/u })).toBeNull();
});
