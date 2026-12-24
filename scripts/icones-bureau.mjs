// Draws the icons of the desktop application (apps/desktop/src-tauri/icons) from the emblem of the logo, as
// `scripts/icones-android.mjs` does: the application, the notification area and the counts of the taskbar of Windows.
// Usage: node scripts/icones-bureau.mjs (Chromium of Playwright), then
//        pnpm --filter @legarec/desktop exec tauri icon src-tauri/icons/source.png
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const ICONS = new URL('../apps/desktop/src-tauri/icons/', import.meta.url);
const source = readFileSync(new URL('../packages/ui/src/marque/embleme.ts', import.meta.url), 'utf8');
const path = (name) => new RegExp(`export const ${name} =\\s*'([^']+)'`, 'u').exec(source)[1];
// The box of the emblem's ink, outline included, as in Logo.tsx.
const [X, Y, W, H] = [86, 83, 434, 500];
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
  ['source', 1024, emblem(1024, 0.56, { margin: 0.09, radius: 0.18 })],
  ['barre', 64, emblem(64, 0.94)],
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((number) => [`pastille-${number}`, 32, count(String(number))]),
  ['pastille-plus', 32, count('9+')],
];
const browser = await chromium.launch();
mkdirSync(ICONS, { recursive: true });
for (const [name, side, svg] of drawings) {
  const page = await browser.newPage({ viewport: { width: side, height: side } });
  await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`);
  writeFileSync(new URL(`${name}.png`, ICONS), await page.screenshot({ omitBackground: true }));
  await page.close();
}
await browser.close();
