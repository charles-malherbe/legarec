// Draws the icons of the Android application: « L. », as in its blue bar and on its widgets (request of the user, 26/12/2026).
// An icon is a picture, where no font can be relied on: the L and its dot are drawn with the proportions of Roboto Bold, the
// font of most phones. Writes into `apps/mobile/assets/`:
// - icon.png: the whole square, for the old launchers and the iPhone;
// - foreground.png: the adaptive icon, of which a launcher shows the middle two thirds, cut as it likes;
// - monochrome.png: the shape alone, which Android 13 and later tint for the themed icons, light or dark;
// - splash.png: the opening screen, white on the night blue of app.config.ts, as in the bar.
// Usage: node scripts/icones-android.mjs (Chromium of Playwright, already installed for the tests).
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const ASSETS = new URL('../apps/mobile/assets/', import.meta.url);
// The colours of the brand (packages/tokens/src/styles.css).
const MARINE = '#002B74';
const OR = '#FCBE03';
const BLANC = '#FFFFFF';
const SIDE = 1024;
// The part of an adaptive icon that a launcher shows: 72 of its 108 units.
const SHOWN = 72 / 108;
// The height of the L in what is shown.
const HEIGHT = 0.5;

// In the units of the font, 2048 for one em, from the top left corner of the L.
const L = { stem: 300, foot: 234, width: 923, height: 1456 };
const DOT = { x: 1245, r: 163 };
const WIDTH = DOT.x + DOT.r;
// The farthest corners stay inside the safe circle (66 of the 72 units).
if ((Math.hypot(WIDTH, L.height) / 2 / L.height) * HEIGHT > 33 / 72) throw new Error('« L. » leaves the safe circle of Android');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIDE, height: SIDE }, deviceScaleFactor: 1 });
const write = async (name, { scale, letter, dot, ground }) => {
  const k = (SIDE * scale) / L.height;
  await page.setContent(`<html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}">
  ${ground ? `<rect width="${SIDE}" height="${SIDE}" fill="${ground}"/>` : ''}
  <g transform="translate(${SIDE / 2} ${SIDE / 2}) scale(${k}) translate(${-WIDTH / 2} ${-L.height / 2})">
    <path d="M0,0H${L.stem}V${L.height - L.foot}H${L.width}V${L.height}H0Z" fill="${letter}"/>
    <circle cx="${DOT.x}" cy="${L.height - DOT.r}" r="${DOT.r}" fill="${dot}"/>
  </g>
</svg></body></html>`);
  writeFileSync(new URL(name, ASSETS), await page.locator('svg').screenshot({ omitBackground: !ground, type: 'png' }));
};
await write('icon.png', { scale: 0.5, letter: MARINE, dot: OR, ground: BLANC });
await write('foreground.png', { scale: HEIGHT * SHOWN, letter: MARINE, dot: OR });
await write('monochrome.png', { scale: HEIGHT * SHOWN, letter: BLANC, dot: BLANC });
await write('splash.png', { scale: HEIGHT * SHOWN, letter: BLANC, dot: OR });
await browser.close();
