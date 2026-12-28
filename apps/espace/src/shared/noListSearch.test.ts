import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const FEATURES = join(import.meta.dirname, '../features');
/** The page that shows the components themselves, the search of `Toolbar` included. */
const SHOWCASE = 'library';

it('gives no list of the espace a search field of its own: the one of the top bar is the only one (28/12/2026)', () => {
  const files = readdirSync(FEATURES, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx') && !file.startsWith(SHOWCASE),
  );
  expect(files.length).toBeGreaterThan(100);
  // `Toolbar` draws its search field unless `noSearch` is said: a bar that takes the words typed is a search of the page.
  expect(files.filter((file) => /\bonQuery\b/u.test(readFileSync(join(FEATURES, file), 'utf8')))).toEqual([]);
  const bars = files.flatMap((file) =>
    [...readFileSync(join(FEATURES, file), 'utf8').matchAll(/<Toolbar\b[^>]*>/gu)]
      .filter(([bar]) => !/\bnoSearch\b|\{\.\.\.toolbar\}/u.test(bar))
      .map(() => file),
  );
  expect(bars).toEqual([]);
});
