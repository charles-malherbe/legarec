import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CONTACT_CLAIM_AGES,
  CONTACT_COMPANY_MAX,
  CONTACT_DEBTOR_KINDS,
  CONTACT_MESSAGE_MAX,
  CONTACT_REASONS,
  EMAIL_MAX,
  NAME_MAX,
  NUMBER_MAX,
} from '../packages/contracts/src/index';

/** apps/site: the page is plain HTML, without a build: what it repeats of the contracts is compared here. */
const page = readFileSync(fileURLToPath(new URL('../apps/site/index.html', import.meta.url)), 'utf8');
const optionsOf = (id: string) => {
  const list = new RegExp(`<select id="${id}"[^>]*>(.*?)</select>`, 'u').exec(page)?.[1] ?? '';
  return Object.fromEntries([...list.matchAll(/<option value="([A-Z0-9_]+)">([^<]+)<\/option>/gu)].map(([, code, label]) => [code, label]));
};

describe('the page of www.legarec.fr', () => {
  it.each([
    ['anciennete', CONTACT_CLAIM_AGES],
    ['debiteur', CONTACT_DEBTOR_KINDS],
    ['motif', CONTACT_REASONS],
  ])('offers the choices of the contract: %s', (id, labels) => {
    expect(optionsOf(id)).toEqual(labels);
  });
  it.each([
    ['nom', NAME_MAX],
    ['societe', CONTACT_COMPANY_MAX],
    ['email', EMAIL_MAX],
    ['phone', NUMBER_MAX],
    ['ref', NAME_MAX],
    ['msg', CONTACT_MESSAGE_MAX],
  ])('stops the typing at the ceiling of the contract: %s', (id, max) => {
    expect(page).toMatch(new RegExp(`id="${id}"[^>]*maxlength="${max}"`, 'u'));
  });
  it('holds no key', () => {
    expect(page).not.toMatch(/\bre_[A-Za-z0-9]{8,}|Bearer |api[_-]?key/iu);
  });

  it('announces no payment by card, and asks nothing of a third party (26/12/2026)', () => {
    expect(page).not.toMatch(/carte bancaire|googleapis|gstatic/iu);
    expect(page).not.toMatch(/Modèle à adapter/u);
  });

  it('holds every file it names: images, fonts, and what the search engines read', () => {
    const named = [...page.matchAll(/(?:src|href)="([\w/.-]+\.(?:png|woff2?))"|url\(([\w/.-]+)\)/gu)].map((match) => match[1] ?? match[2]!);
    expect(named).toContain('polices/roboto-latin-wght-normal.woff2');
    for (const file of [...named, 'partage.png', 'robots.txt', 'sitemap.xml'])
      expect(existsSync(new URL(`../apps/site/${file}`, import.meta.url)), file).toBe(true);
  });

  it('runs with the scripts Caddy allows, by their fingerprints: after a change, copy these in infra/caddy/Caddyfile', () => {
    const fingerprints = [...page.matchAll(/<script>(.*?)<\/script>/gsu)].map(
      ([, script]) => `'sha256-${createHash('sha256').update(script!).digest('base64')}'`,
    );
    const caddy = readFileSync(fileURLToPath(new URL('../infra/caddy/Caddyfile', import.meta.url)), 'utf8');
    expect(/script-src ('sha256-[^;]+);/u.exec(caddy)?.[1]).toBe(fingerprints.join(' '));
    // The only script with an attribute is the description read by the search engines: data, never run.
    expect(page).not.toMatch(/\son\w+="|<script (?!type="application\/ld\+json">)[^>]*>/u);
  });

  /** The values of the firm written in the page, used until the API answers, or when no script runs. */
  const fallback = Object.fromEntries(
    [.../(\w+):'([^']*)'/gu[Symbol.matchAll](/const SITE=\{(.*?)\};/su.exec(page)?.[1] ?? '')].map(([, key, value]) => [key, value]),
  );

  it('says the same without its scripts: every value of the firm is also written where it shows', () => {
    const shown = [...page.matchAll(/<(\w+)[^>]* data-c="(\w+)"[^>]*>((?:<span class="todo">[^<]*<\/span>|[^<])*)<\/\1>/gu)];
    expect(new Set(shown.map(([, , key]) => key))).toEqual(new Set(Object.keys(fallback)));
    for (const [, , key, text] of shown) expect(text, key).toBe(fallback[key!] || '<span class="todo">À compléter</span>');
  });

  it('describes the firm to the search engines with the same telephone, e-mail and address', () => {
    const described = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/su.exec(page)?.[1] ?? 'null') as {
      telephone: string;
      email: string;
      address: Record<string, string>;
    };
    expect(described.telephone).toBe(fallback.tel!.replace(/\s/gu, '').replace(/^0/u, '+33'));
    expect(described.email).toBe(fallback.mail);
    expect(`${described.address.streetAddress}, ${described.address.postalCode} ${described.address.addressLocality}`).toBe(fallback.adresse);
  });
  // 28/12/2026 (request of the user): the page follows the device, and digits that are no link are not drawn as one.
  it('follows the theme of the device, and draws no link on the RCS number or any other run of digits', () => {
    expect(page).toContain(':root{color-scheme:light dark;');
    expect(page).not.toMatch(/<html[^>]*data-theme/u);
    expect(page).toContain('<meta name="format-detection" content="telephone=no">');
    expect(page).toContain('tcxspan{color:inherit!important;text-decoration:none!important;cursor:inherit!important;pointer-events:none!important}');
    // The telephone of the firm stays a real link.
    expect(page).toContain('<a data-tel href="tel:+33187880298"');
  });
});

/** Taken over from the former legarec.fr at the same address (02/01/2027): these are named by /articles/, the others by the home. */
const articles = [
  'le-role-de-lintelligence-artificielle-dans-lanalyse-predictive-des-flux-de-tresorerie',
  'optimisez-la-gestion-de-vos-creances-avec-notre-plateforme-outsourcee-de-recouvrement',
  'optimiser-la-gestion-du-poste-client-un-facteur-cle-de-la-rentabilite-de-votre-entreprise',
  'le-recouvrement-garanti-une-solution-strategique-pour-optimiser-la-gestion-de-votre-poste-client',
  'digitalisation-du-recouvrement',
];
const guides = [
  'facture-impayee',
  'mise-en-demeure',
  'penalites-de-retard',
  'courrier-de-recouvrement',
  'recouvrement-garanti',
  'recouvrement-de-creances',
  'lettre-davocat',
  'plateforme-outsourcee-de-recouvrement',
  'prestations-de-recouvrement',
  'a-propos',
  'articles',
  ...articles,
];

/** The guides (29/12/2026, search engines): plain pages in their own folder, without a script. */
describe('the guides of www.legarec.fr', () => {
  const read = (path: string) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');
  const sitemap = read('apps/site/sitemap.xml');
  const text = (html: string, tag: RegExp) => tag.exec(html)?.[1] ?? '';

  it('lists every page in the sitemap, once, and nothing else', () => {
    expect([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/gu)].map((match) => match[1])).toEqual(
      ['', ...guides.map((guide) => `${guide}/`)].map((path) => `https://www.legarec.fr/${path}`),
    );
  });
  it('gives each page a title, a description and a first heading of its own, short enough for a result', () => {
    const pages = [page, ...guides.map((guide) => read(`apps/site/${guide}/index.html`))];
    const titles = pages.map((html) => text(html, /<title>([^<]+)<\/title>/u));
    const descriptions = pages.map((html) => text(html, /<meta name="description" content="([^"]+)"/u));
    expect(new Set(titles).size).toBe(pages.length);
    expect(new Set(descriptions).size).toBe(pages.length);
    for (const title of titles) expect(title.length, title).toBeLessThanOrEqual(65);
    for (const description of descriptions) {
      expect(description.length, description).toBeGreaterThan(110);
      expect(description.length, description).toBeLessThanOrEqual(160);
    }
  });
  it.each(guides)('%s: its own address, no script, the telephone of the firm, links that exist, served by Caddy and by the home', (guide) => {
    const html = read(`apps/site/${guide}/index.html`);
    expect(html).toContain(`<link rel="canonical" href="https://www.legarec.fr/${guide}/">`);
    expect(html.match(/<h1[ >]/gu)).toHaveLength(1);
    expect(html).not.toMatch(/\son\w+="|<script (?!type="application\/ld\+json">)[^>]*>|<script>|carte bancaire|noindex/u);
    for (const [, data] of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gsu)) expect(() => JSON.parse(data!) as unknown).not.toThrow();
    for (const [, phone] of html.matchAll(/href="tel:([^"]+)"/gu)) expect(phone).toBe('+33187880298');
    for (const [, path] of html.matchAll(/(?:href|src|srcset)="\/([^"]*)"/gu)) {
      const [file, anchor] = path!.split('#');
      expect(existsSync(new URL(`../apps/site/${!file || file.endsWith('/') ? `${file}index.html` : file}`, import.meta.url)), path).toBe(true);
      if (anchor) expect(page, path).toContain(` id="${anchor}"`);
    }
    expect(read('infra/docker/caddy.Dockerfile')).toContain(`COPY apps/site/${guide} /srv/site/${guide}`);
    expect(articles.includes(guide) ? read('apps/site/articles/index.html') : page).toContain(`href="/${guide}/"`);
  });
  // 02/01/2027 (request of the user): large buttons on the home, a bar above every other page.
  it('puts forward the two spaces on every page', () => {
    for (const path of ['index.html', '404.html', ...guides.map((guide) => `${guide}/index.html`)]) {
      const top = read(`apps/site/${path}`).split(path === 'index.html' ? '</section>' : '</header>')[0];
      expect(top, path).toMatch(/href="https:\/\/partenaires\.legarec\.fr">.*Espace créancier.*href="https:\/\/paiement\.legarec\.fr">.*Espace paiement/su);
    }
  });
  it('keeps the page of a wrong address out of the search engines', () => {
    expect(read('apps/site/404.html')).toContain('<meta name="robots" content="noindex">');
  });
});

