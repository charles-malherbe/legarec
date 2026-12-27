import { beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.hoisted(() => vi.fn());
vi.mock('expo-router', () => ({ router: { push } }));
const { forgetReminder, openCase, reminderAsked, takeCall } = await import('./open');

describe('a case opened to send a reminder (27/12/2026)', () => {
  beforeEach(() => {
    forgetReminder();
    takeCall('');
  });

  it('opens on the channel of the reminder, for that case alone and until it is forgotten', () => {
    openCase('a', { remind: 'SMS' });
    // Nothing of it in the address, which a link could write.
    expect(push).toHaveBeenLastCalledWith({ pathname: '/debiteurs/[id]', params: { id: 'a' } });
    expect(reminderAsked('b')).toBeUndefined();
    expect(reminderAsked('a')).toBe('SMS');
    forgetReminder();
    expect(reminderAsked('a')).toBeUndefined();
  });

  it('forgets it when a case is opened for something else', () => {
    openCase('a', { remind: 'EMAIL' });
    openCase('a', { call: true });
    expect(reminderAsked('a')).toBeUndefined();
    expect(takeCall('a')).toBe(true);
    expect(takeCall('a')).toBe(false);
  });
});
