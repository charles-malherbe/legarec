/**
 * The page asked from outside (a link, a shortcut of the icon). When the application is locked or signed out, no page is
 * mounted to receive it: it waits here, a few minutes, for the session to open.
 */
const KEPT_MS = 5 * 60 * 1000;
let asked: { route: string; at: number } | null = null;
export function ask(route: string, now = Date.now()) {
  asked = route === '/' ? null : { route, at: now };
}
export function takeAsked(now = Date.now()): string | null {
  const last = asked;
  asked = null;
  return last && now - last.at < KEPT_MS ? last.route : null;
}
