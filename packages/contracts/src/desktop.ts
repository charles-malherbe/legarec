/** The oldest version of the desktop application that the API still answers: raised when an older one could no longer read it. */
export const DESKTOP_MINIMUM = '1.0.0';
/** What the application says of itself (apps/desktop/src-tauri/src/net.rs): « LegarecDesktop/1.0.0 (Windows) ». */
export const DESKTOP_AGENT = /^LegarecDesktop\/(\d{1,4})\.(\d{1,4})\.(\d{1,4}) \((Windows|Mac OS X)\)/u;

/** True for a desktop application older than `minimum`; never for a browser nor the phone application (mobile.ts). */
export function isOutdatedDesktop(agent: string, minimum = DESKTOP_MINIMUM): boolean {
  const own = DESKTOP_AGENT.exec(agent)?.slice(1, 4).map(Number);
  if (!own) return false;
  const least = minimum.split('.').map(Number);
  const at = own.findIndex((part, index) => part !== least[index]);
  return at !== -1 && own[at]! < least[at]!;
}
