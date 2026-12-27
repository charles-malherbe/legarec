import { expect, test as base } from '@playwright/test';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The files of media.legarec.fr, at the same paths: the copy that Caddy serves in production. */
const MEDIA = new URL('../infra/media/', import.meta.url);
const FIRM_HOST = /^(.+\.)?legarec\.fr$/u;

/**
 * The `test` of every spec: no page reaches the real servers of the firm. A slow or restarting production failed the
 * checks of a pull request (26/12/2026). media.legarec.fr is answered from the repository, 404 for a file it does not have;
 * any other host of legarec.fr is refused and fails the test, which names the address.
 */
export const test = base.extend({
  context: async ({ context }, provide) => {
    const refused: string[] = [];
    await context.route(
      (url) => FIRM_HOST.test(url.hostname),
      async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname !== 'media.legarec.fr') {
          refused.push(url.origin + url.pathname);
          return route.abort();
        }
        const path = fileURLToPath(new URL(`.${url.pathname}`, MEDIA));
        if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return route.fulfill({ status: 404 });
        // The typeface is asked by a frame without an origin: allowed to every site, as Caddy does.
        return route.fulfill({ path, headers: { 'Access-Control-Allow-Origin': '*' } });
      },
    );
    await provide(context);
    expect(refused, 'requests to a real server of the firm').toEqual([]);
  },
});
export { expect };