/** The guides (29/12/2026, search engines): plain pages in their own folder, without a script. */
describe('the guides of www.legarec.fr', () => {
  const read = (path: string) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');
  const text = (html: string, tag: RegExp) => tag.exec(html)?.[1] ?? '';

  it('lists every page in the sitemap, once, and nothing else', () => {
    expect([...read('apps/site/sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/gu)].map((match) => match[1])).toEqual(
      ['', ...guides.map((guide) => `${guide}/`)].map((path) => `https://www.legarec.fr/${path}`),
    );
  });
  it('gives each page a title and a description of its own, short enough for a result', () => {
    const pages = [page, ...guides.map((guide) => read(`apps/site/${guide}/index.html`))];
    const titles = pages.map((html) => text(html, /<title>([^<]+)<\/title>/u));
    const descriptions = pages.map((html) => text(html, /<meta name="description" content="([^"]+)"/u).replaceAll('&#x27;', "'"));
    expect(new Set(titles).size).toBe(pages.length);
    expect(new Set(descriptions).size).toBe(pages.length);
    for (const title of titles) expect(title.length, title).toBeLessThanOrEqual(65);
    for (const description of descriptions) {
      expect(description.length, description).toBeGreaterThan(110);
      expect(description.length, description).toBeLessThanOrEqual(160);
    }
  });
  it.each(guides)('%s: its own address, no script, the telephone of the firm, links that exist, copied in the image, named on the home', (guide) => {
    const html = read(`apps/site/${guide}/index.html`);
    expect(html).toContain(`<link rel="canonical" href="https://www.legarec.fr/${guide}/">`);
    expect(html.match(/<h1[ >]/gu)).toHaveLength(1);
    expect(html).not.toMatch(/\son\w+="|<script(?! type="application\/ld\+json">)|carte bancaire|noindex/u);
    for (const [, data] of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gsu)) expect(() => JSON.parse(data!) as unknown).not.toThrow();
    for (const [, phone] of html.matchAll(/href="tel:([^"]+)"/gu)) expect(phone).toBe('+33187880298');
    for (const [, path] of html.matchAll(/(?:href|src|srcset)="\/([^"]*)"/gu)) {
      const [file, anchor] = path!.split('#');
      expect(existsSync(new URL(`../apps/site/${!file || file.endsWith('/') ? `${file}index.html` : file}`, import.meta.url)), path).toBe(true);
      if (anchor) expect(page, path).toContain(` id="${anchor}"`);
    }
    expect(read('infra/docker/caddy.Dockerfile')).toContain(`COPY apps/site/${guide} /srv/site/${guide}`);
    expect(articles.includes(guide) ? read('apps/site/articles/index.html') : page).toContain(`href="/${guide}/"`);
  });
  it('keeps the page of a wrong address out of the search engines', () => {
    expect(read('apps/site/404.html')).toContain('<meta name="robots" content="noindex">');
  });
});

/** The commercial promises of the former site, and the limits the firm puts to them (02/01/2027). */
describe('the services of www.legarec.fr', () => {
  const every = guides.map((guide) => [guide, readFileSync(fileURLToPath(new URL(`../apps/site/${guide}/index.html`, import.meta.url)), 'utf8')] as const);

  it('never promises the guarantee without its ceiling', () => {
    for (const [name, html] of [...every, ['index', page] as const])
      if (/70&nbsp;%/u.test(html)) expect(html, name).toMatch(/à concurrence de (?:nos|ses) honoraires/u);
  });
  it('leaves out the former name, the unproven claims and the payment online', () => {
    for (const [name, html] of every) expect(html, name).not.toMatch(/Voilier|seul organisme|90&nbsp;%|paiement en ligne|04 42 20/u);
  });
});

/** Request of the user, 02/01/2027: « favicon même que pour espace.legarec.fr ». */
describe('the icons of www.legarec.fr', () => {
  const bytes = (path: string) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)));
  it.each([
    ['favicon.ico', 'favicon.ico'],
    ['icone.png', 'icon-192.png'],
    ['icone-apple.png', 'apple-touch-icon.png'],
  ])('are those of the portals: %s', (site, portal) => {
    expect(bytes(`apps/site/${site}`).equals(bytes(`packages/ui/src/marque/${portal}`))).toBe(true);
  });
  it('are named by every page, and served', () => {
    for (const path of ['index.html', '404.html', ...guides.map((guide) => `${guide}/index.html`)])
      expect(bytes(`apps/site/${path}`).toString(), path).toContain('<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">');
    expect(bytes('infra/docker/caddy.Dockerfile').toString()).toContain('apps/site/favicon.ico');
  });
});

