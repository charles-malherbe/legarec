import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const MARQUE = new URL('../../ui/src/marque/', import.meta.url);
const NAVY = '#002B74';
export const ICONS = ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'] as const;
const TYPES: Record<string, string> = { ico: 'image/x-icon', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' };
/** Browsers keep a favicon long: the links of the monogram (06/12/2026) say so, so that the shield of before goes. */
const VERSION = '?v=2';

export const manifest = (name: string, short: string) =>
  JSON.stringify({
    name,
    short_name: short,
    lang: 'fr',
    start_url: '/',
    display: 'standalone',
    // The icons are navy squares: the splash screen of a phone is navy too.
    background_color: NAVY,
    theme_color: NAVY,
    icons: [
      { src: `/icon-192.png${VERSION}`, sizes: '192x192', type: 'image/png' },
      { src: `/icon-512.png${VERSION}`, sizes: '512x512', type: 'image/png' },
      { src: `/icon-maskable-512.png${VERSION}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  });

/**
 * The monogram L of the firm at the root of each portal (06/12/2026, kit given by the firm): /favicon.ico (asked by
 * browsers, bookmarks and feed readers without reading the page), /favicon.svg, the icons of a phone's home screen and
 * /site.webmanifest. The apps do not copy public/ (simulations only), so the files are emitted here under fixed names.
 */
export function siteIcons(name: string, short = 'Legarec'): Plugin {
  const files = (): Record<string, string | Uint8Array> => ({
    ...Object.fromEntries(ICONS.map((file) => [file, readFileSync(new URL(file, MARQUE))])),
    'site.webmanifest': manifest(name, short),
  });
  return {
    name: 'legarec-site-icons',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? '').split('?')[0] ?? '';
        const file = files()[path.slice(1)];
        if (file === undefined) return next();
        response.setHeader('content-type', TYPES[path.split('.').pop() ?? ''] ?? 'application/octet-stream');
        response.end(file);
      });
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(files())) this.emitFile({ type: 'asset', fileName, source });
    },
    // The links of the kit: the SVG for recent browsers, the ICO for the others.
    transformIndexHtml: () => [
      { tag: 'link', attrs: { rel: 'icon', href: `/favicon.ico${VERSION}`, sizes: '32x32' }, injectTo: 'head-prepend' },
      { tag: 'link', attrs: { rel: 'icon', href: `/favicon.svg${VERSION}`, type: 'image/svg+xml' }, injectTo: 'head' },
      { tag: 'link', attrs: { rel: 'apple-touch-icon', href: `/apple-touch-icon.png${VERSION}` }, injectTo: 'head' },
      { tag: 'link', attrs: { rel: 'manifest', href: `/site.webmanifest${VERSION}` }, injectTo: 'head' },
      { tag: 'meta', attrs: { name: 'theme-color', content: NAVY }, injectTo: 'head' },
    ],
  };
}
