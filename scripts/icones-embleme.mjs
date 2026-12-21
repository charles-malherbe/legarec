// Draws the icons of the portals from the emblem of the logo (request of the user, 19/12/2026: « Mettre à jour le favicon »,
// answer « Emblème du logo »): the paths of `packages/ui/src/marque/embleme.ts`, in the colours of the negative logo (white
// outline, navy shield, gold arrows), on the night blue of the icons. Writes favicon.ico (16, 32, 48), apple-touch-icon.png,
// icon-192.png, icon-512.png and icon-maskable-512.png into `packages/ui/src/marque/`.
// Usage: node scripts/icones-embleme.mjs (Chromium of Playwright, already installed for the tests).
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const MARQUE = new URL('../packages/ui/src/marque/', import.meta.url);
const source = readFileSync(new URL('embleme.ts', MARQUE), 'utf8');
const path = (name) => new RegExp(`export const ${name} =\\s*'([^']+)'`, 'u').exec(source)[1];
const [SHIELD, ARROWS, OUTLINE] = ['SHIELD', 'ARROWS', 'OUTLINE'].map(path);
// The colours of the brand (packages/tokens/src/styles.css) and the night blue of the icons (vite-icons.ts).
const NIGHT = '#001B4D';
const MARINE = '#002B74';
const OR = '#FCBE03';
const BLANC = '#FFFFFF';
// The box of the emblem's ink, outline included, as in Logo.tsx.
const [X, Y, W, H] = [86, 83, 434, 500];

/**
 * One square icon: the emblem `scale` of the side high, centred; corners rounded by `radius` of the side (0: full square,
 * for a phone that rounds it itself). `opaque`: no transparency at all (Apple's icon).
 */
const svg = (side, { scale, radius }) => {
  const height = side * scale;
  const width = (height * W) / H;
  const left = (side - width) / 2;
  const top = (side - height) / 2;
  const k = height / H;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 ${side} ${side}">
  <rect width="${side}" height="${side}" rx="${side * radius}" fill="${NIGHT}"/>
  <g transform="translate(${left} ${top}) scale(${k}) translate(${-X} ${-Y})">
    <path d="${OUTLINE}" transform="translate(-15 -15)" fill="${BLANC}"/>
    <path d="${SHIELD}" fill-rule="evenodd" fill="${MARINE}"/>
    <path d="${ARROWS}" fill-rule="evenodd" fill="${OR}"/>
  </g>
</svg>`;
};

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
const draw = async (side, options) => {
  await page.setViewportSize({ width: side, height: side });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(side, options)}</body></html>`);
  return page.locator('svg').screenshot({ omitBackground: !options.opaque, type: 'png' });
};

// Small sizes: the emblem fills the square, which keeps a slight rounding.
const favicon = { scale: 0.86, radius: 0.18 };
const sizes = [16, 32, 48];
const images = [];
for (const side of sizes) images.push(await draw(side, favicon));
// favicon.ico: a directory of PNG images, as the one it replaces.
const header = Buffer.alloc(6 + 16 * images.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
let offset = header.length;
images.forEach((image, index) => {
  const entry = 6 + 16 * index;
  header.writeUInt8(sizes[index], entry);
  header.writeUInt8(sizes[index], entry + 1);
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(image.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += image.length;
});
writeFileSync(new URL('favicon.ico', MARQUE), Buffer.concat([header, ...images]));
// The home screen of a phone: Apple rounds it itself and wants no transparency; the others keep the rounding.
writeFileSync(new URL('apple-touch-icon.png', MARQUE), await draw(180, { scale: 0.7, radius: 0, opaque: true }));
writeFileSync(new URL('icon-192.png', MARQUE), await draw(192, { scale: 0.74, radius: 0.18 }));
writeFileSync(new URL('icon-512.png', MARQUE), await draw(512, { scale: 0.74, radius: 0.18 }));
// Adaptive icon: full square, the emblem inside the safe circle (80 % of the side).
writeFileSync(new URL('icon-maskable-512.png', MARQUE), await draw(512, { scale: 0.58, radius: 0, opaque: true }));
await browser.close();
