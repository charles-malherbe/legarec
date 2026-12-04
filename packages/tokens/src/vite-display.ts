import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const FILE = 'display-early.js';
const source = () => readFileSync(new URL(`./${FILE}`, import.meta.url), 'utf8');

/**
 * Serves display-early.js next to the page and loads it first in <head>, so that the display kept on the device is
 * applied before the page draws. A file of the same origin, as the CSP refuses inline scripts; the apps do not copy
 * public/ (simulations only), so it is emitted here.
 */
export function earlyDisplay(): Plugin {
  return {
    name: 'legarec-early-display',
    configureServer(server) {
      server.middlewares.use(`/${FILE}`, (_request, response) => {
        response.setHeader('content-type', 'text/javascript; charset=utf-8');
        response.end(source());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: FILE, source: source() });
    },
    transformIndexHtml: () => [{ tag: 'script', attrs: { src: `/${FILE}` }, injectTo: 'head-prepend' }],
  };
}
