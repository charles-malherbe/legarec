import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({
  kept: new Map<string, string>(),
  granted: false,
  accepts: true,
  firebase: true,
  sent: [] as [string, unknown][],
  shown: [] as string[],
  touched: null as object | null,
  order: [] as string[],
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: (key: string) => Promise.resolve(phone.kept.get(key) ?? null),
  setItemAsync: (key: string, value: string) => Promise.resolve(void phone.kept.set(key, value)),
}));
vi.mock('./api', () => ({
  DEMO: false,
  api: (_: unknown, path: string, init: { method: string; body?: unknown }) => Promise.resolve(void phone.sent.push([`${init.method} ${path}`, init.body])),
}));
let handle: (notice: object) => Promise<{ shouldShowBanner: boolean }> = () => Promise.reject(new Error('unset'));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 6 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
  setNotificationHandler: ({ handleNotification }: { handleNotification: typeof handle }) => void (handle = handleNotification),
  setNotificationChannelAsync: () => Promise.resolve(void phone.order.push('channel')),
  getPermissionsAsync: () => Promise.resolve({ granted: phone.granted }),
  requestPermissionsAsync: () => {
    phone.order.push('asked');
    phone.granted = phone.accepts;
    return Promise.resolve({ granted: phone.granted });
  },
  getDevicePushTokenAsync: () => (phone.firebase ? Promise.resolve({ data: 'adresse' }) : Promise.reject(new Error('E_REGISTRATION_FAILED'))),
  scheduleNotificationAsync: ({ content }: { content: { body: string } }) => Promise.resolve(void phone.shown.push(content.body)),
  dismissAllNotificationsAsync: () => Promise.resolve(void (phone.shown = [])),
  getLastNotificationResponse: () => phone.touched,
  clearLastNotificationResponse: () => void (phone.touched = null),
  addNotificationResponseReceivedListener: () => ({ remove: () => undefined }),
  addNotificationReceivedListener: () => ({ remove: () => undefined }),
  addPushTokenListener: () => ({ remove: () => undefined }),
}));
const { decline, listen, NoPushError, renew, stateFor, turnOff, turnOn } = await import('./push');

describe('the notifications of this phone', () => {
  beforeEach(() => {
    phone.kept.clear();
    Object.assign(phone, { granted: false, accepts: true, firebase: true, sent: [], shown: [], touched: null, order: [] });
  });
  it('are asked for once a channel exists, told to the server, then shown', async () => {
    expect(await stateFor('u1')).toBe('NEW');
    expect(await turnOn('u1')).toBe(true);
    expect(phone.order).toEqual(['channel', 'asked']);
    expect(phone.sent).toEqual([['PUT /account/push', { token: 'adresse' }]]);
    expect(phone.shown).toEqual(['Les notifications sont activées sur ce téléphone.']);
    expect(await stateFor('u1')).toBe('ON');
    // A colleague on the same phone chooses for themselves.
    expect(await stateFor('u2')).toBe('NEW');
  });
  it('stay off when the person refuses, or when this version has no Firebase', async () => {
    phone.accepts = false;
    expect(await turnOn('u1')).toBe(false);
    phone.accepts = true;
    phone.firebase = false;
    await expect(turnOn('u1')).rejects.toBeInstanceOf(NoPushError);
    expect([phone.sent, await stateFor('u1')]).toEqual([[], 'NEW']);
  });
  it('are renewed by each session that wants them, silently', async () => {
    await renew('u1');
    expect(phone.sent).toEqual([]);
    await turnOn('u1');
    await renew('u1');
    expect(phone.sent).toHaveLength(2);
    phone.firebase = false;
    await expect(renew('u1')).resolves.toBeUndefined();
    phone.granted = false;
    expect(await stateFor('u1')).toBe('BLOCKED');
  });
  it('stop on this phone, and are not proposed again', async () => {
    await turnOn('u1');
    await turnOff('u1');
    expect([phone.sent.at(-1), phone.shown, await stateFor('u1')]).toEqual([['DELETE /account/push', undefined], [], 'OFF']);
    await decline('u2');
    expect(await stateFor('u2')).toBe('OFF');
  });
  it('open the page once, and add no banner to an application in front', () => {
    const opened = vi.fn();
    phone.touched = {};
    listen({ opened, received: vi.fn(), moved: vi.fn() })();
    listen({ opened, received: vi.fn(), moved: vi.fn() })();
    expect(opened).toHaveBeenCalledTimes(1);
  });
  it('leave the bell to say what comes from the server', async () => {
    expect((await handle({ request: { trigger: { type: 'push' } } })).shouldShowBanner).toBe(false);
    expect((await handle({ request: { trigger: null } })).shouldShowBanner).toBe(true);
  });
});
