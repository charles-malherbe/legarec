import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetReminder, knownCase, openCase, reminderAsked, takeCall } from './open';

const push = vi.hoisted(() => vi.fn());
vi.mock('expo-router', () => ({ router: { push } }));

describe('a case opened from a list', () => {
  beforeEach(() => push.mockClear());

  it('dials once, for the case that was asked and no other', () => {
    openCase('a', { call: true });
    expect(push).toHaveBeenCalledWith({ pathname: '/debiteurs/[id]', params: { id: 'a' } });
    expect(takeCall('a')).toBe(true);
    expect(takeCall('a')).toBe(false);

    openCase('a', { call: true });
    expect(takeCall('b')).toBe(false);
    expect(takeCall('a')).toBe(false);
  });

  it('dials nothing when the case is only opened, even after a call that never came', () => {
    openCase('a', { call: true });
    openCase('a');
    expect(takeCall('a')).toBe(false);
  });

  it('is found in any list already read, whatever its filters, and never asked for', () => {
    const client = new QueryClient();
    const page = (...ids: string[]) => ({ items: ids.map((id) => ({ id })) });
    client.setQueryData(['/cases/search', { status: 'all' }, ''], { pages: [page('a'), page('b')], pageParams: [1, 2] });
    client.setQueryData(['/cases/search', { status: 'overdue' }, 'x'], { pages: [page('c')], pageParams: [1] });
    expect(knownCase(client, 'b')?.id).toBe('b');
    expect(knownCase(client, 'c')?.id).toBe('c');
    expect(knownCase(client, 'd')).toBeUndefined();
    expect(client.isFetching()).toBe(0);
  });

  it('opens on the channel of a reminder, for that case alone and until it is forgotten (27/12/2026)', () => {
    openCase('a', { remind: 'SMS' });
    // Nothing of it in the address, which a link could write.
    expect(push).toHaveBeenCalledWith({ pathname: '/debiteurs/[id]', params: { id: 'a' } });
    expect(reminderAsked('b')).toBeUndefined();
    expect(reminderAsked('a')).toBe('SMS');
    forgetReminder();
    expect(reminderAsked('a')).toBeUndefined();
  });

  it('forgets the reminder when a case is opened for something else', () => {
    openCase('a', { remind: 'EMAIL' });
    openCase('a', { call: true });
    expect(reminderAsked('a')).toBeUndefined();
    expect(takeCall('a')).toBe(true);
  });
});
