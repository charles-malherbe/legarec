import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures';

/**
 * Low vision plan, verification (docs/propositions/malvoyants.md, section 5; DECISIONS.md, 04/12/2026). For each
 * screen of scripts/ecrans.json: three conditions (standard, every reading setting on together, text at 150 %, the largest size since
 * 13/12/2026), two widths (1440 and
 * 320 px), four checks (axe WCAG 2.2 AA, and AAA for the contrast in enhanced contrast; no horizontal scroll; no amount
 * nor date cut; the text spacing of WCAG 1.4.12 cutting no amount nor date). Captures in forced colours and with
 * prefers-contrast: more are attached for review. Run with `pnpm malvoyants` (the dev servers of the three portals).
 */
const config = JSON.parse(readFileSync(new URL('../scripts/ecrans.json', import.meta.url), 'utf8')) as Record<string, { app: string; route: string }> & {
  _bases: Record<string, string>;
};
const DONE = JSON.parse(readFileSync(new URL('./done.json', import.meta.url), 'utf8')) as string[];
const EXTRA = JSON.parse(readFileSync(new URL('./extra.json', import.meta.url), 'utf8')) as Record<string, { app: string; route: string; account?: string }>;
const screens: Record<string, { app: string; route: string; account?: string }> = {
  ...Object.fromEntries(DONE.map((name) => [name, config[name]!])),
  ...EXTRA,
};

const STANDARD = {
  textSize: '100',
  contrast: 'standard',
  spacing: 'standard',
  font: 'roboto',
  underlineLinks: 'false',
  strongFocus: 'false',
  iconLabels: 'false',
  messages: 'normal',
  motion: 'device',
};
/** Every setting of Mon compte › Préférences that helps to read, on together: what the former « Mode malvoyant » applied. */
const CONDITIONS = {
  standard: STANDARD,
  lisible: {
    ...STANDARD,
    textSize: '130',
    contrast: 'enhanced',
    font: 'legible',
    underlineLinks: 'true',
    strongFocus: 'true',
    iconLabels: 'true',
    messages: 'persistent',
    motion: 'reduced',
  },
  'texte-150': { ...STANDARD, textSize: '150' },
} as const;

async function apply(page: Page, attributes: Record<string, string>) {
  await page.evaluate((values) => {
    const root = document.documentElement;
    root.dataset.theme = 'light';
    Object.assign(root.dataset, values);
  }, attributes);
  // Two frames: the container queries and the cards of the tables are laid out again.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

/** An amount (« 1 284 560 € », « 13 547.25 € ») or a date (« 05/12/2026 ») that its box cuts: lost information (audit, point 4). */
async function cutEssentials(page: Page) {
  return page.evaluate(() => {
    const ESSENTIAL = /\d[\d\s  ]*([.,]\d{1,2})?\s?€|\b\d{2}\/\d{2}\/\d{4}\b/u;
    const cut: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>('main *, header *')) {
      if (element.children.length > 0 || !ESSENTIAL.test(element.textContent ?? '')) continue;
      const style = getComputedStyle(element);
      if (style.visibility === 'hidden' || style.display === 'none' || element.closest('[aria-hidden="true"]')) continue;
      // The subject and excerpt of a message in a list: the message itself, opened, shows everything.
      if (element.closest('[data-excerpt]')) continue;
      // A text in a box narrower or lower than itself, which hides the rest.
      let box: HTMLElement | null = element;
      while (box && box !== document.body) {
        const own = getComputedStyle(box);
        const hides = own.overflowX !== 'visible' || own.overflowY !== 'visible' || own.textOverflow === 'ellipsis';
        const scrolls = own.overflowX === 'auto' || own.overflowX === 'scroll' || own.overflowY === 'auto' || own.overflowY === 'scroll';
        if (hides && !scrolls && (box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1)) {
          cut.push((element.textContent ?? '').trim().slice(0, 60));
          break;
        }
        box = box.parentElement;
      }
    }
    return [...new Set(cut)];
  });
}

