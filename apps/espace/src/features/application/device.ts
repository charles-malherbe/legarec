export type Device = 'android' | 'apple' | 'windows' | 'mac';

/** The device of the visitor, to put its application first: a guess from the browser, never needed to use the page. */
export function deviceOf({ userAgent, maxTouchPoints = 0 }: { userAgent: string; maxTouchPoints?: number }): Device | null {
  if (/android/iu.test(userAgent)) return 'android';
  // An iPad says it is a Mac; a Mac has no touch screen.
  if (/iphone|ipad|ipod/iu.test(userAgent) || (/macintosh/iu.test(userAgent) && maxTouchPoints > 1)) return 'apple';
  if (/windows/iu.test(userAgent)) return 'windows';
  return /macintosh/iu.test(userAgent) ? 'mac' : null;
}
