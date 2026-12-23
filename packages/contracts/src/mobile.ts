/** The oldest version of the phone application that the API still answers: raised when an older one could no longer read it. */
export const MOBILE_MINIMUM = '1.0.0';
/** What the application says of itself (`User-Agent`): « LegarecApp/1.0.0 (Android 36) ». */
export const MOBILE_AGENT = /^LegarecApp\/(\d{1,4})\.(\d{1,4})\.(\d{1,4}) \((Android|iPhone)\b/u;

/** True for a phone application older than `minimum`; never for a browser, nor for one that says nothing readable. */
export function isOutdatedApp(agent: string, minimum = MOBILE_MINIMUM): boolean {
  const said = MOBILE_AGENT.exec(agent);
  if (!said) return false;
  const least = minimum.split('.').map(Number);
  const own = said.slice(1, 4).map(Number);
  const at = own.findIndex((part, index) => part !== least[index]);
  return at !== -1 && own[at]! < least[at]!;
}
