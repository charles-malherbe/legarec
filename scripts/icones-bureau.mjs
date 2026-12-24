// Draws the icons of the desktop application (apps/desktop/src-tauri/icons) from the emblem of the logo, as
// `scripts/icones-android.mjs` does. Windows: the emblem alone, drawn once per size its taskbar, menus and folders ask for,
// so that none is shrunk from another. macOS: the emblem on the navy rounded square of its icons. Then the notification
// area and the counts of the taskbar.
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
/** The sizes Windows asks for, from 100 % to 400 % (16 and 24 px of the taskbar, 32 and 48 px of the folders). */
const WINDOWS = [16, 20, 24, 28, 30, 32, 36, 40, 48, 56, 60, 64, 72, 80, 96, 128, 256];
/** `margin`: around the square, as the icons of macOS have; `radius`: of its corners. */
const emblem = (side, scale, square) => {
  const k = (side * scale) / H;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}">
  ${square ? `<rect x="${side * square.margin}" y="${side * square.margin}" width="${side * (1 - 2 * square.margin)}" height="${side * (1 - 2 * square.margin)}" rx="${side * square.radius}" fill="#001B4D"/>` : ''}
  <g transform="translate(${(side - W * k) / 2} ${(side - H * k) / 2}) scale(${k}) translate(${-X} ${-Y})">
    <path d="${path('OUTLINE')}" transform="translate(-15 -15)" fill="#FFFFFF"/>
    <path d="${path('SHIELD')}" fill-rule="evenodd" fill="#002B74"/>
    <path d="${path('ARROWS')}" fill-rule="evenodd" fill="#FCBE03"/>
  </g>
</svg>`;
};
/** The reminders of the day on the icon of the taskbar: 16 px on a usual screen, so one digit at most. */
const count = (text) => `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32">
  <circle cx="16" cy="16" r="16" fill="#FCBE03"/>
  <text x="16" y="${text.length > 1 ? 22 : 24}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="${text.length > 1 ? 18 : 23}" fill="#001B4D">${text}</text>
</svg>`;

const drawings = [
  // The grid of macOS: a square of 824 px in 1024, corners of 185 px.
  ['source', 1024, emblem(1024, 0.64, { margin: 100 / 1024, radius: 185 / 1024 })],
  ['barre', 64, emblem(64, 0.94)],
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
for (const side of WINDOWS) pictures.push([side, await draw(side, emblem(side, side > 48 ? 0.96 : 1))]);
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
for (const name of ['icon.icns', '32x32.png', '128x128.png', '128x128@2x.png']) copyFileSync(join(made, name), new URL(name, ICONS));
rmSync(made, { recursive: true });
