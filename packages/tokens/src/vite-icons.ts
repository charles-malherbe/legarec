import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const MARQUE = new URL('../../ui/src/marque/', import.meta.url);
const NAVY = '#002B74';
const ICONS = ['favicon.ico', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'] as const;
const TYPES: Record<string, string> = { ico: 'image/x-icon', png: 'image/png', webmanifest: 'application/manifest+json' };

const manifest = (name: string, short: string) =>
  JSON.stringify({
    name,
    short_name: short,
    lang: 'fr',
    start_url: '/',
    display: 'standalone',
    background_color: '#FFFFFF',
    theme_color: NAVY,
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  });

/**
 * The shield of the media kit at the root of each portal: /favicon.ico (asked by browsers, bookmarks and feed readers
 * without reading the page), the icons of a phone's home screen and /site.webmanifest. The apps do not copy public/
 * (simulations only), so the files are emitted here under fixed names.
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
        const file = files()[(request.url ?? '').slice(1).split('?')[0] ?? ''];
        if (file === undefined) return next();
        response.setHeader('content-type', TYPES[(request.url ?? '').split('?')[0]!.split('.').pop()!] ?? 'application/octet-stream');
        response.end(file);
      });
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(files())) this.emitFile({ type: 'asset', fileName, source });
    },
    transformIndexHtml: () => [
      { tag: 'link', attrs: { rel: 'icon', href: '/favicon.ico', sizes: '48x48' }, injectTo: 'head-prepend' },
      { tag: 'link', attrs: { rel: 'manifest', href: '/site.webmanifest' }, injectTo: 'head' },
      { tag: 'meta', attrs: { name: 'theme-color', content: NAVY }, injectTo: 'head' },
    ],
  };
}
