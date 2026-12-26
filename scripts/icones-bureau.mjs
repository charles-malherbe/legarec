// Draws the icons of the desktop application (apps/desktop/src-tauri/icons) from the emblem of the logo, as
// `scripts/icones-android.mjs` does: on a navy rounded square, the same on Windows and macOS (26/12/2026). Up to 40 px, the
// arrows of the emblem alone, as large as they go: its shield and its outline turn to mist there. Each size is drawn for
// itself, none is shrunk from another. Then the notification area and the counts of the taskbar.
// Usage: node scripts/icones-bureau.mjs (Chromium of Playwright)
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ICONS = new URL('../apps/desktop/src-tauri/icons/', import.meta.url);
const source = readFileSync(new URL('../packages/ui/src/marque/embleme.ts', import.meta.url), 'utf8');
const path = (name) => new RegExp(`export const ${name} =\\s*'([^']+)'`, 'u').exec(source)[1];
// The box of the emblem's ink, outline included, as in Logo.tsx.
const [X, Y, W, H] = [86, 83, 434, 500];
/** The ink of its arrows alone. */
const ARROWS_BOX = [169.5, 181.4, 267.1, 316.8];
const NAVY = '#002B74';
/** The largest picture that shows the arrows alone. */
const SMALL = 40;
/** The sizes Windows asks for, from 100 % to 400 % (16 and 24 px of the taskbar, 32 and 48 px of the folders). */
const WINDOWS = [16, 20, 24, 28, 30, 32, 36, 40, 48, 56, 60, 64, 72, 80, 96, 128, 256];
/** `scale`: the height of the drawing in the picture; `margin`: around the square, as the icons of macOS have; `radius`: of its corners. */
const icon = (side, { small, scale, margin = 0, radius = 0.2 }) => {
  const [x, y, w, h] = small ? ARROWS_BOX : [X, Y, W, H];
  const k = (side * scale) / h;
  const inner = side * (1 - 2 * margin);
  const arrows = `<path d="${path('ARROWS')}" fill-rule="evenodd" fill="#FCBE03"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}">
  <rect x="${side * margin}" y="${side * margin}" width="${inner}" height="${inner}" rx="${side * radius}" fill="${NAVY}"/>
  <g transform="translate(${(side - w * k) / 2} ${(side - h * k) / 2}) scale(${k}) translate(${-x} ${-y})">${
    small
      ? arrows
      : `
    <path d="${path('OUTLINE')}" transform="translate(-15 -15)" fill="#FFFFFF"/>
    <path d="${path('SHIELD')}" fill-rule="evenodd" fill="${NAVY}"/>
    ${arrows}`
  }</g>
</svg>`;
};
/** The grid of macOS: a square of 824 px in 1024, corners of 185 px. */
const MAC = { margin: 100 / 1024, radius: 185 / 1024 };
const windows = (side) => icon(side, side <= SMALL ? { small: true, scale: 0.76 } : { scale: 0.8 });
/** The reminders of the day on the icon of the taskbar: 16 px on a usual screen, so one digit at most. */
const count = (text) => `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32">
  <circle cx="16" cy="16" r="16" fill="#FCBE03"/>
  <text x="16" y="${text.length > 1 ? 22 : 24}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="${text.length > 1 ? 18 : 23}" fill="#001B4D">${text}</text>
</svg>`;

const drawings = [
  ['source', 1024, icon(1024, { scale: 0.64, ...MAC })],
  // The menu bar of macOS shows it at 18 points: a small picture, whatever its pixels.
  ['barre', 64, icon(64, { small: true, scale: 0.74 })],
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((number) => [`pastille-${number}`, 32, count(String(number))]),
  ['pastille-plus', 32, count('9+')],
];
const browser = await chromium.launch();
const draw = async (side, svg) => {
  const page = await browser.newPage({ viewport: { width: side, height: side } });
  await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
  const png = await page.screenshot({ omitBackground: true });
  await page.close();
  return png;
};
mkdirSync(ICONS, { recursive: true });
for (const [name, side, svg] of drawings) writeFileSync(new URL(`${name}.png`, ICONS), await draw(side, svg));

/** The .ico: a header, one entry of 16 bytes per size, then the pictures (256 is written 0). */
const pictures = [];
for (const side of WINDOWS) pictures.push([side, await draw(side, windows(side))]);
/** The same two smallest sizes of a Mac, at the double density of its screens: 16 and 32 points. */
const SMALL_MAC = {
  ic11: await draw(32, icon(32, { small: true, scale: 0.62, ...MAC })),
  ic12: await draw(64, icon(64, { small: true, scale: 0.62, ...MAC })),
};
const plain = await draw(32, windows(32));
await browser.close();
const head = Buffer.alloc(6 + 16 * pictures.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(pictures.length, 4);
let offset = head.length;
pictures.forEach(([side, png], index) => {
  const at = 6 + 16 * index;
  head.writeUInt8(side % 256, at);
  head.writeUInt8(side % 256, at + 1);
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(png.length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += png.length;
});
writeFileSync(new URL('icon.ico', ICONS), Buffer.concat([head, ...pictures.map(([, png]) => png)]));

// macOS and the installers: Tauri writes the .icns and the plain pictures from the square.
const made = mkdtempSync(join(tmpdir(), 'icones-bureau-'));
execFileSync(fileURLToPath(new URL('../apps/desktop/node_modules/.bin/tauri', import.meta.url)), [
  'icon',
  fileURLToPath(new URL('source.png', ICONS)),
  '-o',
  made,
]);
for (const name of ['128x128.png', '128x128@2x.png']) copyFileSync(join(made, name), new URL(name, ICONS));
writeFileSync(new URL('32x32.png', ICONS), plain);
/** The .icns: « icns », the length of the file, then each picture under its name of 4 letters and its own length. */
const shrunk = readFileSync(join(made, 'icon.icns'));
const parts = [];
for (let at = 8; at < shrunk.length; at += shrunk.readUInt32BE(at + 4)) {
  const name = shrunk.toString('latin1', at, at + 4);
  const drawn = SMALL_MAC[name];
  if (!drawn) {
    parts.push(shrunk.subarray(at, at + shrunk.readUInt32BE(at + 4)));
    continue;
  }
  const own = Buffer.alloc(8);
  own.write(name, 0, 'latin1');
  own.writeUInt32BE(8 + drawn.length, 4);
  parts.push(own, drawn);
}
const body = Buffer.concat(parts);
const start = Buffer.alloc(8);
start.write('icns', 0, 'latin1');
start.writeUInt32BE(8 + body.length, 4);
writeFileSync(new URL('icon.icns', ICONS), Buffer.concat([start, body]));
rmSync(made, { recursive: true });
