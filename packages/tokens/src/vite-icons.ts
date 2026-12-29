import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const MARQUE = new URL('../../ui/src/marque/', import.meta.url);
const NAVY = '#002B74';
/** The night blue of the emblem's background (kit of 07/12/2026): the splash screen of a phone takes it. */
const NIGHT = '#001B4D';
/** The sizes the favicon holds, as its links say them. */
export const FAVICON_SIZES = [16, 32, 48] as const;
export const ICONS = ['favicon.ico', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'] as const;
const TYPES: Record<string, string> = { ico: 'image/x-icon', png: 'image/png', webmanifest: 'application/manifest+json' };
/**
 * Browsers keep a favicon long: the links say so (07/12/2026 the emblem, 13/12/2026 the adaptive icon, then the monogram L
 * the user gave, 19/12/2026 the emblem of the logo), so that the one of before goes.
 */
const VERSION = '?v=6';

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
  return {
    ...atTheRoot('legarec-site-icons', () => ({ ...iconFiles(ICONS), 'site.webmanifest': manifest(name, short) })),
    // The links of the kit. No SVG: browsers would prefer it. The ICO is the emblem of the logo on night blue (19/12/2026,
    // `scripts/icones-embleme.mjs`), drawn for 16, 32 and 48 px (`FAVICON_SIZES`).
    transformIndexHtml: () => [
      {
        tag: 'link',
        attrs: { rel: 'icon', href: `/favicon.ico${VERSION}`, sizes: FAVICON_SIZES.map((size) => `${size}x${size}`).join(' ') },
        injectTo: 'head-prepend',
      },
      { tag: 'link', attrs: { rel: 'apple-touch-icon', href: `/apple-touch-icon.png${VERSION}` }, injectTo: 'head' },
      { tag: 'link', attrs: { rel: 'manifest', href: `/site.webmanifest${VERSION}` }, injectTo: 'head' },
      { tag: 'meta', attrs: { name: 'theme-color', content: NAVY }, injectTo: 'head' },
    ],
  };
}

/** The adaptive icon alone, for the desktop application: the media kit shows it from the root, as each portal serves it. */
export const mediaKitIcon = (): Plugin => atTheRoot('legarec-media-kit-icon', () => iconFiles(['icon-maskable-512.png']));

const iconFiles = (names: readonly (typeof ICONS)[number][]) => Object.fromEntries(names.map((file) => [file, readFileSync(new URL(file, MARQUE))]));

/** Files under fixed names at the root: served in development, emitted in the build. */
function atTheRoot(name: string, files: () => Record<string, string | Uint8Array>): Plugin {
  return {
    name,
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
  };
}
