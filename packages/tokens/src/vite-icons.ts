import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const MARQUE = new URL('../../ui/src/marque/', import.meta.url);
const NAVY = '#002B74';
/** The night blue of the emblem's background (kit of 07/12/2026): the splash screen of a phone takes it. */
const NIGHT = '#001B4D';
export const ICONS = ['favicon.ico', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'] as const;
const TYPES: Record<string, string> = { ico: 'image/x-icon', png: 'image/png', webmanifest: 'application/manifest+json' };
/** Browsers keep a favicon long: the links say so (07/12/2026 the emblem, 13/12/2026 the adaptive icon), so that the one of before goes. */
const VERSION = '?v=4';

export const manifest = (name: string, short: string) =>
  JSON.stringify({
    name,
    short_name: short,
    lang: 'fr',
    start_url: '/',
    display: 'standalone',
    // The icons are night blue squares: the splash screen of a phone is night blue too.
    background_color: NIGHT,
    theme_color: NAVY,
    icons: [
      { src: `/icon-192.png${VERSION}`, sizes: '192x192', type: 'image/png' },
      { src: `/icon-512.png${VERSION}`, sizes: '512x512', type: 'image/png' },
      { src: `/icon-maskable-512.png${VERSION}`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  });

/**
 * The emblem of the firm on a night blue background at the root of each portal (07/12/2026, kit given by the firm):
 * /favicon.ico (asked by browsers, bookmarks and feed readers without reading the page), the icons of a phone's home
 * screen and /site.webmanifest. The apps do not copy public/ (simulations only), so the files are emitted here under fixed names.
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
    // The links of the kit. No SVG: browsers would prefer it, and the emblem is blurred at 16 px; the ICO holds
    // images drawn for 16, 32, 48 and 96 px.
    transformIndexHtml: () => [
      { tag: 'link', attrs: { rel: 'icon', href: `/favicon.ico${VERSION}`, sizes: '16x16 32x32 48x48 96x96' }, injectTo: 'head-prepend' },
      { tag: 'link', attrs: { rel: 'apple-touch-icon', href: `/apple-touch-icon.png${VERSION}` }, injectTo: 'head' },
      { tag: 'link', attrs: { rel: 'manifest', href: `/site.webmanifest${VERSION}` }, injectTo: 'head' },
      { tag: 'meta', attrs: { name: 'theme-color', content: NAVY }, injectTo: 'head' },
    ],
  };
}
