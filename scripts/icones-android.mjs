// Draws the icons of the Android application from the emblem of the logo (request of the user, 26/12/2026: « Améliorer icone
// pour mobile »): the coloured emblem (navy shield, gold arrows) on white, larger than before, so that it reads at the size
// of a launcher. Writes into `apps/mobile/assets/`:
// - icon.png: the whole square, for the old launchers and the iPhone;
// - foreground.png: the adaptive icon, of which a launcher shows the middle two thirds, cut as it likes;
// - monochrome.png: the shape alone, which Android 13 and later tint for the themed icons;
// - splash.png: the negative emblem, for the night blue of the opening screen.
// Usage: node scripts/icones-android.mjs (Chromium of Playwright, already installed for the tests).
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const ASSETS = new URL('../apps/mobile/assets/', import.meta.url);
const source = readFileSync(new URL('../packages/ui/src/marque/embleme.ts', import.meta.url), 'utf8');
const path = (name) => new RegExp(`export const ${name} =\\s*'([^']+)'`, 'u').exec(source)[1];
const [SHIELD, ARROWS, OUTLINE] = ['SHIELD', 'ARROWS', 'OUTLINE'].map(path);
// The colours of the brand (packages/tokens/src/styles.css).
const MARINE = '#002B74';
const OR = '#FCBE03';
const BLANC = '#FFFFFF';
const SIDE = 1024;
// The part of an adaptive icon that a launcher shows: 72 of its 108 units.
const SHOWN = 72 / 108;
// The height of the emblem in what is shown: its corners stay inside the safe circle (66 of the 72 units).
const HEIGHT = 0.74;

/** The box of a path's ink, the outline included for the negative emblem, as in Logo.tsx. */
const FULL = { x: 86, y: 83, w: 434, h: 500 };

const svg = ({ scale, box, ground, body }) => {
  const k = (SIDE * scale) / box.h;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}" viewBox="0 0 ${SIDE} ${SIDE}">
  ${ground ? `<rect width="${SIDE}" height="${SIDE}" fill="${ground}"/>` : ''}
  <g transform="translate(${(SIDE - box.w * k) / 2} ${(SIDE - box.h * k) / 2}) scale(${k}) translate(${-box.x} ${-box.y})">${body}</g>
</svg>`;
};
const shape = (d, fill, more = '') => `<path d="${d}" fill-rule="evenodd" fill="${fill}" ${more}/>`;

const COLOUR = shape(SHIELD, MARINE) + shape(ARROWS, OR);
const NEGATIVE = shape(OUTLINE, BLANC, 'transform="translate(-15 -15)"') + COLOUR;
// The arrows are holes: a themed icon has one colour only.
const HOLES = `<mask id="arrows" maskUnits="userSpaceOnUse" x="0" y="0" width="620" height="680">${shape(SHIELD, BLANC)}${shape(ARROWS, '#000000')}</mask><rect x="0" y="0" width="620" height="680" fill="${BLANC}" mask="url(#arrows)"/>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIDE, height: SIDE }, deviceScaleFactor: 1 });
await page.setContent(`<body style="margin:0"><svg><path id="shield" d="${SHIELD}"/></svg></body>`);
// Without its outline, the shield is measured, so that it sits exactly in the middle.
const box = await page.evaluate(() => {
  const { x, y, width, height } = document.getElementById('shield').getBBox();
  return { x, y, w: width, h: height };
});
const write = async (name, drawing) => {
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(drawing)}</body></html>`);
  writeFileSync(new URL(name, ASSETS), await page.locator('svg').screenshot({ omitBackground: !drawing.ground, type: 'png' }));
};
await write('icon.png', { scale: 0.7, box, ground: BLANC, body: COLOUR });
await write('foreground.png', { scale: HEIGHT * SHOWN, box, body: COLOUR });
await write('monochrome.png', { scale: HEIGHT * SHOWN, box, body: HOLES });
await write('splash.png', { scale: 0.5, box: FULL, body: NEGATIVE });
await browser.close();