/** Request of the user, 02/01/2027: « Améliorer référencement naturel SEO ». */
describe('what the search engines read on www.legarec.fr', () => {
  const pages = new Map(
    ['', ...guides.map((guide) => `${guide}/`)].map((path) => [
      `/${path}`,
      readFileSync(fileURLToPath(new URL(`../apps/site/${path}index.html`, import.meta.url)), 'utf8'),
    ]),
  );
  it('gives each page its own title and its own description', () => {
    for (const pattern of [/<title>(.*?)<\/title>/u, /<meta name="description" content="(.*?)">/u])
      expect(new Set([...pages.values()].map((html) => pattern.exec(html)?.[1])).size).toBe(pages.size);
  });
  it.each([...pages.keys()].filter((path) => path !== '/'))('links to %s from the text of two other pages', (path) => {
    const from = [...pages].filter(([other, html]) => {
      const text = html.slice(html.indexOf('</header>'), html.lastIndexOf('<footer'));
      return other !== path && text.includes(`href="${path}"`);
    });
    expect(from.length).toBeGreaterThanOrEqual(2);
  });
  // The first page describes the firm itself: its other data only point to it.
  it('has data that can be read, with the firm named in full', () => {
    for (const [path, html] of pages)
      for (const [, json] of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gu)) {
        const data = JSON.parse(json!) as { publisher?: { name?: string }; provider?: { name?: string } };
        for (const firm of [data.publisher, data.provider]) if (firm && path !== '/') expect(firm.name, path).toBe('Legarec');
      }
  });
});

