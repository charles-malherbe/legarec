import { createContext, use, useEffect, useState, useSyncExternalStore } from 'react';
import { native, onNative, type About, type Call, type Preferences } from '../native/bridge';
import { linkNow, onLink } from '../native/transport';

export const AboutContext = createContext<About>({
  version: '',
  mac: false,
  preferences: {
    doNotDisturb: false,
    quietUntil: null,
    notices: { ways: { CALL: 'centre' }, sound: true, details: true, later: 10 },
    startup: false,
    lockAfter: 30,
    locksWithComputer: true,
    widget: false,
    widgetOnTop: true,
    widgetAmounts: false,
  },
  identifier: null,
  signedIn: false,
});

/** What this computer keeps, as the menus and the settings leave it. */
export function usePreferences(): Preferences {
  return useKept(use(AboutContext));
}
export function useKept({ preferences }: About): Preferences {
  const [now, setNow] = useState(preferences);
  useEffect(() => onNative<Preferences>('preferences', setNow), []);
  return now;
}

/** The ringing call, or the one answered here, as the native side knows it. */
export function useCall(): Call | null {
  const [call, setCall] = useState<Call | null>(null);
  useEffect(() => {
    // What is told meanwhile is newer than the answer to this question.
    let asking = true;
    void native.currentCall().then((found) => asking && setCall(found));
    const stop = onNative<Call | null>('call', (told) => {
      asking = false;
      setCall(told);
    });
    return () => {
      asking = false;
      stop();
    };
  }, []);
  return call;
}

export const useLink = () => useSyncExternalStore(onLink, linkNow);
