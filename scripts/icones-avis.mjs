// Draws the icon of each subject of a notification (apps/desktop/src-tauri/icons/avis): the picture it has in the bell, in
// white on a disc of its colour. Windows shows it beside the text, macOS on the right.
// Usage: node scripts/icones-avis.mjs (Chromium of Playwright)
import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const OUT = new URL('../apps/desktop/src-tauri/icons/avis/', import.meta.url);
const ICONS = new URL('../packages/ui/node_modules/@tabler/icons-react/dist/esm/icons/', import.meta.url);
const SIDE = 96;
/** The names of `Kind::name` (core/src/notices.rs), and the colours of `NOTICE_KINDS` (apps/desktop/src/notices/kinds.ts). */
const KINDS = {
  paiement: ['CurrencyEuro', '#047857'],
  message: ['Message', '#6D28D9'],
  echeance: ['Clock', '#BE123C'],
  creancier: ['Building', '#002B74'],
  email: ['Mail', '#0369A1'],
  boite: ['Mail', '#33455C'],
  appel: ['Phone', '#115E59'],
  legarec: ['Bell', '#002B74'],
};
const browser = await chromium.launch();
mkdirSync(OUT, { recursive: true });
for (const [name, [icon, colour]] of Object.entries(KINDS)) {
  const { __iconNode: nodes } = await import(pathToFileURL(new URL(`Icon${icon}.mjs`, ICONS).pathname).href);
  const lines = nodes
    .map(
      ([tag, given]) =>
        `<${tag} ${Object.entries(given)
          .filter(([at]) => at !== 'key')
          .map(([at, value]) => `${at}="${value}"`)
          .join(' ')}/>`,
    )
    .join('');
  const page = await browser.newPage({ viewport: { width: SIDE, height: SIDE } });
  await page.setContent(`<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}" viewBox="0 0 48 48">
  <circle cx="24" cy="24" r="24" fill="${colour}"/>
  <g transform="translate(12 12)" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${lines}</g></svg></body>`);
  writeFileSync(new URL(`${name}.png`, OUT), await page.screenshot({ omitBackground: true }));
  await page.close();
}
await browser.close();
