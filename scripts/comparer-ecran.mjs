#!/usr/bin/env node
// Compare un écran de l'application avec sa capture de référence (maquette/captures).
// Usage : node scripts/comparer-ecran.mjs <Ecran> [--url <adresse complète>] [--largeurs 1440,1024,390] [--seuil 3] [--reference captures|decidee]
// Sortie : .comparaisons/<Ecran>/<largeur>-{maquette,app,diff,cote-a-cote}.png + rapport.json
// --reference decidee : au lieu de la capture, la maquette rendue sur place (maquette/apercu.html) avec les choix généraux
// faits depuis (DECISIONS.md) : Roboto partout, titres équilibrés et paragraphes sans mot seul en dernière ligne
// (27/11/2026), aucun texte sous 12 px (28/11/2026), aucune capitale forcée ni lettres espacées (05/12/2026). Restent les
// écarts propres à l'écran.
// Code de sortie 1 si un écart dépasse le seuil (en % de pixels différents).
// Dépendance : playwright (navigateur Chromium installé : `pnpm exec playwright install chromium`).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, dirname, extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const ecran = args.find((a) => !a.startsWith('--'));
const opt = (n, d) => {
  const i = args.indexOf('--' + n);
  return i >= 0 ? args[i + 1] : d;
};
if (!ecran) {
  console.error('Usage : node scripts/comparer-ecran.mjs <Ecran> [--url …] [--largeurs 1440,1024,390] [--seuil 3] [--reference captures|decidee]');
  process.exit(2);
}

const conf = JSON.parse(readFileSync(join(root, 'scripts/ecrans.json'), 'utf8'));
const largeurs = opt('largeurs', '1440,1024,390').split(',').map(Number);
const seuil = Number(opt('seuil', '3'));
const reference = opt('reference', 'captures');
if (!['captures', 'decidee'].includes(reference)) {
  console.error('--reference : captures ou decidee');
  process.exit(2);
}
let url = opt('url', null);
if (!url) {
  const e = conf[ecran];
  if (!e) {
    console.error(`Écran inconnu dans scripts/ecrans.json : ${ecran}`);
    process.exit(2);
  }
  url = conf._bases[e.app] + e.route;
}

// Retrouve la capture de référence, quelle que soit la section.
const capDir = join(root, 'maquette/captures');
const sections = readdirSync(capDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);
const refPath = (w) => sections.map((s) => join(capDir, s, `${ecran}-${w}.png`)).find(existsSync);

const outDir = join(root, '.comparaisons', ecran);
mkdirSync(outDir, { recursive: true });

// The decided reference: the mockup and the local fonts served from this machine only, nothing else of the repository.
const SERVED = [join(root, 'maquette') + sep, join(root, 'packages/tokens/fonts') + sep];
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};
const server =
  reference === 'decidee'
    ? createServer((req, res) => {
        const file = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://local').pathname)));
        if (req.method !== 'GET' || !SERVED.some((dir) => file.startsWith(dir)) || !existsSync(file)) {
          res.writeHead(404);
          res.end();
          return;
        }
        res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
        res.end(readFileSync(file));
      })
    : null;
if (server) await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
// Roboto for the text, the titles and the brand (27/11/2026), as packages/tokens declares it; 12 px at least (28/11/2026).
const ROBOTO = (file, range) =>
  `@font-face { font-family: Roboto; font-style: normal; font-weight: 100 900; src: url('/packages/tokens/fonts/${file}') format('woff2'); unicode-range: ${range}; }`;
const DECIDED = [
  ROBOTO(
    'roboto-latin-ext-wght-normal.woff2',
    'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
  ),
  ROBOTO(
    'roboto-latin-wght-normal.woff2',
    'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
  ),
  ':root { --font-title: Roboto, system-ui, sans-serif !important; --font-text: Roboto, system-ui, sans-serif !important; --font-brand: Roboto, system-ui, sans-serif !important; --fs-2xs: 12px !important; }',
  'body { font-optical-sizing: none; font-feature-settings: normal !important; }',
  // Titles in lines of even length, paragraphs without a word alone on their last line (27/11/2026).
  'h1, h2, h3, h4 { text-wrap: balance; } p, li, dd, figcaption { text-wrap: pretty; }',
].join('\n');
async function decidedMockup(page, w) {
  await page.setViewportSize({ width: w, height: 900 });
  // Without figures of its own, the page header of the mockup shows four examples (« Indicateur · 42 · Détail »): they
  // are no data of the screen (Notifications, Documents, Rédiger un courrier), and no screen shows them.
  await page.route('**/maquette/PageHeader.dc.html', async (route) => {
    const text = (await (await route.fetch()).text()).replace('this.props.stats ?? demoStats', 'this.props.stats ?? []');
    await route.fulfill({ body: text, contentType: 'text/html' });
  });
  // The captures show each screen loaded: many screens and the page header start with `loading: true`, which the tool
  // of the mockup ended after a moment.
  const loaded = [`${ecran}.dc.html`, 'PageHeader.dc.html'].map((file) => `${file}:loading=false`).join(';');
  await page.goto(`http://127.0.0.1:${server.address().port}/maquette/apercu.html?f=${ecran}.dc.html&state=${encodeURIComponent(loaded)}`, {
    waitUntil: 'networkidle',
  });
  // Run in the page: its window is document.defaultView.
  await page.waitForFunction(() => document.defaultView.__done === true);
  const errors = await page.evaluate(() => document.defaultView.__errors ?? []);
  if (errors.length > 0) console.warn(`  ${w}px : rendu de la maquette incomplet (${errors.join(' · ')})`);
  await page.addStyleTag({ content: DECIDED });
  // Neither forced capitals nor spaced letters (05/12/2026): words written as typed, as on the screens.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) {
      if (document.defaultView.getComputedStyle(el).textTransform !== 'uppercase') continue;
      el.style.textTransform = 'none';
      el.style.letterSpacing = 'normal';
    }
  });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  return page.screenshot({ fullPage: true });
}