/**
 * A title cut inside a word while the link of its card stays beside it (« Performan|ce des gestionnai|res », 390 px,
 * Mode malvoyant, 13/12/2026): the link goes under the title instead. A word longer than the whole card may still break.
 */
async function squeezedTitles(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const head of document.querySelectorAll<HTMLElement>('[data-action="link"]')) {
      const title = head.querySelector('h2, h3');
      const link = head.lastElementChild;
      const text = title?.firstChild;
      if (!title || !link || !text || text.nodeType !== Node.TEXT_NODE) continue;
      if (link.getBoundingClientRect().top >= title.getBoundingClientRect().bottom - 2) continue;
      const content = text.textContent ?? '';
      const range = document.createRange();
      // The line of each letter: a word whose letters sit on two lines is cut.
      const tops = Array.from({ length: content.length }, (_, index) => {
        range.setStart(text, index);
        range.setEnd(text, index + 1);
        const rect = range.getClientRects()[0];
        return rect ? Math.round(rect.top) : null;
      });
      for (const word of content.matchAll(/\S+/gu)) {
        const lines = new Set(tops.slice(word.index, word.index + word[0].length).filter((top) => top !== null));
        if (lines.size > 1) found.push(`${content.trim()} (${word[0]})`);
      }
    }
    return found;
  });
}

const WCAG_SPACING = `
  * { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
  p { margin-bottom: 2em !important; }
`;

for (const [name, screen] of Object.entries(screens)) {
  test.describe(`${name} · malvoyants`, () => {
    const url = (config._bases as Record<string, string>)[screen.app] + screen.route;
    test.beforeEach(async ({ page }) => {
      if (screen.account) await page.addInitScript((id) => sessionStorage.setItem('msw-demo-account', id), screen.account);
    });
    for (const width of [1440, 320]) {
      test(`holds at ${width}px in each condition`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(url, { waitUntil: 'networkidle' });
        await expect(page.locator('main').first()).toBeVisible();
        await expect(page.getByText('Chargement en cours…')).toHaveCount(0);
        for (const [condition, attributes] of Object.entries(CONDITIONS)) {
          await apply(page, attributes);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${condition}: horizontal scroll`).toBeLessThanOrEqual(0);
          // A chart is drawn again just after its card has changed width: asked until it has settled, what stays cut still fails.
          await expect.poll(() => cutEssentials(page), { message: `${condition}: amounts or dates cut` }).toEqual([]);
          expect(await squeezedTitles(page), `${condition}: words of a title cut beside its link`).toEqual([]);
          // Enhanced contrast promises 7:1 (WCAG AAA, 1.4.6): that rule comes on top of the WCAG 2.2 AA ones, enabled in
          // the options given before the tags. `withRules` would replace the tags: AxeBuilder keeps a single `runOnly`.
          // The frame of a template's preview runs no script: axe cannot enter it (see screens.spec.ts).
          const axe = new AxeBuilder({ page })
            .exclude('iframe')
            .options(attributes.contrast === 'enhanced' ? { rules: { 'color-contrast-enhanced': { enabled: true } } } : {})
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
          const { violations } = await axe.analyze();
          expect(
            violations.map(
              (item) =>
                `${condition} ${item.id}: ${item.nodes
                  .slice(0, 3)
                  .map((node) => node.target.join(' '))
                  .join(' | ')}`,
            ),
          ).toEqual([]);
        }
        // The spacing of WCAG 1.4.12, on top of the standard display: nothing essential cut.
        await apply(page, CONDITIONS.standard);
        const spacing = await page.addStyleTag({ content: WCAG_SPACING });
        await expect.poll(() => cutEssentials(page), { message: 'WCAG 1.4.12 spacing: amounts or dates cut' }).toEqual([]);
        await spacing.evaluate((node) => node.remove());
      });
    }
    test('captures in forced colours and with more contrast, for review', async ({ page }, info) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(url, { waitUntil: 'networkidle' });
      await expect(page.locator('main').first()).toBeVisible();
      for (const media of [{ forcedColors: 'active' }, { contrast: 'more' }] as const) {
        await page.emulateMedia(media);
        await info.attach(`${name}-${Object.keys(media)[0]}.png`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
      }
    });
  });
}