/** Request of the user, 02/01/2027: « Améliorer taille des polices et responsive ». */
describe('the sizes of www.legarec.fr', () => {
  const styles = [...page.matchAll(/<style>(.*?)<\/style>/gsu)]
    .map(([, css]) => css!)
    .concat(readFileSync(fileURLToPath(new URL('../apps/site/guides.css', import.meta.url)), 'utf8'));
  it('follow the size of text chosen in the browser', () => {
    for (const css of styles) expect(css).not.toMatch(/font(?:-size)?:[^;}]*\dpx|@media\((?:min|max)-width:\d+px/u);
  });
  it('never go under 13 px', () => {
    for (const css of styles)
      for (const [rule, size] of css.matchAll(/font(?:-size)?:(?:\d{3} )?(\d*\.?\d+)rem/gu)) expect(Number(size) * 16, rule).toBeGreaterThanOrEqual(13);
  });
});

/** Request of the user, 02/01/2027: from the site to a portal without a break, with the same signs. */
describe('the way from www.legarec.fr to the portals', () => {
  const tokens = readFileSync(fileURLToPath(new URL('../packages/tokens/src/tokens.css', import.meta.url)), 'utf8').toLowerCase();
  it('keeps the two buttons simple: a name and a few words, without the address', () => {
    expect(page).toContain('<b>Espace créancier</b><small>Suivre mes dossiers</small></span></a>');
    expect(page).toContain('<b>Espace paiement</b><small>Régler mon dossier</small></span></a>');
  });
  it('has the colours of the portals', () => {
    for (const [mine, theirs] of [
      ['--tint', '--surface-2'],
      ['--line', '--border'],
      ['--fld', '--border-strong'],
      ['--mut', '--text-3'],
    ]) {
      const colour = new RegExp(`${mine}:light-dark\\((#[0-9a-f]{6}),`, 'u').exec(page)?.[1];
      expect(tokens, mine).toContain(`${theirs}:${colour};`);
    }
  });
});

