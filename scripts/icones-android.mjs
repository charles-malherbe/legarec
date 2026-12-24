// Draws the icon and the start screen of the phone application (apps/mobile/assets) from the emblem of the logo: the paths of
// `packages/ui/src/marque/embleme.ts`, in the colours of `scripts/icones-embleme.mjs`.
// Usage: node scripts/icones-android.mjs (Chromium of Playwright, already installed for the tests).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const ASSETS = new URL('../apps/mobile/assets/', import.meta.url);
const source = readFileSync(new URL('../packages/ui/src/marque/embleme.ts', import.meta.url), 'utf8');
const path = (name) => new RegExp(`export const ${name} =\\s*'([^']+)'`, 'u').exec(source)[1];
// The box of the emblem's ink, outline included, as in Logo.tsx.
const [X, Y, W, H] = [86, 83, 434, 500];
const SIDE = 1024;
/** `scale`: how high the emblem stands in the square. Android shows two thirds of the foreground at least, whatever its mask. */
const svg = (scale, background) => {
  const k = (SIDE * scale) / H;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}">
  ${background ? `<rect width="${SIDE}" height="${SIDE}" fill="${background}"/>` : ''}
  <g transform="translate(${(SIDE - W * k) / 2} ${(SIDE - H * k) / 2}) scale(${k}) translate(${-X} ${-Y})">
    <path d="${path('OUTLINE')}" transform="translate(-15 -15)" fill="#FFFFFF"/>
    <path d="${path('SHIELD')}" fill-rule="evenodd" fill="#002B74"/>
    <path d="${path('ARROWS')}" fill-rule="evenodd" fill="#FCBE03"/>
  </g>
</svg>`;
};
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIDE, height: SIDE } });
mkdirSync(ASSETS, { recursive: true });
for (const [name, scale, background] of [
  ['icon', 0.7, '#001B4D'],
  ['foreground', 0.44, null],
]) {
  await page.setContent(`<body style="margin:0;background:transparent">${svg(scale, background)}</body>`);
  writeFileSync(new URL(`${name}.png`, ASSETS), await page.locator('svg').screenshot({ omitBackground: !background }));
}
await browser.close();
