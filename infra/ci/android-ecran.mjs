// What the trials on the emulator share: the screen is read from Android itself (uiautomator), and touched as a finger would.
import { execFileSync } from 'node:child_process';

export const adb = (...args) => execFileSync('adb', args, { maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
export const shell = (...args) => adb('shell', ...args).toString();
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const decode = (text) =>
  text
    .replace(/&#(\d+);/gu, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&amp;/gu, '&');

/** Everything written on the screen, or said by a screen reader, with its place. */
export function look() {
  let xml;
  try {
    xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty').toString();
  } catch {
    return [];
  }
  return [...xml.matchAll(/<node [^>]*>/gu)].flatMap(([node]) => {
    const of = (name) => decode(new RegExp(` ${name}="([^"]*)"`, 'u').exec(node)?.[1] ?? '');
    const text = [of('text'), of('content-desc')].filter(Boolean).join(' | ');
    const [x1, y1, x2, y2] = (of('bounds').match(/\d+/gu) ?? []).map(Number);
    return text ? [{ text, x: (x1 + x2) / 2, y: (y1 + y2) / 2, height: y2 - y1, pressed: of('clickable') === 'true' }] : [];
  });
}
export async function see(wanted, seconds = 25) {
  const end = Date.now() + seconds * 1000;
  let seen = [];
  while (Date.now() < end) {
    seen = look();
    const found = seen.find(({ text }) => text.includes(wanted));
    if (found) return found;
    await wait(700);
  }
  throw new Error(
    `« ${wanted} » is not on the screen. Seen: ${seen
      .map(({ text }) => text)
      .join(' / ')
      .slice(0, 1500)}`,
  );
}
export const tap = async (wanted) => {
  const { x, y } = await see(wanted);
  shell('input', 'tap', String(Math.round(x)), String(Math.round(y)));
  await wait(600);
};