const browser = await chromium.launch({ args: ['--font-render-hinting=none'] });
const rapport = { ecran, url, reference, seuil, date: new Date().toISOString(), largeurs: [] };
let echec = false;
try {
  const ctx = await browser.newContext({ deviceScaleFactor: 1 });
  const cmp = await ctx.newPage();
  for (const w of largeurs) {
    const ref = refPath(w);
    if (!ref) {
      console.warn(`  ${w}px : pas de capture de référence, ignoré`);
      continue;
    }
    const page = await ctx.newPage();
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.waitForTimeout(800); // laisse finir les états de chargement simulés
    const appBuf = await page.screenshot({ fullPage: true });
    await page.close();
    let refBuf = readFileSync(ref);
    if (reference === 'decidee') {
      const mockup = await ctx.newPage();
      refBuf = await decidedMockup(mockup, w);
      await mockup.close();
    }
    const res = await cmp.evaluate(
      async ({ a, b, title }) => {
        const load = (src) =>
          new Promise((ok, ko) => {
            const i = new Image();
            i.onload = () => ok(i);
            i.onerror = ko;
            i.src = src;
          });
        const [ma, ap] = await Promise.all([load(a), load(b)]);
        const W = Math.max(ma.width, ap.width),
          H = Math.max(ma.height, ap.height);
        const draw = (img) => {
          const c = document.createElement('canvas');
          c.width = W;
          c.height = H;
          const x = c.getContext('2d');
          x.fillStyle = '#fff';
          x.fillRect(0, 0, W, H);
          x.drawImage(img, 0, 0);
          return x.getImageData(0, 0, W, H);
        };
        const A = draw(ma),
          B = draw(ap);
        const dc = document.createElement('canvas');
        dc.width = W;
        dc.height = H;
        const dx = dc.getContext('2d');
        const D = dx.createImageData(W, H);
        let diff = 0;
        for (let i = 0; i < A.data.length; i += 4) {
          const d = Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]);
          if (d > 48) {
            diff++;
            D.data[i] = 230;
            D.data[i + 1] = 30;
            D.data[i + 2] = 60;
            D.data[i + 3] = 255;
          } else {
            const g = 255 - (255 - (A.data[i] + A.data[i + 1] + A.data[i + 2]) / 3) * 0.25;
            D.data[i] = D.data[i + 1] = D.data[i + 2] = g;
            D.data[i + 3] = 255;
          }
        }
        dx.putImageData(D, 0, 0);
        // Côte à côte : maquette | application | différences, avec un titre.
        const gap = 16,
          head = 28,
          sc = document.createElement('canvas');
        sc.width = W * 3 + gap * 2;
        sc.height = H + head;
        const sx = sc.getContext('2d');
        sx.fillStyle = '#eef1f5';
        sx.fillRect(0, 0, sc.width, sc.height);
        sx.fillStyle = '#002B74';
        sx.font = '600 16px sans-serif';
        [title, 'Application', 'Différences'].forEach((t, k) => sx.fillText(t, k * (W + gap) + 4, 19));
        sx.drawImage(ma, 0, head);
        sx.drawImage(ap, W + gap, head);
        sx.drawImage(dc, (W + gap) * 2, head);
        return { pct: (diff / (W * H)) * 100, W, H, hRef: ma.height, hApp: ap.height, diffUrl: dc.toDataURL('image/png'), sideUrl: sc.toDataURL('image/png') };
      },
      {
        a: 'data:image/png;base64,' + refBuf.toString('base64'),
        b: 'data:image/png;base64,' + appBuf.toString('base64'),
        title: reference === 'decidee' ? 'Maquette, choix décidés' : 'Maquette',
      },
    );
    const save = (name, dataUrl) => writeFileSync(join(outDir, `${w}-${name}.png`), Buffer.from(dataUrl.split(',')[1], 'base64'));
    writeFileSync(join(outDir, `${w}-maquette.png`), refBuf);
    writeFileSync(join(outDir, `${w}-app.png`), appBuf);
    save('diff', res.diffUrl);
    save('cote-a-cote', res.sideUrl);
    const ok = res.pct <= seuil;
    if (!ok) echec = true;
    rapport.largeurs.push({ largeur: w, ecart_pct: Number(res.pct.toFixed(2)), hauteur_maquette: res.hRef, hauteur_app: res.hApp, ok });
    console.log(
      `  ${String(w).padStart(4)} px : ${res.pct.toFixed(2)} % de pixels différents · hauteur ${res.hApp}px (maquette ${res.hRef}px) ${ok ? '✓' : '✗'}`,
    );
  }
} finally {
  await browser.close();
  server?.close();
}
writeFileSync(join(outDir, 'rapport.json'), JSON.stringify(rapport, null, 2));
console.log(`Résultats : .comparaisons/${ecran}/ (ouvrir les fichiers *-cote-a-cote.png)`);
process.exit(echec ? 1 : 0);
