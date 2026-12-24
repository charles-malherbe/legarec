import * as Notices from 'expo-notifications';
import * as Vault from 'expo-secure-store';
import { z } from 'zod';
import { api, DEMO } from './api';

/**
 * The notifications of this phone (24/12/2026). The server sends them through Firebase, and the phone shows them even when the
 * application is closed: they say what happened, never who, which case nor how much. They follow the session: signed out here
 * or closed from anywhere, the phone is told nothing more. What the person chose is kept for them alone on this phone.
 */
const CHOICE = 'legarec.push';
/** Named by the server in each message (apps/api/src/push/fcm.ts). */
const CHANNEL = 'legarec';
const TIMEOUT_MS = 20_000;

/** This version has no Firebase project, or this phone no Google Play services. */
export class NoPushError extends Error {}
/** NEW: this person has not been asked yet on this phone. BLOCKED: wanted, and refused by the settings of the phone. */
export type PhoneNotices = 'NEW' | 'ON' | 'OFF' | 'BLOCKED';

// With the application in front, the bell says it: only what the application itself writes appears.
Notices.setNotificationHandler({
  handleNotification: ({ request }) => {
    const shown = !fromServer(request);
    return Promise.resolve({ shouldShowBanner: shown, shouldShowList: shown, shouldPlaySound: false, shouldSetBadge: false });
  },
});
const fromServer = ({ trigger }: Notices.NotificationRequest) => trigger !== null && 'type' in trigger && trigger.type === 'push';

const choose = (userId: string, on: boolean) => Vault.setItemAsync(CHOICE, `${userId}:${on ? 'on' : 'off'}`);
const allowed = async () => (await Notices.getPermissionsAsync()).granted;
export async function stateFor(userId: string): Promise<PhoneNotices> {
  const [whose, choice] = ((await Vault.getItemAsync(CHOICE).catch(() => null)) ?? '').split(':');
  if (whose !== userId) return 'NEW';
  if (choice !== 'on') return 'OFF';
  return (await allowed()) ? 'ON' : 'BLOCKED';
}

/** The address of this phone, as Firebase gives it. The demonstration has none, and sends nothing. */
async function address(): Promise<string> {
  if (DEMO) return 'telephone-de-demonstration';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error('No answer')), TIMEOUT_MS);
  });
  try {
    return String((await Promise.race([Notices.getDevicePushTokenAsync(), late])).data);
  } catch (error) {
    throw new NoPushError('No address', { cause: error });
  } finally {
    clearTimeout(timer);
  }
}
const register = (token: string) => api(z.undefined(), '/account/push', { method: 'PUT', body: { token } });

/** False when the person, or the settings of the phone, refuse. */
export async function turnOn(userId: string): Promise<boolean> {
  // Android 13 asks nothing before a channel exists.
  await Notices.setNotificationChannelAsync(CHANNEL, {
    name: 'Notifications de Legarec',
    importance: Notices.AndroidImportance.HIGH,
    lockscreenVisibility: Notices.AndroidNotificationVisibility.PUBLIC,
  });
  if (!(await allowed()) && !(await Notices.requestPermissionsAsync()).granted) return false;
  await register(await address());
  await choose(userId, true);
  // Seen at once as the next ones will be.
  await Notices.scheduleNotificationAsync({
    content: { title: 'Legarec', body: 'Les notifications sont activées sur ce téléphone.' },
    trigger: { channelId: CHANNEL },
  }).catch(() => undefined);
  return true;
}
export async function turnOff(userId: string): Promise<void> {
  await api(z.undefined(), '/account/push', { method: 'DELETE' });
  await choose(userId, false);
  await clear();
}
/** « Plus tard »: not proposed again. The switch stays in « Mon compte ». */
export const decline = (userId: string) => choose(userId, false);

/** A new session, or a new address given by Firebase: the server is told, silently. */
export async function renew(userId: string): Promise<void> {
  try {
    if ((await stateFor(userId)) === 'ON') await register(await address());
  } catch {
    // Tried again when the session next opens.
  }
}
/** What the phone still shows, once it has been read here or nobody is signed in any more. */
export const clear = () => Notices.dismissAllNotificationsAsync().catch(() => undefined);

/** `opened`: a notification was touched, now or to start the application. `received`: one came while it was in front. */
export function listen({ opened, received, moved }: { opened: () => void; received: () => void; moved: () => void }): () => void {
  const touched = () => {
    Notices.clearLastNotificationResponse();
    opened();
  };
  if (Notices.getLastNotificationResponse()) touched();
  const all = [
    Notices.addNotificationResponseReceivedListener(touched),
    Notices.addNotificationReceivedListener(({ request }) => {
      if (fromServer(request)) received();
    }),
    Notices.addPushTokenListener(moved),
  ];
  return () => all.forEach((one) => one.remove());
}