/** Request of the user, 02/01/2027: « Mettre en avant la garantie d'encaissement ». Each mention carries its ceiling. */
describe('the guarantee on the first page of www.legarec.fr', () => {
  it('is named in the first screen, then before the services, with a way to its conditions', () => {
    const guarantee = page.indexOf('id="encaissement"');
    expect(page).toContain('<a class="gge" href="#encaissement">');
    expect(guarantee).toBeGreaterThan(0);
    expect(guarantee).toBeLessThan(page.indexOf('id="services"'));
    expect(page.slice(guarantee, page.indexOf('id="services"'))).toContain('href="/recouvrement-garanti/"');
  });
  it('never shows the figure without its ceiling', () => {
    const visible = page.slice(page.indexOf('<main'), page.indexOf('<footer'));
    for (const { index } of visible.matchAll(/70&nbsp;%/gu)) expect(visible.slice(index, index + 110)).toContain('à concurrence de nos honoraires');
  });
});

/** Request of the user, 02/01/2027: the own application of the firm and its assistant, as docs/ia.md describes them. */
describe('the application on the first page of www.legarec.fr', () => {
  it('says that a person always decides', () => {
    const section = page.slice(page.indexOf('id="application"'), page.indexOf('id="services"'));
    expect(page).toContain('<a class="gge ia" href="#application">');
    expect(section).toContain("L'assistance ne prend aucune décision et n'envoie aucun message.");
    expect(section).toContain('aria-label="Exemple fictif');
  });
});

/** Request of the user, 02/01/2027: « Vérifier pas de lien ou bouton en double sur le site ». The menu and the footer are apart. */
describe('the links of www.legarec.fr', () => {
  const linksOf = (html: string) =>
    [...html.slice(html.indexOf('<main'), html.lastIndexOf('<footer')).matchAll(/<a [^>]*?href="([^"]+)"/gu)].map(([, href]) => href!);
  it.each(guides)('lead to each place once in the text of a page: %s', (guide) => {
    const html = readFileSync(fileURLToPath(new URL(`../apps/site/${guide}/index.html`, import.meta.url)), 'utf8');
    const links = linksOf(html);
    expect(links.filter((href, index) => links.indexOf(href) !== index)).toEqual([]);
    expect(html.split('href="/#contact"').length - 1).toBeLessThanOrEqual(1);
    expect(html.split('href="tel:').length - 1).toBe(1);
  });
  it('do not say the same sentence twice on the first page', () => {
    const body = page.slice(page.indexOf('<main'), page.lastIndexOf('<footer'));
    expect(body.split('ecouvrement amiable à Paris').length - 1).toBe(1);
    expect(body.split('le débiteur ne paie pas').length - 1).toBe(1);
  });
  it('do not repeat a button on the first page', () => {
    const body = page.slice(page.indexOf('<main'), page.lastIndexOf('<footer'));
    expect(body.split('>Confier un dossier</a>').length - 1).toBe(1);
    for (const href of ['https://partenaires.legarec.fr', '/recouvrement-garanti/', '/articles/'])
      expect(
        linksOf(page).filter((link) => link === href),
        href,
      ).toHaveLength(1);
  });
});
