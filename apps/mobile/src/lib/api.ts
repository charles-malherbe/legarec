import type { CentsSeparator } from '@legarec/contracts';
import { demoFetch } from '#demo';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import type { z } from 'zod';
import { client } from './client';

/** The server is reached by nothing else: never PostgreSQL, never another host. */
const API = 'https://api.legarec.fr/staff';
/** The portal whose rights this application has: the API refuses any change that does not come from it. */
const ORIGIN = 'https://espace.legarec.fr';
/** The demonstration, whose server is simulated. */
export const DEMO = Boolean(demoFetch);
export const VERSION = Constants.expoConfig?.version ?? '0';
const AGENT = `LegarecApp/${VERSION} (${Platform.OS === 'ios' ? 'iPhone' : 'Android'} ${Platform.Version})`;

const separators = new Set<(separator: CentsSeparator) => void>();
export const onCentsSeparator = (listener: (separator: CentsSeparator) => void) => {
  separators.add(listener);
  return () => void separators.delete(listener);
};

/**
 * The session is a cookie that the phone keeps for the API alone, HttpOnly: no line of this application ever reads it, and
 * nothing of a case is written on the phone.
 */
export const { api, download, onSessionLost, onSessionLocked, onProofRequired } = client({
  send: (path, init) =>
    demoFetch
      ? demoFetch(path, init)
      : fetch(API + path, {
          ...init,
          body: init.body as BodyInit | undefined,
          credentials: 'include',
          headers: { ...init.headers, Origin: ORIGIN, 'User-Agent': AGENT },
        }),
  key: randomUUID,
  answered: (headers) => {
    const separator = headers.get('x-cents-separator');
    if (separator === 'point' || separator === 'comma') for (const tell of separators) tell(separator);
  },
});
export type Schema = z.ZodType;
