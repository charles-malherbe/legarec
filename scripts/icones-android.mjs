// Draws the icons of the Android application: the arrows of the emblem alone, without the shield, in gold on the night blue
// (requests of the user, 26/12/2026: « Améliorer icone pour mobile », then « Sans bouclier, juste flèches »). They are drawn
// here with true circles and straight edges, a little bolder: the paths of the logo, traced from a picture, show their bumps
// once enlarged. The logo itself does not change. Writes into `apps/mobile/assets/`:
// - icon.png: the whole square, for the old launchers and the iPhone;
// - foreground.png: the adaptive icon, of which a launcher shows the middle two thirds, cut as it likes;
// - monochrome.png: the shape alone, which Android 13 and later tint for the themed icons;
// - splash.png: the opening screen, whose night blue comes from app.config.ts.
// Usage: node scripts/icones-android.mjs (Chromium of Playwright, already installed for the tests).
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const ASSETS = new URL('../apps/mobile/assets/', import.meta.url);
// Around the centre of the ring, whose radii are 128 and 190. Each line is one part; they overlap where they join.
const ARROWS = [
  'M-118,149A190,190 0 1 1 118,-149L79,-101A128,128 0 1 0 -79,101Z', // the ring, from the lower arrowhead to the upper one
  'M108,-190L154,-192L178,-62L46,-54L43,-94L74,-104L114,-146Z', // the upper arrowhead
  'M-160,146L-122,143L-88,102L-84,68L-38,66L-33,196L-157,196Z', // the lower arrowhead
  'M-22,-4L190,-4C190,108 112,204 5,258L5,194C58,166 102,114 121,54L6,54Z', // the bar and the tail of the G
];
// Every corner is rounded by the same stroke, of the colour of the fill.
const ROUND = 10;
// The colours of the brand (packages/tokens/src/styles.css) and the night blue of the icons (app.config.ts).
const NIGHT = '#001B4D';
const OR = '#FCBE03';
const BLANC = '#FFFFFF';
const SIDE = 1024;
// The part of an adaptive icon that a launcher shows: 72 of its 108 units.
const SHOWN = 72 / 108;
// The height of the arrows in what is shown: all their points stay inside the safe circle (66 of the 72 units).
const HEIGHT = 0.68;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: SIDE, height: SIDE }, deviceScaleFactor: 1 });
// The middle of the drawing is that of the smallest circle around it, not of its box: a launcher cuts a circle.
await page.setContent(`<body><svg><path id="arrows" d="${ARROWS.join('')}"/></svg></body>`);
const { cx, cy, r, h } = await page.evaluate((round) => {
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
  return { cx, cy, r: Math.hypot(far.x - cx, far.y - cy) + round / 2, h: box.height + round };
}, ROUND);
if ((r / h) * HEIGHT > 33 / 72) throw new Error('The arrows leave the safe circle of Android');

const write = async (name, { scale, fill, ground }) => {
  const k = (SIDE * scale) / h;
  await page.setContent(`<html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}">
  ${ground ? `<rect width="${SIDE}" height="${SIDE}" fill="${ground}"/>` : ''}
  <g fill="${fill}" stroke="${fill}" stroke-width="${ROUND}" stroke-linejoin="round" transform="translate(${SIDE / 2} ${SIDE / 2}) scale(${k}) translate(${-cx} ${-cy})">
    ${ARROWS.map((d) => `<path d="${d}"/>`).join('')}
  </g>
</svg></body></html>`);
  writeFileSync(new URL(name, ASSETS), await page.locator('svg').screenshot({ omitBackground: !ground, type: 'png' }));
};
await write('icon.png', { scale: 0.64, fill: OR, ground: NIGHT });
await write('foreground.png', { scale: HEIGHT * SHOWN, fill: OR });
await write('monochrome.png', { scale: HEIGHT * SHOWN, fill: BLANC });
await write('splash.png', { scale: HEIGHT * SHOWN, fill: OR });
await browser.close();
