// Draws the icons of the Android application: the arrows of the emblem alone, without the shield, in gold on the night blue
// (requests of the user, 26/12/2026: « Améliorer icone pour mobile », then « Sans bouclier, juste flèches »). Their paths are
// those of `packages/ui/src/marque/embleme.ts`. Writes into `apps/mobile/assets/`:
// - icon.png: the whole square, for the old launchers and the iPhone;
// - foreground.png: the adaptive icon, of which a launcher shows the middle two thirds, cut as it likes;
// - monochrome.png: the shape alone, which Android 13 and later tint for the themed icons;
// - splash.png: the opening screen, whose night blue comes from app.config.ts.
// Usage: node scripts/icones-android.mjs (Chromium of Playwright, already installed for the tests).
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const ASSETS = new URL('../apps/mobile/assets/', import.meta.url);
const source = readFileSync(new URL('../packages/ui/src/marque/embleme.ts', import.meta.url), 'utf8');
const ARROWS = /export const ARROWS =\s*'([^']+)'/u.exec(source)[1];
// The colours of the brand (packages/tokens/src/styles.css) and the night blue of the icons (app.config.ts).
const NIGHT = '#001B4D';
const OR = '#FCBE03';
const BLANC = '#FFFFFF';
const SIDE = 1024;
// The part of an adaptive icon that a launcher shows: 72 of its 108 units.
const SHOWN = 72 / 108;
// The height of the arrows in what is shown: all their points stay inside the safe circle (66 of the 72 units).
const HEIGHT = 0.62;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIDE, height: SIDE }, deviceScaleFactor: 1 });
// The middle of the drawing is that of the smallest circle around it, not of its box: a launcher cuts a circle.
await page.setContent(`<body><svg><path id="arrows" d="${ARROWS}"/></svg></body>`);
const { cx, cy, r, h } = await page.evaluate(() => {
  const path = document.getElementById('arrows');
  const length = path.getTotalLength();
  const points = Array.from({ length: 1500 }, (_, i) => path.getPointAtLength((length * i) / 1500));
  const box = path.getBBox();
  let [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const farthest = () => points.reduce((best, p) => (Math.hypot(p.x - cx, p.y - cy) > Math.hypot(best.x - cx, best.y - cy) ? p : best));
  // Each step goes a little towards the farthest point: it settles on the centre of the smallest circle.
  for (let i = 1; i < 4000; i += 1) {
    const far = farthest();
    cx += (far.x - cx) / (i + 1);
    cy += (far.y - cy) / (i + 1);
  }
  const far = farthest();
  return { cx, cy, r: Math.hypot(far.x - cx, far.y - cy), h: box.height };
});
if ((r / h) * HEIGHT > 33 / 72) throw new Error('The arrows leave the safe circle of Android');

const write = async (name, { scale, fill, ground }) => {
  const k = (SIDE * scale) / h;
  await page.setContent(`<html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}">
  ${ground ? `<rect width="${SIDE}" height="${SIDE}" fill="${ground}"/>` : ''}
  <path d="${ARROWS}" fill="${fill}" fill-rule="evenodd" transform="translate(${SIDE / 2} ${SIDE / 2}) scale(${k}) translate(${-cx} ${-cy})"/>
</svg></body></html>`);
  writeFileSync(new URL(name, ASSETS), await page.locator('svg').screenshot({ omitBackground: !ground, type: 'png' }));
};
await write('icon.png', { scale: 0.6, fill: OR, ground: NIGHT });
await write('foreground.png', { scale: HEIGHT * SHOWN, fill: OR });
await write('monochrome.png', { scale: HEIGHT * SHOWN, fill: BLANC });
await write('splash.png', { scale: HEIGHT * SHOWN, fill: OR });
await browser.close();
